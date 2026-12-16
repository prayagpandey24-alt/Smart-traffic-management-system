import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bus,
  Car,
  Clock,
  RefreshCw,
  Siren,
  TrafficCone,
  Truck,
  Video,
} from 'lucide-react';
import { apiRequest } from '../api';
import type { DashboardPayload, DensityLevel } from '../types';

interface DashboardViewProps {
  token: string;
  onNavigate: (tab: string) => void;
}

function DensityLabel({ level }: { level: DensityLevel }) {
  if (level === 'HIGH') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-400">
        <span className="h-2 w-2 rounded-sm bg-red-500" aria-hidden="true" />
        HIGH DENSITY
      </span>
    );
  }
  if (level === 'MEDIUM') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-400">
        <span className="h-2 w-2 rounded-sm bg-amber-500" aria-hidden="true" />
        MEDIUM DENSITY
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
      <span className="h-2 w-2 rounded-sm bg-emerald-500" aria-hidden="true" />
      LOW DENSITY
    </span>
  );
}

export function DashboardView({ token, onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadDashboard() {
    setLoading(true);
    setError(null);
    try {
      const payload = await apiRequest<DashboardPayload>('/api/dashboard', { token });
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
    const timer = window.setInterval(() => {
      void loadDashboard();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [token]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-[#0E1525] border border-slate-800/80 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl bg-[#0E1525] border border-slate-800/80 animate-pulse" />
          <div className="h-72 rounded-xl bg-[#0E1525] border border-slate-800/80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="p-6 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 flex items-center justify-between">
        <span>{error}</span>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="px-3.5 py-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-xs font-semibold"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;
  const { summary, settings, locations, recentDetections, recentEmergencies } = data;

  return (
    <div className="space-y-6">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Traffic Operations Overview
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Distinguishes recorded AI video detections from simulated intersection models and baseline nodes.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0E1525] hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Data
          </button>
          <button
            type="button"
            onClick={() => onNavigate('detection')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-xs font-semibold text-slate-950 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Video className="h-3.5 w-3.5" />
            Analyze Traffic Video
          </button>
        </div>
      </div>

      {/* Primary Vehicle Counts Row (Recorded Data) */}
      <section aria-label="Detected vehicle counts" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Vehicles Detected</span>
            <Activity className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="font-mono text-3xl font-bold text-white tabular-nums">
            {summary.totalVehicles.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500">
            Recorded · {summary.completedRuns} AI {summary.completedRuns === 1 ? 'run' : 'runs'}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Cars</span>
            <Car className="h-4 w-4 text-blue-400" />
          </div>
          <div className="font-mono text-3xl font-bold text-white tabular-nums">
            {summary.totalCars.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500">Recorded · Passenger class</div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Buses</span>
            <Bus className="h-4 w-4 text-amber-400" />
          </div>
          <div className="font-mono text-3xl font-bold text-white tabular-nums">
            {summary.totalBuses.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500">Recorded · Transit class</div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Trucks</span>
            <Truck className="h-4 w-4 text-rose-400" />
          </div>
          <div className="font-mono text-3xl font-bold text-white tabular-nums">
            {summary.totalTrucks.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500">Recorded · Heavy freight</div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2 col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Total Motorcycles</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="font-mono text-3xl font-bold text-white tabular-nums">
            {summary.totalMotorcycles.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500">Recorded · Two-wheeler</div>
        </div>
      </section>

      {/* Operational & Simulation Metrics Row */}
      <section aria-label="Operational metrics" className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="text-xs text-slate-400">Current Traffic Density</div>
          <div className="pt-1">
            <DensityLabel level={summary.currentDensity} />
          </div>
          <div className="text-xs text-slate-500">
            {summary.densitySource === 'recorded' ? 'Recorded · Latest AI Job' : 'Simulated · Corridor Baseline'}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Signal Simulations</span>
            <TrafficCone className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {summary.activeSignalSimulations}
          </div>
          <div className="text-xs text-slate-500">Simulated · Logged phases</div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Congested Road Count</span>
            <AlertTriangle className="h-4 w-4 text-red-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {summary.congestedRoadCount}
          </div>
          <div className="text-xs text-slate-500">
            Roads &gt; {settings.medium_max} vehicles
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Emergency Events</span>
            <Siren className="h-4 w-4 text-amber-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {summary.emergencyEventsCount}
          </div>
          <div className="text-xs text-slate-500">
            {summary.activeEmergenciesCount > 0
              ? `${summary.activeEmergenciesCount} active priority override`
              : 'No active overrides'}
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-2 col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Average Waiting Time</span>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums">
            {summary.avgWaitingTimeSec}s
          </div>
          <div className="text-xs text-slate-500">Simulated · Phase cycle est.</div>
        </div>
      </section>

      {/* Main Content Split: Road-wise Traffic Status & Recent AI Detections */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Road-wise Traffic Status */}
        <div className="xl:col-span-7 rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Road-Wise Traffic Status
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Thresholds: Low (0–{settings.low_max}) · Medium ({settings.low_max + 1}–{settings.medium_max}) · High (&gt;{settings.medium_max})
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('map')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
            >
              Open Map
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 px-6 font-medium">Monitoring Node</th>
                  <th className="py-3 px-4 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium text-right">Vehicles</th>
                  <th className="py-3 px-6 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {locations.map((loc) => (
                  <tr key={loc.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-3.5 px-6">
                      <div className="font-medium text-slate-100">{loc.name}</div>
                      <div className="text-xs text-slate-400">
                        {loc.road_name} · {loc.direction_code}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span
                        className={
                          loc.data_source === 'recorded' ? 'text-cyan-300 font-medium' : 'text-slate-400'
                        }
                      >
                        {loc.data_source === 'recorded' ? 'Recorded (AI)' : 'Simulated (Model)'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {loc.current_vehicle_count}
                    </td>
                    <td className="py-3.5 px-6">
                      <DensityLabel level={loc.density_level} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Recent Vehicle Detection History & Emergency Alerts */}
        <div className="xl:col-span-5 space-y-6">
          <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Recent AI Vehicle Detections
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('detection')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                Detect Video
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {recentDetections.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-sm text-slate-400">
                  No traffic videos have been processed yet. Upload a video in AI Vehicle Detection to generate real recorded counts.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('detection')}
                  className="px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-xs font-semibold text-slate-950 cursor-pointer"
                >
                  Upload First Traffic Video
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {recentDetections.slice(0, 5).map((det) => (
                  <div
                    key={det.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-100 truncate">
                        {det.video_filename}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {det.engine_used === 'python-yolo' ? 'Python YOLOv8' : 'AI Frame Vision'}
                        {' · '}
                        {det.status === 'completed'
                          ? `${det.cars_count}C ${det.motorcycles_count}M ${det.buses_count}B ${det.trucks_count}T`
                          : det.status}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-semibold text-white tabular-nums">
                        {det.total_vehicles}
                      </div>
                      <div className="text-xs text-slate-400">{det.density_level}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Recent Emergency Alerts
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('signals')}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                Signal Console
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {recentEmergencies.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm text-slate-400">
                  No emergency priority overrides recorded. Trigger an emergency corridor test from Signal Control.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-800/60">
                {recentEmergencies.slice(0, 4).map((em) => (
                  <div
                    key={em.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-4"
                  >
                    <div>
                      <div className="text-sm font-medium text-slate-100">
                        {em.vehicle_type} · {em.vehicle_identifier}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Approach: {em.direction} · {em.priority_duration_sec}s corridor
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        em.status === 'ACTIVE' ? 'text-red-400' : 'text-emerald-400'
                      }`}
                    >
                      {em.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
