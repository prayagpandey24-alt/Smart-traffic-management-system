import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  createSession,
  getEnvAdminConfig,
  getUserFromToken,
  hasAdminAccount,
  hashPassword,
  requireAdmin,
  requireAuth,
  revokeSession,
  verifyEnvAdminLogin,
  verifyPassword,
  extractBearerToken,
  type AuthenticatedRequest,
} from './server/auth.ts';
import {
  calculateDensityLevel,
  db,
  getThresholdSettings,
  initDatabase,
} from './server/db.ts';
import {
  ANNOTATED_DIR,
  FRAMES_DIR,
  VIDEOS_DIR,
  probeAiCapabilities,
  processDetectionJob,
} from './server/detector.ts';

initDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Allowed video formats for upload
const ALLOWED_EXTENSIONS = new Set(['.mp4', '.avi', '.mov', '.webm', '.mkv']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, VIDEOS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.mp4';
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const uploadVideo = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      cb(new Error('Unsupported video format. Allowed formats: MP4, AVI, MOV, WEBM, MKV.'));
      return;
    }
    cb(null, true);
  },
});

// Safe static serving for extracted annotated frames & YOLO output videos (strict containment)
app.use(
  '/uploads/frames',
  express.static(FRAMES_DIR, { dotfiles: 'deny', index: false })
);
app.use(
  '/uploads/annotated',
  express.static(ANNOTATED_DIR, { dotfiles: 'deny', index: false })
);

// ======================== AUTH ROUTES ========================

