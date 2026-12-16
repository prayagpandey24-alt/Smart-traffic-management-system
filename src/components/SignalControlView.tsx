import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Siren,
  SlidersHorizontal,
} from 'lucide-react';
import { apiRequest } from '../api';
import type {
  DensityLevel,
  DetectionRecord,
  Direction,
  EmergencyEvent,
  SignalEvent,
  ThresholdSettings,
} from '../types';

interface SignalControlViewProps {
  token: string;
}

const DIRECTIONS: Direction[] = ['NORTH', 'EAST', 'SOUTH', 'WEST'];

type Phase = 'GREEN' | 'YELLOW' | 'ALL_RED';

function getDensity(count: number, settings: ThresholdSettings): DensityLevel {
  if (count <= settings.low_max) return 'LOW';
  if (count <= settings.medium_max) return 'MEDIUM';
  return 'HIGH';
}

function getGreenDuration(count: number, settings: ThresholdSettings): number {
  const density = getDensity(count, settings);
  if (density === 'LOW') return settings.low_green_sec;
  if (density === 'MEDIUM') return settings.medium_green_sec;
  return settings.high_green_sec;
}

function SignalHead({
  direction,
  light,
  secondsLeft,
  vehicleCount,
  density,
  isEmergencyTarget,
}: {
  direction: Direction;
  light: 'RED' | 'YELLOW' | 'GREEN';
  secondsLeft: number | null;
  vehicleCount: number;
  density: DensityLevel;
  isEmergencyTarget: boolean;
}) {
  return (
    <div
      className={`p-3.5 rounded-xl border transition-colors ${
        isEmergencyTarget
          ? 'bg-red-950/50 border-red-500/70'
          : light === 'GREEN'
            ? 'bg-emerald-950/30 border-emerald-500/50'
            : light === 'YELLOW'
              ? 'bg-amber-950/30 border-amber-500/50'
              : 'bg-[#090E1A] border-slate-800'
      }`}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="font-display text-xs font-bold tracking-wide text-white">
          {direction}
        </span>
        <span className="font-mono text-xs font-semibold tabular-nums text-slate-300">
          {secondsLeft !== null ? `${String(secondsLeft).padStart(2, '0')}s` : 'HOLD'}
        </span>
      </div>

      {/* Red / Yellow / Green Signal Bulbs */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 bg-black/70 px-2.5 py-1.5 rounded-lg border border-slate-800">
          <span
            aria-label={`${direction} red light ${light === 'RED' ? 'on' : 'off'}`}
            className={`h-3.5 w-3.5 rounded-full transition-all ${
              light === 'RED'
                ? 'bg-red-500 shadow-[0_0_12px_rgba(239,68,68,0.85)]'
                : 'bg-red-950/60'
            }`}
          />
          <span
            aria-label={`${direction} yellow light ${light === 'YELLOW' ? 'on' : 'off'}`}
            className={`h-3.5 w-3.5 rounded-full transition-all ${
              light === 'YELLOW'
                ? 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.85)]'
                : 'bg-amber-950/60'
            }`}
          />
          <span
            aria-label={`${direction} green light ${light === 'GREEN' ? 'on' : 'off'}`}
            className={`h-3.5 w-3.5 rounded-full transition-all ${
              light === 'GREEN'
                ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]'
                : 'bg-emerald-950/60'
            }`}
          />
        </div>

        <div className="text-right">
          <div className="font-mono text-xs text-white tabular-nums">
            {vehicleCount} veh
          </div>
          <div
            className={`text-[11px] font-semibold ${
              density === 'HIGH'
                ? 'text-red-400'
                : density === 'MEDIUM'
                  ? 'text-amber-400'
                  : 'text-emerald-400'
            }`}
          >
            {density}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SignalControlView({ token }: SignalControlViewProps) {
  const [settings, setSettings] = useState<ThresholdSettings>({
    low_max: 10,
    medium_max: 25,
    low_green_sec: 12,
    medium_green_sec: 24,
    high_green_sec: 38,
    yellow_sec: 4,
    all_red_sec: 1,
  });

  const [counts, setCounts] = useState<Record<Direction, number>>({
    NORTH: 18,
    EAST: 29,
    SOUTH: 8,
    WEST: 14,
  });

  const [mode, setMode] = useState<'automatic' | 'manual'>('automatic');
  const [running, setRunning] = useState(true);
  const [activeDir, setActiveDir] = useState<Direction>('NORTH');
  const [phase, setPhase] = useState<Phase>('GREEN');
  const [countdown, setCountdown] = useState<number>(24);
  const [pendingTargetDir, setPendingTargetDir] = useState<Direction | null>(null);

  // Emergency priority state
  const [activeEmergency, setActiveEmergency] = useState<EmergencyEvent | null>(null);
  const [emergencyType, setEmergencyType] = useState<
    'Ambulance' | 'Fire Brigade' | 'Emergency Response'
  >('Ambulance');
  const [emergencyId, setEmergencyId] = useState('AMB-104');
  const [emergencyDir, setEmergencyDir] = useState<Direction>('EAST');
  const [emergencyDuration, setEmergencyDuration] = useState(25);
  const [emergencyNotes, setEmergencyNotes] = useState('');

  const [signalHistory, setSignalHistory] = useState<SignalEvent[]>([]);
  const [emergencies, setEmergencies] = useState<EmergencyEvent[]>([]);
  const [recentDetections, setRecentDetections] = useState<DetectionRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Keep latest state accessible to interval callback
  const stateRef = useRef({
    running,
    mode,
    activeDir,
    phase,
    countdown,
    pendingTargetDir,
    counts,
    settings,
    activeEmergency,
  });
  stateRef.current = {
    running,
    mode,
    activeDir,
    phase,
    countdown,
    pendingTargetDir,
    counts,
    settings,
    activeEmergency,
  };

  async function logSignalEvent(
    evMode: 'automatic' | 'manual' | 'emergency',
    dir: Direction,
    evPhase: Phase,
    durationSec: number,
    vehCount: number,
    notes: string
  ) {
    try {
      const res = await apiRequest<{ event: SignalEvent }>('/api/signals/events', {
        method: 'POST',
        token,
        body: {
          mode: evMode,
          active_direction: dir,
          phase: evPhase,
          duration_sec: durationSec,
          vehicle_count: vehCount,
          notes,
        },
      });
      setSignalHistory((prev) => [res.event, ...prev].slice(0, 30));
    } catch {
      // ignore background log failure
    }
  }

  useEffect(() => {
    async function loadInitial() {
      try {
        const [cfg, sigs, ems, dets] = await Promise.all([
          apiRequest<{ settings: ThresholdSettings }>('/api/settings', { token }),
          apiRequest<{ events: SignalEvent[] }>('/api/signals/events', { token }),
          apiRequest<{ emergencies: EmergencyEvent[] }>('/api/emergencies', { token }),
          apiRequest<{ detections: DetectionRecord[] }>('/api/detections', { token }),
        ]);
        setSettings(cfg.settings);
        setSignalHistory(sigs.events);
        setEmergencies(ems.emergencies);
        setRecentDetections(dets.detections.filter((d) => d.status === 'completed'));

        const openEm = ems.emergencies.find((e) => e.status === 'ACTIVE') || null;
        if (openEm) {
          setActiveEmergency(openEm);
          setActiveDir(openEm.direction);
          setPhase('GREEN');
          setCountdown(openEm.priority_duration_sec);
        } else {
          setCountdown(getGreenDuration(counts.NORTH, cfg.settings));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load signal configuration.');
      }
    }
    void loadInitial();
  }, [token]);

  // Core 1-second simulation tick with strict conflict-free transition state machine
  useEffect(() => {
    const timer = window.setInterval(() => {
      const st = stateRef.current;
      if (!st.running) return;

      if (st.countdown > 1) {
        setCountdown((c) => c - 1);
        return;
      }

      // Transition when countdown reaches 0
      if (st.activeEmergency) {
        const em = st.activeEmergency;
        if (st.activeDir !== em.direction) {
          // Safely clear current conflicting approach first
          if (st.phase === 'GREEN') {
            setPhase('YELLOW');
            setCountdown(st.settings.yellow_sec);
            setPendingTargetDir(em.direction);
            return;
          }
          if (st.phase === 'YELLOW') {
            setPhase('ALL_RED');
            setCountdown(st.settings.all_red_sec);
            setPendingTargetDir(em.direction);
            return;
          }
          if (st.phase === 'ALL_RED') {
            setActiveDir(em.direction);
            setPhase('GREEN');
            setCountdown(em.priority_duration_sec);
            setPendingTargetDir(null);
            return;
          }
        } else {
          // Emergency green timer finished -> auto-clear emergency and restore adaptive cycle
          void handleClearEmergency(em.id);
          return;
        }
      }

      if (st.phase === 'GREEN') {
        if (st.mode === 'manual' && !st.pendingTargetDir) {
          // Hold manual green until operator requests a direction change
          setCountdown(1);
          return;
        }
        setPhase('YELLOW');
        setCountdown(st.settings.yellow_sec);
        void logSignalEvent(
          st.mode,
          st.activeDir,
          'YELLOW',
          st.settings.yellow_sec,
          st.counts[st.activeDir],
          `Yellow clearance before switching from ${st.activeDir}.`
        );
      } else if (st.phase === 'YELLOW') {
        setPhase('ALL_RED');
        setCountdown(st.settings.all_red_sec);
      } else {
        // ALL_RED finished -> select next safe direction
        const nextDir =
          st.pendingTargetDir ||
          DIRECTIONS[(DIRECTIONS.indexOf(st.activeDir) + 1) % DIRECTIONS.length];
        const nextGreen = getGreenDuration(st.counts[nextDir], st.settings);
        setPendingTargetDir(null);
        setActiveDir(nextDir);
        setPhase('GREEN');
        setCountdown(nextGreen);
        void logSignalEvent(
          st.mode,
          nextDir,
          'GREEN',
          nextGreen,
          st.counts[nextDir],
          `Adaptive ${getDensity(st.counts[nextDir], st.settings)} density green phase (${nextDir}).`
        );
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [token]);

  function getLightFor(dir: Direction): 'RED' | 'YELLOW' | 'GREEN' {
    if (phase === 'ALL_RED') return 'RED';
    if (dir !== activeDir) return 'RED';
    return phase;
  }

  function handleManualSwitch(target: Direction) {
    if (activeEmergency) {
      setError('Clear the active emergency priority override before manual switching.');
      return;
    }
    setError(null);
    setMode('manual');
    setRunning(true);

    if (target === activeDir && phase === 'GREEN') {
      return;
    }

    // Never grant immediate green if another direction is green — force Yellow -> All Red first
    setPendingTargetDir(target);
    if (phase === 'GREEN') {
      setPhase('YELLOW');
      setCountdown(settings.yellow_sec);
      void logSignalEvent(
        'manual',
        activeDir,
        'YELLOW',
        settings.yellow_sec,
        counts[activeDir],
        `Manual switch requested to ${target}; safe yellow clearance started.`
      );
    }
  }

  function handleResetSimulation() {
    if (activeEmergency) return;
    setRunning(false);
    setMode('automatic');
    setPendingTargetDir(null);
    setActiveDir('NORTH');
    setPhase('GREEN');
    setCountdown(getGreenDuration(counts.NORTH, settings));
  }

  async function handleTriggerEmergency(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!emergencyId.trim()) {
      setError('Enter an emergency vehicle unit identifier (e.g. AMB-104).');
      return;
    }

    try {
      const res = await apiRequest<{ emergency: EmergencyEvent }>('/api/emergencies', {
        method: 'POST',
        token,
        body: {
          vehicle_type: emergencyType,
          vehicle_identifier: emergencyId.trim(),
          direction: emergencyDir,
          priority_duration_sec: emergencyDuration,
          notes: emergencyNotes.trim(),
        },
      });

      const created = res.emergency;
      setActiveEmergency(created);
      setEmergencies((prev) => [created, ...prev]);
      setRunning(true);

      if (activeDir === emergencyDir && phase === 'GREEN') {
        setCountdown(created.priority_duration_sec);
      } else {
        // Safely transition conflicting approach to red first
        setPendingTargetDir(emergencyDir);
        if (phase === 'GREEN') {
          setPhase('YELLOW');
          setCountdown(settings.yellow_sec);
        }
      }
      setEmergencyNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to trigger emergency priority.');
    }
  }

  async function handleClearEmergency(id: number) {
    try {
      const res = await apiRequest<{ emergency: EmergencyEvent }>(
        `/api/emergencies/${id}/clear`,
        { method: 'POST', token }
      );
      setActiveEmergency(null);
      setEmergencies((prev) => prev.map((e) => (e.id === id ? res.emergency : e)));
      // Safely transition back into normal adaptive cycle
      setPhase('YELLOW');
      setCountdown(settings.yellow_sec);
      setPendingTargetDir(
        DIRECTIONS[(DIRECTIONS.indexOf(activeDir) + 1) % DIRECTIONS.length]
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear emergency state.');
    }
  }

  function importDetectionToApproach(detId: number, dir: Direction) {
    const found = recentDetections.find((d) => d.id === detId);
    if (!found) return;
    setCounts((prev) => ({ ...prev, [dir]: found.total_vehicles }));
  }

  const activeGreenCount = DIRECTIONS.filter((d) => getLightFor(d) === 'GREEN').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Smart 4-Way Signal Control & Emergency Priority
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Software simulation of adaptive intersection timing and conflict-free emergency corridor overrides. Not connected to physical traffic hardware.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setRunning((r) => !r)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Pause Simulation' : 'Start Simulation'}
          </button>
          <button
            type="button"
            onClick={handleResetSimulation}
            disabled={Boolean(activeEmergency)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E1525] hover:bg-slate-800 border border-slate-800 disabled:opacity-40 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Active Emergency Banner */}
      {activeEmergency && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/15 border border-red-500/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <Siren className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-display text-sm font-bold text-red-200">
                EMERGENCY PRIORITY ACTIVE — {activeEmergency.vehicle_type} ({activeEmergency.vehicle_identifier})
              </div>
              <p className="text-xs text-red-300 mt-0.5">
                Corridor: {activeEmergency.direction} approach · All conflicting directions interlocked RED ·{' '}
                {activeDir === activeEmergency.direction && phase === 'GREEN'
                  ? `Priority GREEN active (${countdown}s remaining)`
                  : `Safely clearing ${activeDir} (${phase}) before granting GREEN to ${activeEmergency.direction}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClearEmergency(activeEmergency.id)}
            className="px-4 py-2 rounded-lg bg-red-500 hover:bg-red-400 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
          >
            Clear & Restore Normal Operation
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200 flex items-center gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Interactive 4-Way Intersection Canvas */}
        <div className="xl:col-span-7 p-6 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="font-display text-base font-semibold text-white">
                4-Way Intersection Simulation
              </span>
              <span className="text-xs text-emerald-400 font-medium flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Interlock Verified ({activeGreenCount} active green)
              </span>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#090E1A] border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMode('automatic');
                  setPendingTargetDir(null);
                }}
                className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                  mode === 'automatic'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Automatic Adaptive
              </button>
              <button
                type="button"
                onClick={() => setMode('manual')}
                className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                  mode === 'manual'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Manual Demo
              </button>
            </div>
          </div>

          {/* 3x3 Spatial Intersection Layout */}
          <div className="grid grid-cols-3 gap-3 items-center bg-[#070B14] p-4 rounded-xl border border-slate-800/80">
            <div className="text-[11px] text-slate-500 font-mono p-2">
              MODE: {activeEmergency ? 'EMERGENCY' : mode.toUpperCase()}
              <br />
              PHASE: {phase}
            </div>
            <SignalHead
              direction="NORTH"
              light={getLightFor('NORTH')}
              secondsLeft={activeDir === 'NORTH' ? countdown : null}
              vehicleCount={counts.NORTH}
              density={getDensity(counts.NORTH, settings)}
              isEmergencyTarget={activeEmergency?.direction === 'NORTH'}
            />
            <div className="text-[11px] text-slate-500 font-mono text-right p-2">
              ACTIVE: {activeDir}
              <br />
              YELLOW: {settings.yellow_sec}s
            </div>

            <SignalHead
              direction="WEST"
              light={getLightFor('WEST')}
              secondsLeft={activeDir === 'WEST' ? countdown : null}
              vehicleCount={counts.WEST}
              density={getDensity(counts.WEST, settings)}
              isEmergencyTarget={activeEmergency?.direction === 'WEST'}
            />

            {/* Center Road Box SVG */}
            <div className="relative h-36 rounded-lg bg-[#111827] border border-slate-700/70 flex flex-col items-center justify-center overflow-hidden">
              <div className="absolute inset-y-0 w-10 border-x border-dashed border-slate-600/50" />
              <div className="absolute inset-x-0 h-10 border-y border-dashed border-slate-600/50" />
              <div className="relative z-10 px-3 py-2 rounded-lg bg-[#070B14]/90 border border-slate-700 text-center">
                <div className="font-mono text-xs text-cyan-300 font-bold">
                  {phase === 'ALL_RED' ? 'ALL RED' : activeDir}
                </div>
                <div className="font-mono text-2xl font-bold text-white tabular-nums">
                  {String(countdown).padStart(2, '0')}s
                </div>
              </div>
            </div>

            <SignalHead
              direction="EAST"
              light={getLightFor('EAST')}
              secondsLeft={activeDir === 'EAST' ? countdown : null}
              vehicleCount={counts.EAST}
              density={getDensity(counts.EAST, settings)}
              isEmergencyTarget={activeEmergency?.direction === 'EAST'}
            />

            <div className="col-span-1" />
            <SignalHead
              direction="SOUTH"
              light={getLightFor('SOUTH')}
              secondsLeft={activeDir === 'SOUTH' ? countdown : null}
              vehicleCount={counts.SOUTH}
              density={getDensity(counts.SOUTH, settings)}
              isEmergencyTarget={activeEmergency?.direction === 'SOUTH'}
            />
            <div className="col-span-1" />
          </div>

          {/* Manual Controls & Simulated Approach Volume Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-400" />
                Approach Vehicle Counts (Adaptive Input)
              </div>
              <div className="space-y-2.5">
                {DIRECTIONS.map((dir) => (
                  <div key={dir} className="flex items-center justify-between gap-3">
                    <span className="font-mono text-xs text-slate-300 w-14">{dir}</span>
                    <input
                      type="range"
                      min={0}
                      max={45}
                      value={counts[dir]}
                      onChange={(e) =>
                        setCounts((prev) => ({ ...prev, [dir]: Number(e.target.value) }))
                      }
                      className="flex-1 accent-cyan-400"
                    />
                    <span className="font-mono text-xs text-white tabular-nums w-16 text-right">
                      {counts[dir]} ({getGreenDuration(counts[dir], settings)}s)
                    </span>
                  </div>
                ))}
              </div>
              {recentDetections.length > 0 && (
                <div className="pt-2 border-t border-slate-800 flex items-center gap-2">
                  <select
                    aria-label="Import recorded AI detection count"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val > 0) importDetectionToApproach(val, activeDir);
                      e.target.value = '';
                    }}
                    defaultValue=""
                    className="w-full px-2.5 py-1.5 rounded bg-[#0E1525] border border-slate-700 text-xs text-slate-200"
                  >
                    <option value="">Load AI Detection Count into {activeDir}...</option>
                    {recentDetections.map((d) => (
                      <option key={d.id} value={d.id}>
                        Job #{d.id}: {d.video_filename} ({d.total_vehicles} veh)
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl bg-[#090E1A] border border-slate-800 space-y-3">
              <div className="text-xs font-semibold text-slate-200">
                Manual Demonstration Controls (Safe Transition)
              </div>
              <p className="text-xs text-slate-400">
                Selecting a direction triggers a safe {settings.yellow_sec}s yellow + {settings.all_red_sec}s all-red clearance before granting green.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {DIRECTIONS.map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    disabled={Boolean(activeEmergency)}
                    onClick={() => handleManualSwitch(dir)}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                      activeDir === dir && phase === 'GREEN'
                        ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                        : pendingTargetDir === dir
                          ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                          : 'bg-[#0E1525] border-slate-800 text-slate-200 hover:border-cyan-500/60'
                    }`}
                  >
                    Grant {dir} Green
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Emergency Vehicle Priority Dispatch Panel */}
        <div className="xl:col-span-5 space-y-6">
          <form
            onSubmit={handleTriggerEmergency}
            className="p-6 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-4"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-red-400" />
              <h2 className="font-display text-base font-semibold text-white">
                Emergency Vehicle Priority Dispatch
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Register an approaching emergency vehicle to clear conflicting lanes safely and grant immediate corridor priority.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="em-type" className="block text-xs font-medium text-slate-300">
                  Emergency Vehicle Type
                </label>
                <select
                  id="em-type"
                  value={emergencyType}
                  onChange={(e) =>
                    setEmergencyType(
                      e.target.value as 'Ambulance' | 'Fire Brigade' | 'Emergency Response'
                    )
                  }
                  className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
                >
                  <option value="Ambulance">Ambulance</option>
                  <option value="Fire Brigade">Fire Brigade</option>
                  <option value="Emergency Response">Emergency Response</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="em-id" className="block text-xs font-medium text-slate-300">
                  Vehicle Unit ID
                </label>
                <input
                  id="em-id"
                  type="text"
                  value={emergencyId}
                  onChange={(e) => setEmergencyId(e.target.value)}
                  placeholder="AMB-104"
                  className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="em-dir" className="block text-xs font-medium text-slate-300">
                  Approaching Direction
                </label>
                <select
                  id="em-dir"
                  value={emergencyDir}
                  onChange={(e) => setEmergencyDir(e.target.value as Direction)}
                  className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
                >
                  {DIRECTIONS.map((d) => (
                    <option key={d} value={d}>
                      {d} Approach
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="em-dur" className="block text-xs font-medium text-slate-300">
                  Priority Duration (sec)
                </label>
                <input
                  id="em-dur"
                  type="number"
                  min={10}
                  max={120}
                  value={emergencyDuration}
                  onChange={(e) => setEmergencyDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="em-notes" className="block text-xs font-medium text-slate-300">
                Dispatch Notes (Optional)
              </label>
              <input
                id="em-notes"
                type="text"
                value={emergencyNotes}
                onChange={(e) => setEmergencyNotes(e.target.value)}
                placeholder="Cardiac response to General Hospital"
                className="w-full px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
              />
            </div>

            <button
              type="submit"
              disabled={Boolean(activeEmergency)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-500 hover:bg-red-400 disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              <Siren className="h-4 w-4" />
              Trigger Emergency Priority Corridor
            </button>
          </form>

          {/* Recent Signal & Emergency Activity Log */}
          <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Signal & Emergency Audit Log
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                {signalHistory.length} events
              </span>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-800/60">
              {signalHistory.length === 0 ? (
                <div className="p-5 text-xs text-slate-400 text-center">
                  Signal phase transitions will appear here as the simulation runs.
                </div>
              ) : (
                signalHistory.slice(0, 12).map((ev) => (
                  <div key={ev.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200">
                        {ev.active_direction} · {ev.phase} ({ev.duration_sec}s)
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">{ev.notes}</div>
                    </div>
                    <span className="text-[11px] font-mono uppercase text-slate-400 shrink-0">
                      {ev.mode}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recorded Emergency History Table */}
      <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800/80">
          <h2 className="font-display text-base font-semibold text-white">
            Emergency Priority Event History
          </h2>
        </div>
        {emergencies.length === 0 ? (
          <div className="p-6 text-sm text-slate-400 text-center">
            No emergency corridor activations recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 px-6 font-medium">Vehicle</th>
                  <th className="py-3 px-4 font-medium">Direction</th>
                  <th className="py-3 px-4 font-medium text-right">Duration</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-6 font-medium">Triggered At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {emergencies.map((em) => (
                  <tr key={em.id}>
                    <td className="py-3 px-6 text-slate-100 font-medium">
                      {em.vehicle_type} · {em.vehicle_identifier}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-300">{em.direction}</td>
                    <td className="py-3 px-4 font-mono text-right text-slate-300 tabular-nums">
                      {em.priority_duration_sec}s
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={em.status === 'ACTIVE' ? 'text-red-400' : 'text-emerald-400'}
                      >
                        {em.status}
                      </span>
                    </td>
                    <td className="py-3 px-6 text-xs text-slate-400">
                      {new Date(em.triggered_at + 'Z').toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
