export type UserRole = 'admin' | 'operator';

export interface AuthUser {
  id: number;
  fullName: string;
  username: string;
  email: string;
  role: UserRole;
}

export interface AuthStatus {
  initialized: boolean;
  envAdminConfigured: boolean;
  authenticated: boolean;
  user: AuthUser | null;
}

export type DensityLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type Direction = 'NORTH' | 'SOUTH' | 'EAST' | 'WEST';

export interface ThresholdSettings {
  low_max: number;
  medium_max: number;
  low_green_sec: number;
  medium_green_sec: number;
  high_green_sec: number;
  yellow_sec: number;
  all_red_sec: number;
}

export interface MonitoringLocation {
  id: number;
  name: string;
  road_name: string;
  latitude: number;
  longitude: number;
  direction_code: Direction | 'CORRIDOR';
  current_vehicle_count: number;
  density_level: DensityLevel;
  data_source: 'recorded' | 'simulated';
  notes: string;
  updated_at: string;
}

export interface DetectedBox {
  vehicle_class: 'car' | 'motorcycle' | 'bus' | 'truck';
  confidence: number;
  box_2d: [number, number, number, number];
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

export interface DetectionRecord {
  id: number;
  location_id: number | null;
  location_name?: string | null;
  uploaded_by?: string;
  video_filename: string;
  video_size_bytes: number;
  duration_sec: number;
  engine_used: 'python-yolo' | 'gemini-vision';
  status: 'processing' | 'completed' | 'failed';
  frames_total: number;
  frames_analyzed: number;
  total_vehicles: number;
  cars_count: number;
  buses_count: number;
  trucks_count: number;
  motorcycles_count: number;
  avg_confidence: number;
  density_level: DensityLevel;
  annotated_frames?: AnalyzedFrame[];
  annotated_video_url?: string | null;
  error_message?: string | null;
  created_at: string;
}

export interface SignalEvent {
  id: number;
  mode: 'automatic' | 'manual' | 'emergency';
  active_direction: Direction;
  phase: 'GREEN' | 'YELLOW' | 'ALL_RED';
  duration_sec: number;
  vehicle_count: number;
  density_level: DensityLevel;
  notes: string;
  operator_name?: string;
  created_at: string;
}

export interface EmergencyEvent {
  id: number;
  vehicle_type: 'Ambulance' | 'Fire Brigade' | 'Emergency Response';
  vehicle_identifier: string;
  direction: Direction;
  status: 'ACTIVE' | 'CLEARED';
  priority_duration_sec: number;
  notes: string;
  triggered_by?: string;
  triggered_at: string;
  cleared_at?: string | null;
}

export interface AiCapabilities {
  pythonCommand: string | null;
  pythonYoloAvailable: boolean;
  pythonYoloDetails: string;
  ffmpegAvailable: boolean;
  geminiVisionAvailable: boolean;
}

export interface DashboardPayload {
  summary: {
    totalVehicles: number;
    totalCars: number;
    totalBuses: number;
    totalTrucks: number;
    totalMotorcycles: number;
    completedRuns: number;
    currentDensity: DensityLevel;
    densitySource: 'recorded' | 'simulated';
    activeSignalSimulations: number;
    congestedRoadCount: number;
    emergencyEventsCount: number;
    activeEmergenciesCount: number;
    avgWaitingTimeSec: number;
  };
  settings: ThresholdSettings;
  locations: MonitoringLocation[];
  recentDetections: DetectionRecord[];
  recentEmergencies: EmergencyEvent[];
  recentSignals: SignalEvent[];
}

export interface AnalyticsPayload {
  detections: DetectionRecord[];
  hourly: Array<{ hour_bucket: string; vehicle_count: number; job_count: number }>;
  daily: Array<{ day_bucket: string; vehicle_count: number; job_count: number }>;
  categoryTotals: {
    cars: number;
    motorcycles: number;
    buses: number;
    trucks: number;
  };
  roadDensity: MonitoringLocation[];
  signalActivity: Array<{
    active_direction: Direction;
    mode: string;
    event_count: number;
    avg_duration_sec: number;
  }>;
  recentSignals: SignalEvent[];
  emergencyHistory: EmergencyEvent[];
}
