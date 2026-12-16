import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, AlertCircle, Save, Sliders } from 'lucide-react';
import { apiRequest } from '../api';
import type { AuthUser, ThresholdSettings } from '../types';

interface SettingsViewProps {
  token: string;
  user: AuthUser;
}

export function SettingsView({ token, user }: SettingsViewProps) {
  const [settings, setSettings] = useState<ThresholdSettings>({
    low_max: 10,
    medium_max: 25,
    low_green_sec: 12,
    medium_green_sec: 24,
    high_green_sec: 38,
    yellow_sec: 4,
    all_red_sec: 1,
  });
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await apiRequest<{ settings: ThresholdSettings }>('/api/settings', { token });
        setSettings(res.settings);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load settings.');
      }
    }
    void load();
  }, [token]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ settings: ThresholdSettings }>('/api/settings', {
        method: 'PUT',
        token,
        body: settings,
      });
      setSettings(res.settings);
      setSavedMsg('Density thresholds and adaptive signal durations saved to database.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration.');
    } finally {
      setSaving(false);
    }
  }

  const isAdmin = user.role === 'admin';

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white">
          Traffic Density & Signal Calibration
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Configure vehicle count thresholds and adaptive green phase durations. Initial values (Low 0–10, Medium 11–25, High &gt;25) are demonstration defaults and should be calibrated to local intersection lane capacity before field evaluation.
        </p>
      </div>

      {!isAdmin && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-200">
          You are signed in as an Operator. Only Administrator accounts can modify system thresholds.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-200 flex items-center gap-2"
        >
          <AlertCircle className="h-4 w-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {savedMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      <form
        onSubmit={handleSave}
        className="p-6 rounded-xl bg-[#0E1525] border border-slate-800/80 space-y-6"
      >
        <div className="flex items-center gap-2 border-b border-slate-800/80 pb-3">
          <Sliders className="h-4 w-4 text-cyan-400" />
          <h2 className="font-display text-base font-semibold text-white">
            Configurable Density Thresholds
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-emerald-400">
              Low Density Upper Limit (0 to N)
            </label>
            <input
              type="number"
              disabled={!isAdmin}
              min={1}
              value={settings.low_max}
              onChange={(e) => setSettings({ ...settings, low_max: Number(e.target.value) })}
              className="w-full px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-amber-400">
              Medium Density Upper Limit
            </label>
            <input
              type="number"
              disabled={!isAdmin}
              min={2}
              value={settings.medium_max}
              onChange={(e) => setSettings({ ...settings, medium_max: Number(e.target.value) })}
              className="w-full px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-red-400">
              High Density Threshold
            </label>
            <div className="px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-slate-300 font-mono">
              &gt; {settings.medium_max} vehicles
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-800/80 pb-3 pt-2">
          <h2 className="font-display text-base font-semibold text-white">
            Adaptive Signal Phase Durations (Seconds)
          </h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Low Green (s)</label>
            <input
              type="number"
              disabled={!isAdmin}
              min={5}
              value={settings.low_green_sec}
              onChange={(e) =>
                setSettings({ ...settings, low_green_sec: Number(e.target.value) })
              }
              className="w-full px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono disabled:opacity-50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Medium Green (s)</label>
            <input
              type="number"
              disabled={!isAdmin}
              min={5}
              value={settings.medium_green_sec}
              onChange={(e) =>
                setSettings({ ...settings, medium_green_sec: Number(e.target.value) })
              }
              className="w-full px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono disabled:opacity-50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">High Green (s)</label>
            <input
              type="number"
              disabled={!isAdmin}
              min={5}
              value={settings.high_green_sec}
              onChange={(e) =>
                setSettings({ ...settings, high_green_sec: Number(e.target.value) })
              }
              className="w-full px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono disabled:opacity-50"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300">Yellow Transition (s)</label>
            <input
              type="number"
              disabled={!isAdmin}
              min={2}
              max={10}
              value={settings.yellow_sec}
              onChange={(e) => setSettings({ ...settings, yellow_sec: Number(e.target.value) })}
              className="w-full px-3.5 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white font-mono disabled:opacity-50"
            />
          </div>
        </div>

        {isAdmin && (
          <div className="pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-sm cursor-pointer"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving Configuration...' : 'Save Calibration Settings'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}
