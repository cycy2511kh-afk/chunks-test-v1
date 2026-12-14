import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Radio } from 'lucide-react';
import { RedSecondaryScreenPayload } from '../types/scoring';
import { redScreenSyncBridge } from '../lib/red-sync';

interface RedSecondaryScreenViewProps {
  runId: string;
  shareToken: string;
}

export const RedSecondaryScreenView: React.FC<RedSecondaryScreenViewProps> = ({
  runId,
  shareToken,
}) => {
  const [payload, setPayload] = useState<RedSecondaryScreenPayload | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isTokenValid = Boolean(runId.trim()) && shareToken.trim().length >= 16;

  useEffect(() => {
    setPayload(null);
    if (!isTokenValid) {
      setErrorMessage(
        'Invalid or missing Red hint screen share link. Please request a new link from your teacher.'
      );
      return;
    }

    setErrorMessage(null);
    const unsubscribe = redScreenSyncBridge.subscribe(
      runId,
      shareToken,
      (nextPayload) => {
        setErrorMessage(null);
        setPayload(nextPayload);
      },
      (err) => {
        setErrorMessage(err.message);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [isTokenValid, runId, shareToken]);

  const status: 'waiting' | 'active' | 'completed' = payload
    ? payload.status
    : 'waiting';

  return (
    <div
      data-testid="red-secondary-screen"
      data-sync-status={status}
      className="min-h-[100dvh] w-full bg-slate-950 text-slate-100 flex flex-col"
    >
      {/* Read-only Student Header */}
      <header className="border-b border-white/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2 bg-slate-950/90">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-xl bg-rose-600 font-display text-xs font-bold text-white flex items-center justify-center shrink-0">
            R
          </div>
          <div>
            <h1 className="font-display text-sm sm:text-base font-bold text-white">
              Red Test · Student Hint Screen
            </h1>
            <p className="font-mono text-[11px] text-slate-400">
              {payload
                ? `Mode ${payload.mode} · Level ${payload.level} · Item ${payload.currentItemIndex + 1}`
                : 'Read-only companion view'}
            </p>
          </div>
        </div>

        <div
          data-testid="red-sync-status-pill"
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-semibold uppercase tracking-wide ${
            status === 'completed'
              ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
              : status === 'active'
                ? 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                : 'border-white/15 bg-white/5 text-slate-300'
          }`}
        >
          {status === 'completed' ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
          ) : status === 'active' ? (
            <Radio className="w-3.5 h-3.5 text-rose-300 animate-pulse" />
          ) : (
            <Clock className="w-3.5 h-3.5 text-slate-400" />
          )}
          <span>{status}</span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        {!isTokenValid ? (
          <div
            role="alert"
            className="w-full max-w-md rounded-2xl border border-rose-400/40 bg-rose-950/30 p-6 text-center space-y-2"
          >
            <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
            <h2 className="font-display text-base font-bold text-white">
              Invalid Share Link
            </h2>
            <p className="text-xs text-rose-200/90 leading-relaxed">
              {errorMessage}
            </p>
          </div>
        ) : errorMessage && !payload ? (
          <div
            role="alert"
            className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-amber-950/30 p-6 text-center space-y-2"
          >
            <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
            <h2 className="font-display text-base font-bold text-white">
              Waiting for Teacher Sync
            </h2>
            <p className="text-xs text-amber-200/90 leading-relaxed">
              {errorMessage}
            </p>
          </div>
        ) : !payload ? (
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900/70 p-8 text-center space-y-2">
            <Clock className="w-7 h-7 text-slate-400 mx-auto animate-pulse" />
            <h2 className="font-display text-base font-semibold text-white">
              Waiting for hints...
            </h2>
            <p className="text-xs text-slate-400">
              Hints will appear here automatically as soon as your teacher starts the Red Test item.
            </p>
          </div>
        ) : (
          <div className="w-full max-w-2xl space-y-4">
            <div className="flex items-center justify-between text-xs font-mono text-slate-400 px-1">
              <span>
                Mode {payload.mode} · Level {payload.level}
              </span>
              <span>
                {payload.activeHints.length}{' '}
                {payload.activeHints.length === 1 ? 'Hint' : 'Hints'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {payload.activeHints.slice(0, 4).map((hint) => (
                <div
                  key={hint.slot}
                  data-testid={`secondary-hint-${hint.slot}`}
                  className="rounded-2xl border border-white/15 bg-slate-900/85 p-4 space-y-2 shadow-xl"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-rose-300">
                      Hint {hint.slot} · {hint.category}
                    </span>
                    {hint.detail && (
                      <span
                        data-testid={`secondary-hint-detail-${hint.slot}`}
                        className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-200"
                      >
                        {hint.detail}
                      </span>
                    )}
                  </div>
                  <div className="font-display text-lg sm:text-xl font-bold text-white leading-snug">
                    {hint.text}
                  </div>
                </div>
              ))}
            </div>

            {status === 'completed' && (
              <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-center text-xs font-medium text-emerald-200">
                This Red Test run has been completed.
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
