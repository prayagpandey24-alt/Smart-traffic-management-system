import { GoogleGenAI } from '@google/genai';
import { execFile, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { calculateDensityLevel, db, getThresholdSettings } from './db.ts';

const execFileAsync = promisify(execFile);

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const VIDEOS_DIR = path.join(UPLOADS_DIR, 'videos');
export const FRAMES_DIR = path.join(UPLOADS_DIR, 'frames');
export const ANNOTATED_DIR = path.join(UPLOADS_DIR, 'annotated');

for (const dir of [UPLOADS_DIR, VIDEOS_DIR, FRAMES_DIR, ANNOTATED_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export interface DetectedBox {
  vehicle_class: 'car' | 'motorcycle' | 'bus' | 'truck';
  confidence: number;
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
}

export interface AnalyzedFrame {
  frameIndex: number;
  timestampSec: number;
  imageUrl: string;
  width: number;
  height: number;
  counts: {
    car: number;
    motorcycle: number;
    bus: number;
    truck: number;
    total: number;
  };
  detections: DetectedBox[];
}

export interface AiCapabilities {
  pythonCommand: string | null;
  pythonYoloAvailable: boolean;
  pythonYoloDetails: string;
  ffmpegAvailable: boolean;
  geminiVisionAvailable: boolean;
}

const PYTHON_BIN = process.platform === 'win32' ? 'python' : 'python3';

export async function probeAiCapabilities(): Promise<AiCapabilities> {
  let ffmpegAvailable = false;
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    ffmpegAvailable = true;
  } catch {
    ffmpegAvailable = false;
  }

  let pythonCommand: string | null = null;
  let pythonYoloAvailable = false;
  let pythonYoloDetails = 'Python 3 with OpenCV (cv2) and Ultralytics YOLOv8 not detected in this runtime.';

  for (const cmd of [PYTHON_BIN, 'python']) {
    try {
      const { stdout } = await execFileAsync(
        cmd,
        [
          '-c',
          'import cv2, ultralytics; print(f"OpenCV {cv2.__version__} + Ultralytics {ultralytics.__version__}")',
        ],
        { timeout: 5000 }
      );
      pythonCommand = cmd;
      pythonYoloAvailable = true;
      pythonYoloDetails = stdout.trim();
      break;
    } catch {
      // Check if python exists even without cv2/ultralytics
      try {
        await execFileAsync(cmd, ['--version'], { timeout: 2500 });
        pythonCommand = cmd;
      } catch {
        // ignore
      }
    }
  }

  const geminiVisionAvailable = Boolean((process.env.GEMINI_API_KEY || '').trim());

  return {
    pythonCommand,
    pythonYoloAvailable,
    pythonYoloDetails,
    ffmpegAvailable,
    geminiVisionAvailable,
  };
}

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured in server environment secrets. Add it in Settings > Secrets or install Python OpenCV + YOLOv8.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function probeVideoMeta(
  videoPath: string
): Promise<{ durationSec: number; width: number; height: number }> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,duration',
        '-show_entries',
        'format=duration',
        '-of',
        'json',
        videoPath,
      ],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number; duration?: string }>;
      format?: { duration?: string };
    };
    const stream = parsed.streams?.[0];
    const duration =
      Number(stream?.duration) || Number(parsed.format?.duration) || 8;
    return {
      durationSec: Math.max(1, Math.round(duration * 10) / 10),
      width: Number(stream?.width) || 1280,
      height: Number(stream?.height) || 720,
    };
  } catch {
    return { durationSec: 8, width: 1280, height: 720 };
  }
}