app.get('/api/auth/status', (req, res) => {
  const token = extractBearerToken(req);
  const user = getUserFromToken(token);
  const envAdminConfigured = Boolean(getEnvAdminConfig());
  const initialized = hasAdminAccount() || envAdminConfigured;
  res.json({
    initialized,
    envAdminConfigured,
    authenticated: Boolean(user),
    user,
  });
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  if (hasAdminAccount() || getEnvAdminConfig()) {
    res.status(409).json({
      error: 'Administrator account is already configured. Please sign in.',
    });
    return;
  }

  const fullName = String(req.body?.fullName || '').trim();
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (fullName.length < 2 || username.length < 3 || !email.includes('@')) {
    res.status(400).json({
      error: 'Provide a valid full name, username (min 3 chars), and email address.',
    });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({
      error: 'Administrator password must be at least 8 characters long.',
    });
    return;
  }

  try {
    const passwordHash = hashPassword(password);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, username, email, password_hash, role)
         VALUES (?, ?, ?, ?, 'admin')`
      )
      .run(fullName, username, email, passwordHash);

    const userId = Number(info.lastInsertRowid);
    const token = createSession(userId);
    res.status(201).json({
      token,
      user: {
        id: userId,
        fullName,
        username,
        email,
        role: 'admin',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'Username or email is already registered.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create administrator account.' });
  }
});

app.post('/api/auth/register', (req, res) => {
  const fullName = String(req.body?.fullName || '').trim();
  const username = String(req.body?.username || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (fullName.length < 2 || username.length < 3 || !email.includes('@')) {
    res.status(400).json({
      error: 'Please enter a valid full name, username (min 3 characters), and email.',
    });
    return;
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    res.status(400).json({
      error: 'Username may only contain letters, numbers, dots, underscores, and hyphens.',
    });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }

  try {
    const passwordHash = hashPassword(password);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, username, email, password_hash, role)
         VALUES (?, ?, ?, ?, 'operator')`
      )
      .run(fullName, username, email, passwordHash);

    const userId = Number(info.lastInsertRowid);
    const token = createSession(userId);
    res.status(201).json({
      token,
      user: {
        id: userId,
        fullName,
        username,
        email,
        role: 'operator',
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('UNIQUE')) {
      res.status(409).json({ error: 'An account with this username or email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Registration failed.' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const identifier = String(req.body?.identifier || '').trim();
  const password = String(req.body?.password || '');

  if (!identifier || !password) {
    res.status(400).json({ error: 'Username/email and password are required.' });
    return;
  }

  // Check env-configured admin override first
  const envUser = verifyEnvAdminLogin(identifier, password);
  if (envUser) {
    const token = createSession(envUser.id);
    res.json({ token, user: envUser });
    return;
  }

  const row = db
    .prepare(
      `SELECT id, full_name, username, email, password_hash, role
       FROM users
       WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)`
    )
    .get(identifier, identifier) as
    | {
        id: number;
        full_name: string;
        username: string;
        email: string;
        password_hash: string;
        role: 'admin' | 'operator';
      }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid username/email or password.' });
    return;
  }

  const token = createSession(row.id);
  res.json({
    token,
    user: {
      id: row.id,
      fullName: row.full_name,
      username: row.username,
      email: row.email,
      role: row.role,
    },
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.authToken) {
    revokeSession(req.authToken);
  }
  res.json({ ok: true });
});

// ======================== AI CAPABILITIES ========================

app.get('/api/ai/status', requireAuth, async (_req, res) => {
  const caps = await probeAiCapabilities();
  res.json(caps);
});

// ======================== DASHBOARD OVERVIEW ========================

app.get('/api/dashboard', requireAuth, (_req, res) => {
  const settings = getThresholdSettings();

  const totals = db
    .prepare(
      `SELECT
         COUNT(*) AS runs_count,
         COALESCE(SUM(total_vehicles), 0) AS total_vehicles,
         COALESCE(SUM(cars_count), 0) AS total_cars,
         COALESCE(SUM(buses_count), 0) AS total_buses,
         COALESCE(SUM(trucks_count), 0) AS total_trucks,
         COALESCE(SUM(motorcycles_count), 0) AS total_motorcycles
       FROM detections
       WHERE status = 'completed'`
    )
    .get() as {
    runs_count: number;
    total_vehicles: number;
    total_cars: number;
    total_buses: number;
    total_trucks: number;
    total_motorcycles: number;
  };

  const latestDetection = db
    .prepare(
      `SELECT id, video_filename, total_vehicles, density_level, engine_used, created_at
       FROM detections
       WHERE status = 'completed'
       ORDER BY id DESC
       LIMIT 1`
    )
    .get() as
    | {
        id: number;
        video_filename: string;
        total_vehicles: number;
        density_level: string;
        engine_used: string;
        created_at: string;
      }
    | undefined;

  const locations = db
    .prepare(
      `SELECT id, name, road_name, latitude, longitude, direction_code,
              current_vehicle_count, density_level, data_source, notes, updated_at
       FROM monitoring_locations
       ORDER BY id ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    road_name: string;
    latitude: number;
    longitude: number;
    direction_code: string;
    current_vehicle_count: number;
    density_level: 'LOW' | 'MEDIUM' | 'HIGH';
    data_source: 'recorded' | 'simulated';
    notes: string;
    updated_at: string;
  }>;

  const congestedRoads = locations.filter((l) => l.density_level === 'HIGH').length;

  const activeEmergencies = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM emergency_events WHERE status = 'ACTIVE'`
    )
    .get() as { cnt: number };

  const totalEmergencies = db
    .prepare(`SELECT COUNT(*) AS cnt FROM emergency_events`)
    .get() as { cnt: number };

  const signalRuns = db
    .prepare(`SELECT COUNT(*) AS cnt FROM signal_events`)
    .get() as { cnt: number };

  const avgWaitRow = db
    .prepare(
      `SELECT COALESCE(AVG(duration_sec), 0) AS avg_green
       FROM signal_events
       WHERE phase = 'GREEN'`
    )
    .get() as { avg_green: number };

  // Compute realistic average waiting time from recorded signal events or configured baseline
  const avgWaitingSec =
    signalRuns.cnt > 0
      ? Math.round(avgWaitRow.avg_green * 1.45)
      : Math.round(
          (settings.low_green_sec + settings.medium_green_sec + settings.high_green_sec) / 2
        );

  const recentDetections = db
    .prepare(
      `SELECT d.id, d.video_filename, d.engine_used, d.status, d.total_vehicles,
              d.cars_count, d.buses_count, d.trucks_count, d.motorcycles_count,
              d.density_level, d.avg_confidence, d.created_at,
              l.name AS location_name
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       ORDER BY d.id DESC
       LIMIT 8`
    )
    .all();

  const recentEmergencies = db
    .prepare(
      `SELECT id, vehicle_type, vehicle_identifier, direction, status,
              priority_duration_sec, notes, triggered_at, cleared_at
       FROM emergency_events
       ORDER BY id DESC
       LIMIT 6`
    )
    .all();

  const recentSignals = db
    .prepare(
      `SELECT id, mode, active_direction, phase, duration_sec, vehicle_count,
              density_level, notes, created_at
       FROM signal_events
       ORDER BY id DESC
       LIMIT 8`
    )
    .all();

  const currentDensity = latestDetection
    ? latestDetection.density_level
    : locations.some((l) => l.density_level === 'HIGH')
      ? 'HIGH'
      : locations.some((l) => l.density_level === 'MEDIUM')
        ? 'MEDIUM'
        : 'LOW';

  res.json({
    summary: {
      totalVehicles: totals.total_vehicles,
      totalCars: totals.total_cars,
      totalBuses: totals.total_buses,
      totalTrucks: totals.total_trucks,
      totalMotorcycles: totals.total_motorcycles,
      completedRuns: totals.runs_count,
      currentDensity,
      densitySource: latestDetection ? 'recorded' : 'simulated',
      activeSignalSimulations: signalRuns.cnt,
      congestedRoadCount: congestedRoads,
      emergencyEventsCount: totalEmergencies.cnt,
      activeEmergenciesCount: activeEmergencies.cnt,
      avgWaitingTimeSec: avgWaitingSec,
    },
    settings,
    locations,
    recentDetections,
    recentEmergencies,
    recentSignals,
  });
});

// ======================== AI VEHICLE DETECTION ========================

app.get('/api/detections', requireAuth, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT d.id, d.location_id, d.video_filename, d.video_size_bytes, d.duration_sec,
              d.engine_used, d.status, d.frames_total, d.frames_analyzed,
              d.total_vehicles, d.cars_count, d.buses_count, d.trucks_count,
              d.motorcycles_count, d.avg_confidence, d.density_level,
              d.annotated_video_url, d.error_message, d.created_at,
              l.name AS location_name, u.username AS uploaded_by
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       LEFT JOIN users u ON u.id = d.user_id
       ORDER BY d.id DESC
       LIMIT 50`
    )
    .all();
  res.json({ detections: rows });
});

app.get('/api/detections/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid detection ID.' });
    return;
  }

  const row = db
    .prepare(
      `SELECT d.*, l.name AS location_name, u.username AS uploaded_by
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       LEFT JOIN users u ON u.id = d.user_id
       WHERE d.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Detection job not found.' });
    return;
  }

  let frames: unknown[] = [];
  try {
    frames = JSON.parse(String(row.annotated_frames_json || '[]'));
  } catch {
    frames = [];
  }

  res.json({
    detection: {
      ...row,
      annotated_frames: frames,
    },
  });
});

app.post('/api/detections/process', requireAuth, (req: AuthenticatedRequest, res) => {
  uploadVideo.single('video')(req, res, (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({
        error: uploadErr instanceof Error ? uploadErr.message : 'Video upload failed.',
      });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'Please select a traffic video file to upload.' });
      return;
    }

    const rawEngine = String(req.body?.engine || 'gemini-vision');
    const engine: 'python-yolo' | 'gemini-vision' =
      rawEngine === 'python-yolo' ? 'python-yolo' : 'gemini-vision';

    const rawLoc = req.body?.locationId ? Number(req.body.locationId) : null;
    const locationId =
      rawLoc && Number.isInteger(rawLoc) && rawLoc > 0 ? rawLoc : null;

    if (locationId) {
      const exists = db
        .prepare(`SELECT id FROM monitoring_locations WHERE id = ?`)
        .get(locationId);
      if (!exists) {
        res.status(400).json({ error: 'Selected monitoring location does not exist.' });
        return;
      }
    }

    const info = db
      .prepare(
        `INSERT INTO detections
           (user_id, location_id, video_filename, video_size_bytes, engine_used, status)
         VALUES (?, ?, ?, ?, ?, 'processing')`
      )
      .run(
        req.user!.id,
        locationId,
        req.file.originalname,
        req.file.size,
        engine
      );

    const jobId = Number(info.lastInsertRowid);
    const savedVideoPath = req.file.path;

    // Kick off async processing; client polls /api/detections/:id for progress
    void processDetectionJob(jobId, savedVideoPath, engine, locationId);

    res.status(202).json({
      jobId,
      status: 'processing',
      videoFilename: req.file.originalname,
      engine,
    });
  });
});

