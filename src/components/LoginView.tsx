import { useState, type FormEvent } from 'react';
import { ShieldCheck, Lock, UserPlus, LogIn, AlertCircle, TrafficCone } from 'lucide-react';
import { apiRequest } from '../api';
import type { AuthStatus, AuthUser } from '../types';

interface LoginViewProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

type AuthTab = 'login' | 'register' | 'bootstrap';

export function LoginView({ authStatus, onAuthenticated }: LoginViewProps) {
  const defaultTab: AuthTab = authStatus.initialized ? 'login' : 'bootstrap';
  const [activeTab, setActiveTab] = useState<AuthTab>(defaultTab);

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Please enter both your username/email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { identifier: identifier.trim(), password },
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegisterOrBootstrap(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (username.trim().length < 3) {
      setError('Username must be at least 3 characters.');
      return;
    }
    if (!email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        activeTab === 'bootstrap' ? '/api/auth/bootstrap-admin' : '/api/auth/register';
      const res = await apiRequest<{ token: string; user: AuthUser }>(endpoint, {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          username: username.trim(),
          email: email.trim(),
          password: regPassword,
        },
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account creation failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 grid lg:grid-cols-12">
      {/* Left Architectural Traffic Showcase */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between overflow-hidden border-r border-slate-800/80 bg-[#0A101F]">
        <img
          src="/src/assets/images/login_traffic_control_1797429699506.jpg"
          alt="Urban highway interchange night traffic flow"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-70"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#070B14] via-[#070B14]/65 to-[#070B14]/40" />

        <div className="relative z-10 p-10 flex items-center gap-3">
          <div className="h-10 w-10 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
            <TrafficCone className="h-5 w-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-white">
            MetroPulse AI
          </span>
        </div>

        <div className="relative z-10 p-10 max-w-2xl space-y-6">
          <p className="text-sm font-medium text-cyan-300 tracking-wide">
            Smart City Traffic Operations & Computer Vision
          </p>
          <h1 className="font-display text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            Intelligent traffic monitoring, AI vehicle detection, and adaptive signal control.
          </h1>
          <p className="text-base text-slate-300 leading-relaxed max-w-xl">
            Process intersection video feeds with YOLO and vision models, calculate configurable corridor density, simulate conflict-free four-way signal phasing, and coordinate emergency corridor priority.
          </p>

          <div className="grid grid-cols-3 gap-6 pt-4 border-t border-slate-800/80">
            <div>
              <div className="font-mono text-xl font-semibold text-white tabular-nums">4-Way</div>
              <div className="text-xs text-slate-400 mt-1">Interlocked Signal Simulation</div>
            </div>
            <div>
              <div className="font-mono text-xl font-semibold text-cyan-300 tabular-nums">4 Classes</div>
              <div className="text-xs text-slate-400 mt-1">Car · Moto · Bus · Truck</div>
            </div>
            <div>
              <div className="font-mono text-xl font-semibold text-emerald-400 tabular-nums">SQLite</div>
              <div className="text-xs text-slate-400 mt-1">Persistent Audit & Reports</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="lg:col-span-5 flex items-center justify-center p-6 sm:p-10 bg-[#070B14]">
        <div className="w-full max-w-md space-y-8">
          <div className="lg:hidden flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300">
              <TrafficCone className="h-5 w-5" />
            </div>
            <span className="font-display text-lg font-bold text-white">MetroPulse AI</span>
          </div>

          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold tracking-tight text-white">
              {activeTab === 'bootstrap'
                ? 'Initial Administrator Setup'
                : activeTab === 'register'
                  ? 'Register Traffic Operator'
                  : 'Traffic Control Sign In'}
            </h2>
            <p className="text-sm text-slate-400">
              {activeTab === 'bootstrap'
                ? 'No administrator account exists yet. Create the primary admin credentials to lock and initialize your control console.'
                : activeTab === 'register'
                  ? 'Create an operator account to upload traffic footage, run simulations, and export analytics.'
                  : 'Sign in with your administrator or operator credentials.'}
            </p>
          </div>

          {/* Mode Tabs */}
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0E1525] border border-slate-800">
            {!authStatus.initialized && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('bootstrap');
                  setError(null);
                }}
                className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'bootstrap'
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin Setup
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setActiveTab('login');
                setError(null);
              }}
              className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'login'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('register');
                setError(null);
              }}
              className={`flex-1 flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'register'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              Register
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-200"
            >
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {activeTab === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-identifier" className="block text-xs font-medium text-slate-300">
                  Username or Email
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="admin or operator@city.gov"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-300">
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                {submitting ? 'Signing In...' : 'Sign In to Control Center'}
              </button>

              {!authStatus.initialized && (
                <p className="text-xs text-slate-400 text-center">
                  First time running the system? Switch to{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('bootstrap')}
                    className="text-cyan-400 hover:underline font-medium"
                  >
                    Admin Setup
                  </button>{' '}
                  to create the initial administrator account.
                </p>
              )}
            </form>
          ) : (
            <form onSubmit={handleRegisterOrBootstrap} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-300">
                  Full Name
                </label>
                <input
                  id="reg-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="reg-username" className="block text-xs font-medium text-slate-300">
                    Username
                  </label>
                  <input
                    id="reg-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={activeTab === 'bootstrap' ? 'admin' : 'operator01'}
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-300">
                    Email
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@traffic.org"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="reg-password" className="block text-xs font-medium text-slate-300">
                    Password (min 8 chars)
                  </label>
                  <input
                    id="reg-password"
                    type="password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="reg-confirm" className="block text-xs font-medium text-slate-300">
                    Confirm Password
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full px-3.5 py-2.5 rounded-lg bg-[#0E1525] border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-slate-950 font-semibold text-sm transition-colors cursor-pointer"
              >
                {activeTab === 'bootstrap' ? (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    {submitting ? 'Creating Admin...' : 'Initialize Administrator Account'}
                  </>
                ) : (
                  <>
                    <UserPlus className="h-4 w-4" />
                    {submitting ? 'Creating Account...' : 'Create Operator Account'}
                  </>
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
