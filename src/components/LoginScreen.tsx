import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, User } from 'lucide-react';
import {
  normalizeUsername,
  SyncBackendMode,
  USERNAME_REGEX,
} from '../lib/data-store';

interface LoginScreenProps {
  syncMode: SyncBackendMode;
  onSignIn: (
    username: string,
    password: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  syncMode,
  onSignIn,
}) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setError(null);

    const normalized = normalizeUsername(username);
    if (!USERNAME_REGEX.test(normalized)) {
      setError(
        "Enter a valid username (3–32 characters, starting with a letter or number, using only letters, numbers, '.', '_', or '-')."
      );
      return;
    }

    if (password.length === 0) {
      setError('Password is required.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await onSignIn(normalized, password);
      if (!result.ok) {
        setError(result.error);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-3">
          <img
            src="/logo.png"
            alt="Chunks Offline"
            className="h-14 w-auto max-w-[14rem] rounded-xl object-contain shadow-sm ring-1 ring-black/10"
          />
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Chunks Offline
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Sign in to access Focus &amp; Awareness observation workspaces
            </p>
          </div>
        </div>

        {/* Main Card */}
        <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-5 py-3 border-b border-slate-100 flex items-center justify-between">
            <span className="font-display text-sm font-semibold text-slate-900">
              Staff Sign In
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-600">
              {syncMode === 'supabase' ? 'Supabase' : 'Local only'}
            </span>
          </div>

          <form onSubmit={handleSubmit} noValidate className="p-5 space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="login-username"
                className="block text-xs font-medium text-slate-700"
              >
                Username
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter username"
                  disabled={isSubmitting}
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700 transition-colors disabled:opacity-60"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  disabled={isSubmitting}
                  className="w-full pl-9 pr-10 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700 transition-colors disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed text-sm font-semibold text-white transition-colors shadow-xs"
            >
              {isSubmitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