app.delete('/api/detections/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid detection ID.' });
    return;
  }

  db.prepare(`DELETE FROM detections WHERE id = ?`).run(id);
  const jobFramesDir = path.resolve(FRAMES_DIR, String(id));
  if (jobFramesDir.startsWith(FRAMES_DIR + path.sep) && fs.existsSync(jobFramesDir)) {
    fs.rmSync(jobFramesDir, { recursive: true, force: true });
  }
  res.json({ ok: true });
});

// ======================== MONITORING LOCATIONS (MAP) ========================

app.get('/api/locations', requireAuth, (_req, res) => {
  const locations = db
    .prepare(`SELECT * FROM monitoring_locations ORDER BY id ASC`)
    .all();
  res.json({ locations });
});

app.post('/api/locations', requireAdmin, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const roadName = String(req.body?.road_name || '').trim();
  const latitude = Number(req.body?.latitude);
  const longitude = Number(req.body?.longitude);
  const direction = String(req.body?.direction_code || 'NORTH').toUpperCase();
  const vehicleCount = Math.max(0, Math.round(Number(req.body?.current_vehicle_count) || 0));
  const notes = String(req.body?.notes || '').trim();

  if (
    !name ||
    !roadName ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    res.status(400).json({
      error: 'Valid location name, road name, latitude (-90..90), and longitude (-180..180) are required.',
    });
    return;
  }

  const validDirs = new Set(['NORTH', 'SOUTH', 'EAST', 'WEST', 'CORRIDOR']);
  const dirCode = validDirs.has(direction) ? direction : 'CORRIDOR';
  const settings = getThresholdSettings();
  const densityLevel = calculateDensityLevel(vehicleCount, settings);

  const info = db
    .prepare(
      `INSERT INTO monitoring_locations
         (name, road_name, latitude, longitude, direction_code, current_vehicle_count, density_level, data_source, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'simulated', ?)`
    )
    .run(name, roadName, latitude, longitude, dirCode, vehicleCount, densityLevel, notes);

  const created = db
    .prepare(`SELECT * FROM monitoring_locations WHERE id = ?`)
    .get(Number(info.lastInsertRowid));
  res.status(201).json({ location: created });
});