async function extractKeyFrames(
  videoPath: string,
  jobId: number,
  durationSec: number,
  maxFrames = 6
): Promise<Array<{ frameIndex: number; timestampSec: number; filePath: string; imageUrl: string }>> {
  const jobFramesDir = path.resolve(FRAMES_DIR, String(jobId));
  if (!jobFramesDir.startsWith(FRAMES_DIR + path.sep)) {
    throw new Error('Invalid frame output path.');
  }
  if (!fs.existsSync(jobFramesDir)) {
    fs.mkdirSync(jobFramesDir, { recursive: true });
  }

  const count = Math.min(maxFrames, Math.max(3, Math.ceil(durationSec / 3)));
  const extracted: Array<{
    frameIndex: number;
    timestampSec: number;
    filePath: string;
    imageUrl: string;
  }> = [];

  for (let i = 0; i < count; i++) {
    const ratio = count === 1 ? 0.5 : (i + 0.5) / count;
    const timestampSec = Math.round(durationSec * ratio * 100) / 100;
    const filename = `frame_${String(i + 1).padStart(2, '0')}.jpg`;
    const outputPath = path.join(jobFramesDir, filename);

    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-ss',
        String(timestampSec),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-q:v',
        '3',
        '-vf',
        'scale=960:-2',
        outputPath,
      ],
      { timeout: 15000 }
    );

    if (fs.existsSync(outputPath)) {
      extracted.push({
        frameIndex: i + 1,
        timestampSec,
        filePath: outputPath,
        imageUrl: `/uploads/frames/${jobId}/${filename}`,
      });
    }
  }

  if (extracted.length === 0) {
    throw new Error('Could not extract readable video frames using ffmpeg. Ensure the uploaded video has a valid video stream.');
  }

  return extracted;
}

