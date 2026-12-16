import { useEffect, useState } from 'react';
import {
  BarChart3,
  LayoutDashboard,
  LogOut,
  Map,
  Menu,
  Sliders,
  TrafficCone,
  Video,
  X,
} from 'lucide-react';
import { apiRequest } from './api';
import { AnalyticsReportsView } from './components/AnalyticsReportsView';
import { DashboardView } from './components/DashboardView';
import { LoginView } from './components/LoginView';
import { SettingsView } from './components/SettingsView';
import { SignalControlView } from './components/SignalControlView';
import { TrafficMapView } from './components/TrafficMapView';
import { VehicleDetectionView } from './components/VehicleDetectionView';
import type { AuthStatus, AuthUser } from './types';

type NavTab = 'dashboard' | 'detection' | 'signals' | 'map' | 'analytics' | 'settings';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'detection', label: 'AI Vehicle Detection', icon: Video },
  { id: 'signals', label: 'Signals & Emergency', icon: TrafficCone },
  { id: 'map', label: 'Traffic Map', icon: Map },
  { id: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { id: 'settings', label: 'Calibration & Setup', icon: Sliders, adminOnly: true },
];

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    async function checkStatus() {
      try {
        const status = await apiRequest<AuthStatus>('/api/auth/status');
        setAuthStatus(status);
      } catch {
        setAuthStatus({
          initialized: true,
          envAdminConfigured: false,
          authenticated: false,
          user: null,
        });
      }
    }
    void checkStatus();
  }, []);

  function handleAuthenticated(newToken: string, authUser: AuthUser) {
    setToken(newToken);
    setUser(authUser);
    setAuthStatus({
      initialized: true,
      envAdminConfigured: authStatus?.envAdminConfigured ?? false,
      authenticated: true,
      user: authUser,
    });
    setActiveTab('dashboard');
  }

  async function handleLogout() {
    if (token) {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST', token });
      } catch {
        // ignore network errors on logout
      }
    }
    setToken(null);
    setUser(null);
    setActiveTab('dashboard');
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#070B14] flex items-center justify-center text-sm text-slate-400">
        Initializing traffic control environment...
      </div>
    );
  }

  if (!token || !user) {
    return <LoginView authStatus={authStatus} onAuthenticated={handleAuthenticated} />;
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || user.role === 'admin'
  );
  const currentNavLabel =
    visibleNavItems.find((i) => i.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-[#0A101F] border-r border-slate-800/80">
        <div className="h-16 px-6 flex items-center gap-3 border-b border-slate-800/80">
          <div className="h-8 w-8 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 shrink-0">
            <TrafficCone className="h-4 w-4" />
          </div>
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            MetroPulse AI
          </span>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 px-3 py-5 space-y-1">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/40 border border-transparent'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 flex items-center gap-3">
          <img
            src="/src/assets/images/avatar_traffic_admin_1797429696122.jpg"
            alt={user.fullName}
            referrerPolicy="no-referrer"
            className="h-9 w-9 rounded-lg object-cover border border-slate-700 shrink-0 bg-slate-800"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-400 capitalize">
              {user.role} · {user.username}
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-[#0A101F] border-r border-slate-800 flex flex-col z-10">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
              <span className="font-display text-base font-bold text-white">MetroPulse AI</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                      active
                        ? 'bg-cyan-500/15 text-cyan-300'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/40'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-8 border-b border-slate-800/80 bg-[#070B14]/90 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg bg-[#0E1525] border border-slate-800 text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="text-sm text-slate-400 truncate">
              <span>Traffic Control</span>
              <span className="mx-2 text-slate-600">/</span>
              <span className="text-white font-medium">{currentNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0E1525] hover:bg-slate-800 border border-slate-800 text-xs font-semibold text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView
              token={token}
              onNavigate={(tab) => setActiveTab(tab as NavTab)}
            />
          )}
          {activeTab === 'detection' && (
            <VehicleDetectionView token={token} user={user} />
          )}
          {activeTab === 'signals' && <SignalControlView token={token} />}
          {activeTab === 'map' && <TrafficMapView token={token} user={user} />}
          {activeTab === 'analytics' && <AnalyticsReportsView token={token} />}
          {activeTab === 'settings' && user.role === 'admin' && (
            <SettingsView token={token} user={user} />
          )}
        </main>
      </div>
    </div>
  );
}