app.put('/api/locations/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid location ID.' });
    return;
  }

  const existing = db
    .prepare(`SELECT * FROM monitoring_locations WHERE id = ?`)
    .get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Location not found.' });
    return;
  }

  const name = String(req.body?.name ?? existing.name).trim();
  const roadName = String(req.body?.road_name ?? existing.road_name).trim();
  const vehicleCount = Math.max(
    0,
    Math.round(Number(req.body?.current_vehicle_count ?? existing.current_vehicle_count))
  );
  const notes = String(req.body?.notes ?? existing.notes).trim();
  const settings = getThresholdSettings();
  const densityLevel = calculateDensityLevel(vehicleCount, settings);

  db.prepare(
    `UPDATE monitoring_locations
     SET name = ?, road_name = ?, current_vehicle_count = ?, density_level = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(name, roadName, vehicleCount, densityLevel, notes, id);

  const updated = db.prepare(`SELECT * FROM monitoring_locations WHERE id = ?`).get(id);
  res.json({ location: updated });
});

app.delete('/api/locations/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid location ID.' });
    return;
  }
  db.prepare(`DELETE FROM monitoring_locations WHERE id = ?`).run(id);
  res.json({ ok: true });
});

// ======================== SIGNAL SIMULATION HISTORY ========================

app.get('/api/signals/events', requireAuth, (_req, res) => {
  const events = db
    .prepare(
      `SELECT s.*, u.username AS operator_name
       FROM signal_events s
       LEFT JOIN users u ON u.id = s.user_id
       ORDER BY s.id DESC
       LIMIT 100`
    )
    .all();
  res.json({ events });
});

app.post('/api/signals/events', requireAuth, (req: AuthenticatedRequest, res) => {
  const mode = String(req.body?.mode || 'automatic');
  const direction = String(req.body?.active_direction || 'NORTH').toUpperCase();
  const phase = String(req.body?.phase || 'GREEN').toUpperCase();
  const durationSec = Math.max(1, Math.min(300, Math.round(Number(req.body?.duration_sec) || 12)));
  const vehicleCount = Math.max(0, Math.round(Number(req.body?.vehicle_count) || 0));
  const notes = String(req.body?.notes || '').trim();

  if (
    !['automatic', 'manual', 'emergency'].includes(mode) ||
    !['NORTH', 'SOUTH', 'EAST', 'WEST'].includes(direction) ||
    !['GREEN', 'YELLOW', 'ALL_RED'].includes(phase)
  ) {
    res.status(400).json({ error: 'Invalid signal mode, direction, or phase.' });
    return;
  }

  const settings = getThresholdSettings();
  const densityLevel = calculateDensityLevel(vehicleCount, settings);

  const info = db
    .prepare(
      `INSERT INTO signal_events
         (user_id, mode, active_direction, phase, duration_sec, vehicle_count, density_level, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user!.id, mode, direction, phase, durationSec, vehicleCount, densityLevel, notes);

  const created = db
    .prepare(`SELECT * FROM signal_events WHERE id = ?`)
    .get(Number(info.lastInsertRowid));
  res.status(201).json({ event: created });
});