export async function processDetectionJob(
  jobId: number,
  videoPath: string,
  engine: 'python-yolo' | 'gemini-vision',
  locationId: number | null
): Promise<void> {
  const resolvedVideo = path.resolve(videoPath);
  if (!resolvedVideo.startsWith(VIDEOS_DIR + path.sep)) {
    db.prepare(`UPDATE detections SET status = 'failed', error_message = ? WHERE id = ?`).run(
      'Invalid video storage path.',
      jobId
    );
    return;
  }

  try {
    const caps = await probeAiCapabilities();
    const meta = await probeVideoMeta(resolvedVideo);
    db.prepare(`UPDATE detections SET duration_sec = ? WHERE id = ?`).run(meta.durationSec, jobId);

    if (engine === 'python-yolo') {
      if (!caps.pythonYoloAvailable || !caps.pythonCommand) {
        db.prepare(
          `UPDATE detections SET status = 'failed', error_message = ? WHERE id = ?`
        ).run(
          'Local Python OpenCV + YOLOv8 dependencies are not installed in this environment. Follow the setup instructions in the AI Vehicle Detection panel to install opencv-python and ultralytics, or use the Server AI Frame Vision engine.',
          jobId
        );
        return;
      }

      await executePythonYoloWorker(caps.pythonCommand, jobId, resolvedVideo, locationId);
      return;
    }

    // Engine 2: Server AI Frame Vision (ffmpeg frame extraction + Gemini Multimodal detection)
    if (!caps.ffmpegAvailable) {
      db.prepare(`UPDATE detections SET status = 'failed', error_message = ? WHERE id = ?`).run(
        'ffmpeg is required for video frame extraction but is not available on this host.',
        jobId
      );
      return;
    }

    const ai = getAiClient();
    const frames = await extractKeyFrames(resolvedVideo, jobId, meta.durationSec, 6);
    db.prepare(`UPDATE detections SET frames_total = ?, frames_analyzed = 0 WHERE id = ?`).run(
      frames.length,
      jobId
    );

    const analyzedFrames: AnalyzedFrame[] = [];
    let sumCars = 0;
    let sumMotorcycles = 0;
    let sumBuses = 0;
    let sumTrucks = 0;
    let confidenceSum = 0;
    let confidenceCount = 0;
    let peakVehiclesInFrame = 0;

    for (let idx = 0; idx < frames.length; idx++) {
      const frame = frames[idx];
      const base64Img = fs.readFileSync(frame.filePath).toString('base64');

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction:
          'You are an automated traffic computer vision detector. Detect all visible road vehicles in the traffic frame and classify each strictly as car, motorcycle, bus, or truck. Return accurate normalized bounding boxes [ymin, xmin, ymax, xmax] on a 0-1000 scale and confidence between 0.35 and 0.99. Only report vehicles actually visible in the frame.',
        input: [
          {
            type: 'image',
            mime_type: 'image/jpeg',
            data: base64Img,
          },
          {
            type: 'text',
            text: 'Detect every car, motorcycle, bus, and truck in this traffic camera frame with normalized bounding boxes [ymin, xmin, ymax, xmax] (0 to 1000) and confidence score.',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              vehicles: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    vehicle_class: {
                      type: 'string',
                      enum: ['car', 'motorcycle', 'bus', 'truck'],
                    },
                    confidence: { type: 'number' },
                    box_2d: {
                      type: 'array',
                      items: { type: 'integer' },
                    },
                  },
                  required: ['vehicle_class', 'confidence', 'box_2d'],
                },
              },
            },
            required: ['vehicles'],
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || '{"vehicles":[]}';
      let parsedVehicles: DetectedBox[] = [];
      try {
        const obj = JSON.parse(rawJson) as { vehicles?: Array<Partial<DetectedBox>> };
        parsedVehicles = (obj.vehicles || [])
          .filter(
            (v) =>
              v.vehicle_class &&
              ['car', 'motorcycle', 'bus', 'truck'].includes(v.vehicle_class) &&
              Array.isArray(v.box_2d) &&
              v.box_2d.length === 4
          )
          .map((v) => ({
            vehicle_class: v.vehicle_class as DetectedBox['vehicle_class'],
            confidence: Math.min(0.99, Math.max(0.3, Number(v.confidence) || 0.78)),
            box_2d: [
              Math.max(0, Math.min(1000, Math.round(Number(v.box_2d![0])))),
              Math.max(0, Math.min(1000, Math.round(Number(v.box_2d![1])))),
              Math.max(0, Math.min(1000, Math.round(Number(v.box_2d![2])))),
              Math.max(0, Math.min(1000, Math.round(Number(v.box_2d![3])))),
            ],
          }));
      } catch {
        parsedVehicles = [];
      }

      const counts = { car: 0, motorcycle: 0, bus: 0, truck: 0, total: 0 };
      for (const det of parsedVehicles) {
        counts[det.vehicle_class] += 1;
        counts.total += 1;
        confidenceSum += det.confidence;
        confidenceCount += 1;
      }

      sumCars += counts.car;
      sumMotorcycles += counts.motorcycle;
      sumBuses += counts.bus;
      sumTrucks += counts.truck;
      if (counts.total > peakVehiclesInFrame) {
        peakVehiclesInFrame = counts.total;
      }

      analyzedFrames.push({
        frameIndex: frame.frameIndex,
        timestampSec: frame.timestampSec,
        imageUrl: frame.imageUrl,
        width: meta.width,
        height: meta.height,
        counts,
        detections: parsedVehicles,
      });

      db.prepare(`UPDATE detections SET frames_analyzed = ? WHERE id = ?`).run(idx + 1, jobId);
    }

    // Total cumulative detections across sampled key frames & peak density assessment
    const totalVehicles = sumCars + sumMotorcycles + sumBuses + sumTrucks;
    const avgConfidence =
      confidenceCount > 0 ? Math.round((confidenceSum / confidenceCount) * 1000) / 1000 : 0;

    const settings = getThresholdSettings();
    const densityLevel = calculateDensityLevel(totalVehicles, settings);

    db.prepare(
      `UPDATE detections
       SET status = 'completed',
           total_vehicles = ?,
           cars_count = ?,
           buses_count = ?,
           trucks_count = ?,
           motorcycles_count = ?,
           avg_confidence = ?,
           density_level = ?,
           annotated_frames_json = ?
       WHERE id = ?`
    ).run(
      totalVehicles,
      sumCars,
      sumBuses,
      sumTrucks,
      sumMotorcycles,
      avgConfidence,
      densityLevel,
      JSON.stringify(analyzedFrames),
      jobId
    );

    if (locationId) {
      db.prepare(
        `UPDATE monitoring_locations
         SET current_vehicle_count = ?,
             density_level = ?,
             data_source = 'recorded',
             notes = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        totalVehicles,
        densityLevel,
        `Updated from recorded AI detection job #${jobId} (peak ${peakVehiclesInFrame}/frame).`,
        locationId
      );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Vehicle detection processing failed.';
    db.prepare(`UPDATE detections SET status = 'failed', error_message = ? WHERE id = ?`).run(
      message,
      jobId
    );
  }
}

