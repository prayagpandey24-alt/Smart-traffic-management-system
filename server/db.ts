import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'traffic_control.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'operator')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS monitoring_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      road_name TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      direction_code TEXT NOT NULL CHECK (direction_code IN ('NORTH', 'SOUTH', 'EAST', 'WEST', 'CORRIDOR')),
      current_vehicle_count INTEGER NOT NULL DEFAULT 0,
      density_level TEXT NOT NULL CHECK (density_level IN ('LOW', 'MEDIUM', 'HIGH')),
      data_source TEXT NOT NULL DEFAULT 'simulated' CHECK (data_source IN ('recorded', 'simulated')),
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS detections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      location_id INTEGER,
      video_filename TEXT NOT NULL,
      video_size_bytes INTEGER NOT NULL,
      duration_sec REAL NOT NULL DEFAULT 0,
      engine_used TEXT NOT NULL CHECK (engine_used IN ('python-yolo', 'gemini-vision')),
      status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
      frames_total INTEGER NOT NULL DEFAULT 0,
      frames_analyzed INTEGER NOT NULL DEFAULT 0,
      total_vehicles INTEGER NOT NULL DEFAULT 0,
      cars_count INTEGER NOT NULL DEFAULT 0,
      buses_count INTEGER NOT NULL DEFAULT 0,
      trucks_count INTEGER NOT NULL DEFAULT 0,
      motorcycles_count INTEGER NOT NULL DEFAULT 0,
      avg_confidence REAL NOT NULL DEFAULT 0,
      density_level TEXT NOT NULL DEFAULT 'LOW' CHECK (density_level IN ('LOW', 'MEDIUM', 'HIGH')),
      annotated_frames_json TEXT NOT NULL DEFAULT '[]',
      annotated_video_url TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES monitoring_locations(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS signal_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      mode TEXT NOT NULL CHECK (mode IN ('automatic', 'manual', 'emergency')),
      active_direction TEXT NOT NULL CHECK (active_direction IN ('NORTH', 'SOUTH', 'EAST', 'WEST')),
      phase TEXT NOT NULL CHECK (phase IN ('GREEN', 'YELLOW', 'ALL_RED')),
      duration_sec INTEGER NOT NULL,
      vehicle_count INTEGER NOT NULL DEFAULT 0,
      density_level TEXT NOT NULL CHECK (density_level IN ('LOW', 'MEDIUM', 'HIGH')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS emergency_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('Ambulance', 'Fire Brigade', 'Emergency Response')),
      vehicle_identifier TEXT NOT NULL,
      direction TEXT NOT NULL CHECK (direction IN ('NORTH', 'SOUTH', 'EAST', 'WEST')),
      status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CLEARED')),
      priority_duration_sec INTEGER NOT NULL DEFAULT 25,
      notes TEXT NOT NULL DEFAULT '',
      triggered_at TEXT NOT NULL DEFAULT (datetime('now')),
      cleared_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );
  `);

  const defaultSettings: Record<string, string> = {
    low_max: '10',
    medium_max: '25',
    low_green_sec: '12',
    medium_green_sec: '24',
    high_green_sec: '38',
    yellow_sec: '4',
    all_red_sec: '1',
  };

  const upsertSetting = db.prepare(
    `INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`
  );
  for (const [k, v] of Object.entries(defaultSettings)) {
    upsertSetting.run(k, v);
  }

  const locationCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM monitoring_locations`)
    .get() as { cnt: number };

  if (locationCountRow.cnt === 0) {
    const insertLocation = db.prepare(`
      INSERT INTO monitoring_locations
        (name, road_name, latitude, longitude, direction_code, current_vehicle_count, density_level, data_source, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'simulated', ?)
    `);

    const seedLocations = [
      [
        'Central Civic Square Junction',
        'MG Road & Station Ave',
        28.6315,
        77.2167,
        'NORTH',
        18,
        'MEDIUM',
        'Simulated baseline node until an AI video detection is assigned.',
      ],
      [
        'Metro Ring Overpass North',
        'Outer Ring Expressway',
        28.6412,
        77.2248,
        'EAST',
        31,
        'HIGH',
        'Simulated baseline node representing peak commuter corridor.',
      ],
      [
        'University Tech Gate',
        'Campus Arterial North',
        28.6245,
        77.2065,
        'WEST',
        7,
        'LOW',
        'Simulated baseline node for light campus traffic.',
      ],
      [
        'General Hospital Corridor',
        'Medical Center Boulevard',
        28.6189,
        77.2289,
        'SOUTH',
        14,
        'MEDIUM',
        'Simulated baseline node prioritized for ambulance routing.',
      ],
      [
        'Freight Terminal Crossing',
        'Industrial Logistics Corridor',
        28.6291,
        77.2411,
        'CORRIDOR',
        28,
        'HIGH',
        'Simulated baseline node with heavy commercial vehicle flow.',
      ],
    ];

    const insertMany = db.transaction(() => {
      for (const loc of seedLocations) {
        insertLocation.run(...loc);
      }
    });
    insertMany();
  }
}

export interface ThresholdSettings {
  low_max: number;
  medium_max: number;
  low_green_sec: number;
  medium_green_sec: number;
  high_green_sec: number;
  yellow_sec: number;
  all_red_sec: number;
}

export function getThresholdSettings(): ThresholdSettings {
  const rows = db.prepare(`SELECT key, value FROM settings`).all() as Array<{
    key: string;
    value: string;
  }>;
  const map: Record<string, number> = {};
  for (const r of rows) {
    map[r.key] = Number(r.value);
  }
  return {
    low_max: Number.isFinite(map.low_max) ? map.low_max : 10,
    medium_max: Number.isFinite(map.medium_max) ? map.medium_max : 25,
    low_green_sec: Number.isFinite(map.low_green_sec) ? map.low_green_sec : 12,
    medium_green_sec: Number.isFinite(map.medium_green_sec) ? map.medium_green_sec : 24,
    high_green_sec: Number.isFinite(map.high_green_sec) ? map.high_green_sec : 38,
    yellow_sec: Number.isFinite(map.yellow_sec) ? map.yellow_sec : 4,
    all_red_sec: Number.isFinite(map.all_red_sec) ? map.all_red_sec : 1,
  };
}

export function calculateDensityLevel(
  vehicleCount: number,
  settings: ThresholdSettings
): 'LOW' | 'MEDIUM' | 'HIGH' {
  if (vehicleCount <= settings.low_max) return 'LOW';
  if (vehicleCount <= settings.medium_max) return 'MEDIUM';
  return 'HIGH';
}