// ======================== EMERGENCY VEHICLE PRIORITY ========================

app.get('/api/emergencies', requireAuth, (_req, res) => {
  const events = db
    .prepare(
      `SELECT e.*, u.username AS triggered_by
       FROM emergency_events e
       LEFT JOIN users u ON u.id = e.user_id
       ORDER BY e.id DESC
       LIMIT 50`
    )
    .all();
  res.json({ emergencies: events });
});

app.post('/api/emergencies', requireAuth, (req: AuthenticatedRequest, res) => {
  const vehicleType = String(req.body?.vehicle_type || 'Ambulance');
  const vehicleIdentifier = String(req.body?.vehicle_identifier || '').trim();
  const direction = String(req.body?.direction || 'NORTH').toUpperCase();
  const priorityDurationSec = Math.max(
    10,
    Math.min(120, Math.round(Number(req.body?.priority_duration_sec) || 25))
  );
  const notes = String(req.body?.notes || '').trim();

  if (
    !['Ambulance', 'Fire Brigade', 'Emergency Response'].includes(vehicleType) ||
    !['NORTH', 'SOUTH', 'EAST', 'WEST'].includes(direction) ||
    !vehicleIdentifier
  ) {
    res.status(400).json({
      error: 'Valid emergency vehicle type, unit identifier, and approaching direction are required.',
    });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO emergency_events
         (user_id, vehicle_type, vehicle_identifier, direction, status, priority_duration_sec, notes)
       VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`
    )
    .run(req.user!.id, vehicleType, vehicleIdentifier, direction, priorityDurationSec, notes);

  db.prepare(
    `INSERT INTO signal_events
       (user_id, mode, active_direction, phase, duration_sec, vehicle_count, density_level, notes)
     VALUES (?, 'emergency', ?, 'GREEN', ?, 0, 'HIGH', ?)`
  ).run(
    req.user!.id,
    direction,
    priorityDurationSec,
    `Emergency corridor priority granted to ${vehicleType} (${vehicleIdentifier}).`
  );

  const created = db
    .prepare(`SELECT * FROM emergency_events WHERE id = ?`)
    .get(Number(info.lastInsertRowid));
  res.status(201).json({ emergency: created });
});

app.post('/api/emergencies/:id/clear', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid emergency event ID.' });
    return;
  }

  db.prepare(
    `UPDATE emergency_events
     SET status = 'CLEARED', cleared_at = datetime('now')
     WHERE id = ?`
  ).run(id);

  const updated = db.prepare(`SELECT * FROM emergency_events WHERE id = ?`).get(id);
  res.json({ emergency: updated });
});

// ======================== SETTINGS & THRESHOLDS ========================

app.get('/api/settings', requireAuth, (_req, res) => {
  res.json({ settings: getThresholdSettings() });
});

app.put('/api/settings', requireAdmin, (req, res) => {
  const lowMax = Math.round(Number(req.body?.low_max));
  const mediumMax = Math.round(Number(req.body?.medium_max));
  const lowGreen = Math.round(Number(req.body?.low_green_sec));
  const mediumGreen = Math.round(Number(req.body?.medium_green_sec));
  const highGreen = Math.round(Number(req.body?.high_green_sec));
  const yellowSec = Math.round(Number(req.body?.yellow_sec));

  if (
    !Number.isFinite(lowMax) ||
    !Number.isFinite(mediumMax) ||
    lowMax < 1 ||
    mediumMax <= lowMax ||
    lowGreen < 5 ||
    mediumGreen < lowGreen ||
    highGreen < mediumGreen ||
    yellowSec < 2 ||
    yellowSec > 10
  ) {
    res.status(400).json({
      error:
        'Ensure thresholds are strictly ascending (0 < Low Max < Medium Max) and green durations scale Low <= Medium <= High (Yellow 2–10s).',
    });
    return;
  }

  const upsert = db.prepare(
    `INSERT INTO settings (key, value, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  );

  const updateAll = db.transaction(() => {
    upsert.run('low_max', String(lowMax));
    upsert.run('medium_max', String(mediumMax));
    upsert.run('low_green_sec', String(lowGreen));
    upsert.run('medium_green_sec', String(mediumGreen));
    upsert.run('high_green_sec', String(highGreen));
    upsert.run('yellow_sec', String(yellowSec));
  });
  updateAll();

  // Re-evaluate location densities under new thresholds
  const updatedSettings = getThresholdSettings();
  const locs = db
    .prepare(`SELECT id, current_vehicle_count FROM monitoring_locations`)
    .all() as Array<{ id: number; current_vehicle_count: number }>;
  const updateLoc = db.prepare(
    `UPDATE monitoring_locations SET density_level = ? WHERE id = ?`
  );
  for (const loc of locs) {
    updateLoc.run(calculateDensityLevel(loc.current_vehicle_count, updatedSettings), loc.id);
  }

  res.json({ settings: updatedSettings });
});

// ======================== ANALYTICS & CSV EXPORT ========================

app.get('/api/analytics', requireAuth, (req, res) => {
  const from = String(req.query.from || '').trim();
  const to = String(req.query.to || '').trim();
  const density = String(req.query.density || '').trim().toUpperCase();
  const search = String(req.query.search || '').trim();

  const conditions: string[] = ["d.status = 'completed'"];
  const params: Array<string | number> = [];

  if (from) {
    conditions.push(`date(d.created_at) >= date(?)`);
    params.push(from);
  }
  if (to) {
    conditions.push(`date(d.created_at) <= date(?)`);
    params.push(to);
  }
  if (['LOW', 'MEDIUM', 'HIGH'].includes(density)) {
    conditions.push(`d.density_level = ?`);
    params.push(density);
  }
  if (search) {
    conditions.push(`(d.video_filename LIKE ? OR COALESCE(l.name, '') LIKE ?)`);
    params.push(`%${search}%`, `%${search}%`);
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const detections = db
    .prepare(
      `SELECT d.id, d.video_filename, d.engine_used, d.total_vehicles,
              d.cars_count, d.buses_count, d.trucks_count, d.motorcycles_count,
              d.avg_confidence, d.density_level, d.created_at,
              l.name AS location_name
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       ${whereClause}
       ORDER BY d.created_at DESC`
    )
    .all(...params) as Array<{
    id: number;
    video_filename: string;
    engine_used: string;
    total_vehicles: number;
    cars_count: number;
    buses_count: number;
    trucks_count: number;
    motorcycles_count: number;
    avg_confidence: number;
    density_level: string;
    created_at: string;
    location_name: string | null;
  }>;

  const hourly = db
    .prepare(
      `SELECT strftime('%H:00', d.created_at) AS hour_bucket,
              SUM(d.total_vehicles) AS vehicle_count,
              COUNT(*) AS job_count
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       ${whereClause}
       GROUP BY hour_bucket
       ORDER BY hour_bucket ASC`
    )
    .all(...params);

  const daily = db
    .prepare(
      `SELECT date(d.created_at) AS day_bucket,
              SUM(d.total_vehicles) AS vehicle_count,
              COUNT(*) AS job_count
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       ${whereClause}
       GROUP BY day_bucket
       ORDER BY day_bucket ASC`
    )
    .all(...params);

  const categoryTotals = db
    .prepare(
      `SELECT COALESCE(SUM(d.cars_count), 0) AS cars,
              COALESCE(SUM(d.motorcycles_count), 0) AS motorcycles,
              COALESCE(SUM(d.buses_count), 0) AS buses,
              COALESCE(SUM(d.trucks_count), 0) AS trucks
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       ${whereClause}`
    )
    .get();

  const roadDensity = db
    .prepare(
      `SELECT name, road_name, direction_code, current_vehicle_count, density_level, data_source
       FROM monitoring_locations
       ORDER BY current_vehicle_count DESC`
    )
    .all();

  const signalActivity = db
    .prepare(
      `SELECT active_direction, mode, COUNT(*) AS event_count,
              ROUND(AVG(duration_sec), 1) AS avg_duration_sec
       FROM signal_events
       GROUP BY active_direction, mode`
    )
    .all();

  const recentSignals = db
    .prepare(
      `SELECT id, mode, active_direction, phase, duration_sec, vehicle_count, density_level, notes, created_at
       FROM signal_events
       ORDER BY id DESC
       LIMIT 25`
    )
    .all();

  const emergencyHistory = db
    .prepare(
      `SELECT id, vehicle_type, vehicle_identifier, direction, status, priority_duration_sec, triggered_at, cleared_at
       FROM emergency_events
       ORDER BY id DESC
       LIMIT 25`
    )
    .all();

  res.json({
    detections,
    hourly,
    daily,
    categoryTotals,
    roadDensity,
    signalActivity,
    recentSignals,
    emergencyHistory,
  });
});

function csvSafeCell(val: unknown): string {
  let str = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

app.get('/api/reports/export', requireAuth, (req, res) => {
  const type = String(req.query.type || 'detections');

  if (type === 'signals') {
    const rows = db
      .prepare(
        `SELECT id, mode, active_direction, phase, duration_sec, vehicle_count, density_level, notes, created_at
         FROM signal_events ORDER BY id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const header = [
      'ID',
      'Mode',
      'Direction',
      'Phase',
      'Duration (s)',
      'Vehicle Count',
      'Density Level',
      'Notes',
      'Timestamp',
    ];
    const csv = [
      header.join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.mode,
          r.active_direction,
          r.phase,
          r.duration_sec,
          r.vehicle_count,
          r.density_level,
          r.notes,
          r.created_at,
        ]
          .map(csvSafeCell)
          .join(',')
      ),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="signal_activity_report.csv"');
    res.send(csv);
    return;
  }

  if (type === 'emergencies') {
    const rows = db
      .prepare(
        `SELECT id, vehicle_type, vehicle_identifier, direction, status, priority_duration_sec, notes, triggered_at, cleared_at
         FROM emergency_events ORDER BY id DESC`
      )
      .all() as Array<Record<string, unknown>>;
    const header = [
      'ID',
      'Vehicle Type',
      'Identifier',
      'Direction',
      'Status',
      'Priority Duration (s)',
      'Notes',
      'Triggered At',
      'Cleared At',
    ];
    const csv = [
      header.join(','),
      ...rows.map((r) =>
        [
          r.id,
          r.vehicle_type,
          r.vehicle_identifier,
          r.direction,
          r.status,
          r.priority_duration_sec,
          r.notes,
          r.triggered_at,
          r.cleared_at,
        ]
          .map(csvSafeCell)
          .join(',')
      ),
    ].join('\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="emergency_events_report.csv"');
    res.send(csv);
    return;
  }

  const rows = db
    .prepare(
      `SELECT d.id, d.video_filename, d.engine_used, d.status, d.total_vehicles,
              d.cars_count, d.motorcycles_count, d.buses_count, d.trucks_count,
              d.avg_confidence, d.density_level, l.name AS location_name, d.created_at
       FROM detections d
       LEFT JOIN monitoring_locations l ON l.id = d.location_id
       ORDER BY d.id DESC`
    )
    .all() as Array<Record<string, unknown>>;

  const header = [
    'ID',
    'Video Filename',
    'AI Engine',
    'Status',
    'Total Vehicles',
    'Cars',
    'Motorcycles',
    'Buses',
    'Trucks',
    'Avg Confidence',
    'Density Level',
    'Monitoring Location',
    'Timestamp',
  ];
  const csv = [
    header.join(','),
    ...rows.map((r) =>
      [
        r.id,
        r.video_filename,
        r.engine_used,
        r.status,
        r.total_vehicles,
        r.cars_count,
        r.motorcycles_count,
        r.buses_count,
        r.trucks_count,
        r.avg_confidence,
        r.density_level,
        r.location_name || 'Unassigned',
        r.created_at,
      ]
        .map(csvSafeCell)
        .join(',')
    ),
  ].join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="vehicle_detection_report.csv"');
  res.send(csv);
});

// ======================== VITE / STATIC ENTRY ========================

async function startServer(): Promise<void> {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MetroPulse AI Traffic Control server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
