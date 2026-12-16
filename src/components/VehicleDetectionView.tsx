import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  FileVideo,
  Layers,
  Loader2,
  Terminal,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedCsv } from '../api';
import type {
  AiCapabilities,
  AnalyzedFrame,
  AuthUser,
  DetectionRecord,
  MonitoringLocation,
  ThresholdSettings,
} from '../types';

interface VehicleDetectionViewProps {
  token: string;
  user: AuthUser;
}

const BOX_COLORS: Record<string, string> = {
  car: '#06B6D4',
  motorcycle: '#10B981',
  bus: '#F59E0B',
  truck: '#EF4444',
};

export function VehicleDetectionView({ token, user }: VehicleDetectionViewProps) {
  const [capabilities, setCapabilities] = useState<AiCapabilities | null>(null);
  const [locations, setLocations] = useState<MonitoringLocation[]>([]);
  const [settings, setSettings] = useState<ThresholdSettings | null>(null);
  const [history, setHistory] = useState<DetectionRecord[]>([]);
  const [selectedJob, setSelectedJob] = useState<DetectionRecord | null>(null);
  const [activeFrameIdx, setActiveFrameIdx] = useState(0);

  const [file, setFile] = useState<File | null>(null);
  const [engine, setEngine] = useState<'gemini-vision' | 'python-yolo'>('gemini-vision');
  const [locationId, setLocationId] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  async function loadInitial() {
    try {
      const [caps, locs, dets, cfg] = await Promise.all([
        apiRequest<AiCapabilities>('/api/ai/status', { token }),
        apiRequest<{ locations: MonitoringLocation[] }>('/api/locations', { token }),
        apiRequest<{ detections: DetectionRecord[] }>('/api/detections', { token }),
        apiRequest<{ settings: ThresholdSettings }>('/api/settings', { token }),
      ]);
      setCapabilities(caps);
      setLocations(locs.locations);
      setHistory(dets.detections);
      setSettings(cfg.settings);

      if (caps.pythonYoloAvailable && !caps.geminiVisionAvailable) {
        setEngine('python-yolo');
      }

      if (dets.detections.length > 0 && !selectedJob) {
        void loadJobDetail(dets.detections[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load detection workspace.');
    }
  }

  async function loadJobDetail(id: number) {
    try {
      const res = await apiRequest<{ detection: DetectionRecord }>(`/api/detections/${id}`, {
        token,
      });
      setSelectedJob(res.detection);
      setActiveFrameIdx(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load detection details.');
    }
  }

  useEffect(() => {
    void loadInitial();
  }, [token]);

  // Poll active job if processing
  useEffect(() => {
    if (!selectedJob || selectedJob.status !== 'processing') return;
    const interval = window.setInterval(async () => {
      try {
        const res = await apiRequest<{ detection: DetectionRecord }>(
          `/api/detections/${selectedJob.id}`,
          { token }
        );
        setSelectedJob(res.detection);
        if (res.detection.status !== 'processing') {
          const listRes = await apiRequest<{ detections: DetectionRecord[] }>('/api/detections', {
            token,
          });
          setHistory(listRes.detections);
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => window.clearInterval(interval);
  }, [selectedJob?.id, selectedJob?.status, token]);

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!file) {
      setError('Select a traffic video file (.mp4, .avi, .mov, .webm, .mkv) first.');
      return;
    }

    const allowedExt = ['.mp4', '.avi', '.mov', '.webm', '.mkv'];
    const lowerName = file.name.toLowerCase();
    if (!allowedExt.some((ext) => lowerName.endsWith(ext))) {
      setError('Unsupported format. Upload MP4, AVI, MOV, WEBM, or MKV traffic footage.');
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError('Video exceeds 100 MB maximum file size.');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('video', file);
      formData.append('engine', engine);
      if (locationId) {
        formData.append('locationId', locationId);
      }

      const res = await apiRequest<{ jobId: number }>('/api/detections/process', {
        method: 'POST',
        token,
        body: formData,
        isFormData: true,
      });

      setFile(null);
      await loadJobDetail(res.jobId);
      const listRes = await apiRequest<{ detections: DetectionRecord[] }>('/api/detections', {
        token,
      });
      setHistory(listRes.detections);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start AI detection.');
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteJob(id: number) {
    try {
      await apiRequest(`/api/detections/${id}`, { method: 'DELETE', token });
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (selectedJob?.id === id) {
        setSelectedJob(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete detection.');
    }
  }

  function downloadJsonReport(job: DetectionRecord) {
    const report = {
      id: job.id,
      video_filename: job.video_filename,
      engine_used: job.engine_used,
      duration_sec: job.duration_sec,
      total_vehicles: job.total_vehicles,
      breakdown: {
        cars: job.cars_count,
        motorcycles: job.motorcycles_count,
        buses: job.buses_count,
        trucks: job.trucks_count,
      },
      avg_confidence: job.avg_confidence,
      density_level: job.density_level,
      thresholds_used: settings,
      created_at: job.created_at,
      frames: job.annotated_frames || [],
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `detection_report_${job.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const frames: AnalyzedFrame[] = selectedJob?.annotated_frames || [];
  const activeFrame = frames[activeFrameIdx] || null;
  const progressPct =
    selectedJob && selectedJob.frames_total > 0
      ? Math.round((selectedJob.frames_analyzed / selectedJob.frames_total) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            AI Vehicle Detection & Counting
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Upload real intersection footage to detect cars, motorcycles, buses, and trucks with bounding boxes and confidence scores.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowSetupGuide((v) => !v)}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0E1525] hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Terminal className="h-3.5 w-3.5 text-cyan-400" />
          {showSetupGuide ? 'Hide Python YOLO Guide' : 'Python OpenCV + YOLO Setup'}
        </button>
      </div>

      {/* Honest AI Engine Status */}
      {capabilities && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-[#0E1525] border border-slate-800/80 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-300">
                Local Python OpenCV + YOLOv8 Engine
              </div>
              <p className="text-xs text-slate-400">{capabilities.pythonYoloDetails}</p>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap ${
                capabilities.pythonYoloAvailable ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {capabilities.pythonYoloAvailable ? 'Ready' : 'Not Installed'}
            </span>
          </div>

          <div className="p-4 rounded-xl bg-[#0E1525] border border-slate-800/80 flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-slate-300">
                Server AI Frame Vision (FFmpeg + Multimodal Vision)
              </div>
              <p className="text-xs text-slate-400">
                {capabilities.ffmpegAvailable && capabilities.geminiVisionAvailable
                  ? 'FFmpeg frame extractor and server AI vision detector are active.'
                  : !capabilities.ffmpegAvailable
                    ? 'FFmpeg not detected on host.'
                    : 'Server AI API key is not configured.'}
              </p>
            </div>
            <span
              className={`text-xs font-semibold whitespace-nowrap ${
                capabilities.ffmpegAvailable && capabilities.geminiVisionAvailable
                  ? 'text-emerald-400'
                  : 'text-red-400'
              }`}
            >
              {capabilities.ffmpegAvailable && capabilities.geminiVisionAvailable
                ? 'Active'
                : 'Unavailable'}
            </span>
          </div>
        </div>
      )}

      {/* Expandable Python OpenCV + YOLOv8 Setup Instructions */}
      {showSetupGuide && (
        <div className="p-5 rounded-xl bg-[#0B1221] border border-cyan-500/30 space-y-3">
          <h3 className="font-display text-sm font-semibold text-white">
            Installing Local Python OpenCV & Pretrained YOLOv8 (Windows / Linux)
          </h3>
          <p className="text-xs text-slate-300 leading-relaxed">
            This repository includes a dedicated OpenCV + Ultralytics YOLOv8 worker at{' '}
            <code className="font-mono text-cyan-300">ai_detector/detect_vehicles.py</code>. To run local offline YOLO inference on your Windows computer:
          </p>
          <pre className="p-3.5 rounded-lg bg-[#070B14] border border-slate-800 font-mono text-xs text-slate-200 overflow-x-auto">
{`python -m venv .venv
.venv\\Scripts\\activate
pip install -r ai_detector\\requirements.txt`}
          </pre>
          <p className="text-xs text-slate-400">
            Once installed, restart the server and select <strong className="text-slate-200">Local Python OpenCV + YOLOv8</strong> below. Ultralytics will automatically load <code className="font-mono text-cyan-300">yolov8n.pt</code> and generate an annotated MP4 output.
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200 flex items-start gap-2.5"
        >
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Upload & Configuration Panel */}
        <form
          onSubmit={handleUpload}
          className="xl:col-span-4 p-6 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-5 self-start"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Upload Traffic Video
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Supported: MP4, AVI, MOV, WEBM, MKV · Max 100 MB
            </p>
          </div>

          <label className="block border border-dashed border-slate-700 hover:border-cyan-500/70 rounded-xl p-6 text-center cursor-pointer transition-colors bg-[#090E1A]">
            <input
              type="file"
              accept=".mp4,.avi,.mov,.webm,.mkv,video/*"
              className="sr-only"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setError(null);
              }}
            />
            <UploadCloud className="h-8 w-8 text-cyan-400 mx-auto mb-2" />
            <div className="text-sm font-medium text-slate-200">
              {file ? file.name : 'Choose traffic video from computer'}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {file
                ? `${(file.size / (1024 * 1024)).toFixed(2)} MB ready for detection`
                : 'Click to browse local video files'}
            </div>
          </label>

          <div className="space-y-1.5">
            <label htmlFor="ai-engine" className="block text-xs font-medium text-slate-300">
              AI Detection Engine
            </label>
            <select
              id="ai-engine"
              value={engine}
              onChange={(e) => setEngine(e.target.value as 'gemini-vision' | 'python-yolo')}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-500"
            >
              <option value="gemini-vision">
                Server AI Frame Vision {capabilities?.geminiVisionAvailable ? '(Active)' : '(Unavailable)'}
              </option>
              <option value="python-yolo">
                Local Python OpenCV + YOLOv8 {capabilities?.pythonYoloAvailable ? '(Ready)' : '(Requires Local Setup)'}
              </option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="loc-select" className="block text-xs font-medium text-slate-300">
              Link to Monitoring Location (Optional)
            </label>
            <select
              id="loc-select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white focus:outline-none focus:border-cyan-500"
            >
              <option value="">Do not update map node</option>
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.direction_code})
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={uploading || !file}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
          >
            {uploading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Uploading & Starting...
              </>
            ) : (
              <>
                <Cpu className="h-4 w-4" />
                Run AI Vehicle Detection
              </>
            )}
          </button>

          {settings && (
            <div className="pt-3 border-t border-slate-800/80 text-xs text-slate-400 space-y-1">
              <div className="font-medium text-slate-300">Density Classification Thresholds</div>
              <div>Low: 0–{settings.low_max} vehicles · Medium: {settings.low_max + 1}–{settings.medium_max} · High: &gt;{settings.medium_max}</div>
            </div>
          )}
        </form>

        {/* Results & Bounding Box Frame Inspector */}
        <div className="xl:col-span-8 space-y-6">
          {selectedJob ? (
            <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-base font-semibold text-white">
                      Detection Job #{selectedJob.id} — {selectedJob.video_filename}
                    </h2>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Engine: {selectedJob.engine_used === 'python-yolo' ? 'Python OpenCV + YOLOv8' : 'Server AI Frame Vision'}
                    {' · '}
                    Duration: {selectedJob.duration_sec}s
                    {selectedJob.location_name ? ` · Node: ${selectedJob.location_name}` : ''}
                  </div>
                </div>

                {selectedJob.status === 'completed' && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadJsonReport(selectedJob)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#090E1A] hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      JSON Report
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void downloadAuthenticatedCsv(
                          '/api/reports/export?type=detections',
                          'vehicle_detection_report.csv',
                          token
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs font-medium text-cyan-300 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      CSV Report
                    </button>
                  </div>
                )}
              </div>

              {selectedJob.status === 'processing' && (
                <div className="p-8 space-y-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="flex items-center gap-2 text-cyan-300 font-medium">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Analyzing extracted video frames...
                    </span>
                    <span className="font-mono text-slate-300 tabular-nums">
                      {selectedJob.frames_analyzed} / {selectedJob.frames_total || '?'} frames ({progressPct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-900 overflow-hidden">
                    <div
                      className="h-full bg-cyan-500 transition-all duration-300"
                      style={{ width: `${Math.max(8, progressPct)}%` }}
                    />
                  </div>
                </div>
              )}

              {selectedJob.status === 'failed' && (
                <div className="p-6 bg-red-500/10 text-red-200 text-sm space-y-2">
                  <div className="font-semibold flex items-center gap-2 text-red-300">
                    <AlertCircle className="h-4 w-4" />
                    Processing Halted — No Detections Recorded
                  </div>
                  <p>{selectedJob.error_message || 'Detection job failed.'}</p>
                </div>
              )}

              {selectedJob.status === 'completed' && (
                <div className="p-6 space-y-6">
                  {/* Detection Summary Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                    <div className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800">
                      <div className="text-xs text-slate-400">Total</div>
                      <div className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
                        {selectedJob.total_vehicles}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800">
                      <div className="text-xs text-cyan-400">Cars</div>
                      <div className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
                        {selectedJob.cars_count}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800">
                      <div className="text-xs text-emerald-400">Motorcycles</div>
                      <div className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
                        {selectedJob.motorcycles_count}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800">
                      <div className="text-xs text-amber-400">Buses</div>
                      <div className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
                        {selectedJob.buses_count}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800">
                      <div className="text-xs text-rose-400">Trucks</div>
                      <div className="font-mono text-xl font-bold text-white tabular-nums mt-0.5">
                        {selectedJob.trucks_count}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-lg bg-[#090E1A] border border-slate-800">
                      <div className="text-xs text-slate-400">Density</div>
                      <div
                        className={`font-mono text-base font-bold mt-1 ${
                          selectedJob.density_level === 'HIGH'
                            ? 'text-red-400'
                            : selectedJob.density_level === 'MEDIUM'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {selectedJob.density_level}
                      </div>
                    </div>
                  </div>

                  {/* Annotated Frame Viewer with Real Bounding Boxes */}
                  {activeFrame ? (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                        <span className="flex items-center gap-1.5 text-slate-200 font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          Frame {activeFrame.frameIndex} ({activeFrame.timestampSec}s) ·{' '}
                          {activeFrame.counts.total} vehicles detected · Avg confidence{' '}
                          {Math.round(selectedJob.avg_confidence * 100)}%
                        </span>
                        <div className="flex items-center gap-3">
                          {(['car', 'motorcycle', 'bus', 'truck'] as const).map((cls) => (
                            <span key={cls} className="inline-flex items-center gap-1">
                              <span
                                className="h-2.5 w-2.5 rounded-xs"
                                style={{ backgroundColor: BOX_COLORS[cls] }}
                              />
                              <span className="capitalize">{cls}</span>
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="relative w-full overflow-hidden rounded-lg border border-slate-800 bg-black">
                        <img
                          src={activeFrame.imageUrl}
                          alt={`Analyzed traffic frame ${activeFrame.frameIndex}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-auto block"
                        />
                        <svg
                          viewBox="0 0 1000 1000"
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          {activeFrame.detections.map((box, bIdx) => {
                            const [ymin, xmin, ymax, xmax] = box.box_2d;
                            const color = BOX_COLORS[box.vehicle_class] || '#06B6D4';
                            const labelText = `${box.vehicle_class.toUpperCase()} ${Math.round(box.confidence * 100)}%`;
                            return (
                              <g key={bIdx}>
                                <rect
                                  x={xmin}
                                  y={ymin}
                                  width={Math.max(4, xmax - xmin)}
                                  height={Math.max(4, ymax - ymin)}
                                  fill="none"
                                  stroke={color}
                                  strokeWidth="4"
                                />
                                <rect
                                  x={xmin}
                                  y={Math.max(0, ymin - 28)}
                                  width={Math.min(260, labelText.length * 14 + 14)}
                                  height="26"
                                  fill={color}
                                />
                                <text
                                  x={xmin + 6}
                                  y={Math.max(18, ymin - 9)}
                                  fill="#070B14"
                                  fontSize="17"
                                  fontWeight="700"
                                  fontFamily="JetBrains Mono, monospace"
                                >
                                  {labelText}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      {/* Frame Scrubber */}
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {frames.map((fr, i) => (
                          <button
                            key={fr.frameIndex}
                            type="button"
                            onClick={() => setActiveFrameIdx(i)}
                            className={`px-3 py-1.5 rounded-lg border text-xs font-mono whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              i === activeFrameIdx
                                ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-semibold'
                                : 'bg-[#090E1A] text-slate-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            F{fr.frameIndex} · {fr.timestampSec}s ({fr.counts.total})
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-slate-400">
                      No frame snapshots available for this run.
                    </div>
                  )}

                  {selectedJob.annotated_video_url && (
                    <div className="space-y-2 pt-2 border-t border-slate-800/80">
                      <div className="text-xs font-semibold text-slate-300">
                        YOLOv8 Annotated Output Video
                      </div>
                      <video
                        controls
                        src={selectedJob.annotated_video_url}
                        className="w-full rounded-lg border border-slate-800 bg-black"
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-10 rounded-xl bg-[#0E1525] border border-slate-800/80 text-center space-y-3">
              <FileVideo className="h-10 w-10 text-slate-500 mx-auto" />
              <h3 className="font-display text-base font-semibold text-white">
                No Detection Selected
              </h3>
              <p className="text-sm text-slate-400 max-w-md mx-auto">
                Upload a traffic video on the left or pick a previously analyzed job from the history table below to inspect bounding boxes and vehicle counts.
              </p>
            </div>
          )}

          {/* Detection History Table */}
          <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-400" />
                <h2 className="font-display text-base font-semibold text-white">
                  Saved Detection History
                </h2>
              </div>
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {history.length} records
              </span>
            </div>

            {history.length === 0 ? (
              <div className="p-6 text-sm text-slate-400 text-center">
                Database detection history is empty. Process your first traffic video to save results.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                      <th className="py-3 px-5 font-medium">Video File</th>
                      <th className="py-3 px-3 font-medium">Engine</th>
                      <th className="py-3 px-3 font-medium text-right">Total</th>
                      <th className="py-3 px-3 font-medium">Density</th>
                      <th className="py-3 px-3 font-medium">Status</th>
                      <th className="py-3 px-5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {history.map((item) => (
                      <tr
                        key={item.id}
                        className={`hover:bg-slate-800/30 transition-colors ${
                          selectedJob?.id === item.id ? 'bg-cyan-500/5' : ''
                        }`}
                      >
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-100 max-w-[210px] truncate">
                            {item.video_filename}
                          </div>
                          <div className="text-xs text-slate-500">
                            {new Date(item.created_at + 'Z').toLocaleString()}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-300">
                          {item.engine_used === 'python-yolo' ? 'YOLOv8' : 'AI Vision'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-white tabular-nums">
                          {item.total_vehicles}
                        </td>
                        <td className="py-3 px-3 text-xs font-semibold">
                          <span
                            className={
                              item.density_level === 'HIGH'
                                ? 'text-red-400'
                                : item.density_level === 'MEDIUM'
                                  ? 'text-amber-400'
                                  : 'text-emerald-400'
                            }
                          >
                            {item.density_level}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-300 capitalize">
                          {item.status}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => void loadJobDetail(item.id)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 font-medium cursor-pointer"
                          >
                            Inspect
                          </button>
                          {user.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteJob(item.id)}
                              aria-label={`Delete detection ${item.id}`}
                              className="p-1.5 rounded text-slate-400 hover:text-red-400 cursor-pointer align-middle"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