async function executePythonYoloWorker(
  pythonCmd: string,
  jobId: number,
  videoPath: string,
  locationId: number | null
): Promise<void> {
  const scriptPath = path.resolve(process.cwd(), 'ai_detector', 'detect_vehicles.py');
  const jobFramesDir = path.resolve(FRAMES_DIR, String(jobId));
  const outVideoPath = path.resolve(ANNOTATED_DIR, `annotated_${jobId}.mp4`);

  if (!fs.existsSync(jobFramesDir)) {
    fs.mkdirSync(jobFramesDir, { recursive: true });
  }

  return new Promise((resolve) => {
    const child = spawn(pythonCmd, [
      scriptPath,
      '--input',
      videoPath,
      '--output-video',
      outVideoPath,
      '--frames-dir',
      jobFramesDir,
      '--job-id',
      String(jobId),
    ]);

    let stderrBuf = '';
    let lastSummary: {
      frames_total?: number;
      frames_analyzed?: number;
      total_vehicles?: number;
      cars_count?: number;
      buses_count?: number;
      trucks_count?: number;
      motorcycles_count?: number;
      avg_confidence?: number;
      annotated_frames?: AnalyzedFrame[];
    } | null = null;

    child.stdout.on('data', (chunk: Buffer) => {
      const lines = chunk.toString().split('\n').filter(Boolean);
      for (const line of lines) {
        try {
          const msg = JSON.parse(line) as {
            type: string;
            frames_total?: number;
            frames_analyzed?: number;
            summary?: typeof lastSummary;
          };
          if (msg.type === 'progress' && typeof msg.frames_analyzed === 'number') {
            db.prepare(
              `UPDATE detections SET frames_total = ?, frames_analyzed = ? WHERE id = ?`
            ).run(msg.frames_total || 0, msg.frames_analyzed, jobId);
          } else if (msg.type === 'complete' && msg.summary) {
            lastSummary = msg.summary;
          }
        } catch {
          // ignore non-json stdout lines
        }
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString();
    });

    child.on('close', (code) => {
      if (code !== 0 || !lastSummary) {
        db.prepare(`UPDATE detections SET status = 'failed', error_message = ? WHERE id = ?`).run(
          stderrBuf.trim() || `Python YOLO detector exited with code ${code}.`,
          jobId
        );
        resolve();
        return;
      }

      const settings = getThresholdSettings();
      const total = lastSummary.total_vehicles || 0;
      const densityLevel = calculateDensityLevel(total, settings);
      const annotatedVideoUrl = fs.existsSync(outVideoPath)
        ? `/uploads/annotated/annotated_${jobId}.mp4`
        : null;

      db.prepare(
        `UPDATE detections
         SET status = 'completed',
             frames_total = ?,
             frames_analyzed = ?,
             total_vehicles = ?,
             cars_count = ?,
             buses_count = ?,
             trucks_count = ?,
             motorcycles_count = ?,
             avg_confidence = ?,
             density_level = ?,
             annotated_frames_json = ?,
             annotated_video_url = ?
         WHERE id = ?`
      ).run(
        lastSummary.frames_total || 0,
        lastSummary.frames_analyzed || 0,
        total,
        lastSummary.cars_count || 0,
        lastSummary.buses_count || 0,
        lastSummary.trucks_count || 0,
        lastSummary.motorcycles_count || 0,
        lastSummary.avg_confidence || 0,
        densityLevel,
        JSON.stringify(lastSummary.annotated_frames || []),
        annotatedVideoUrl,
        jobId
      );

      if (locationId) {
        db.prepare(
          `UPDATE monitoring_locations
           SET current_vehicle_count = ?,
               density_level = ?,
               data_source = 'recorded',
               notes = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          total,
          densityLevel,
          `Updated from Python YOLOv8 detection job #${jobId}.`,
          locationId
        );
      }
      resolve();
    });
  });
}
