import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Radio } from 'lucide-react';
import {
  RedHintPlacement,
  RedSecondaryScreenPayload,
  TestSetId,
} from '../types/scoring';
import {
  formatPlacementLabel,
  getRedHintPlacements,
} from '../lib/red-placement-matrix';
import { redScreenSyncBridge } from '../lib/red-sync';

interface RedSecondaryScreenViewProps {
  runId: string;
  shareToken: string;
}

function localizeHintCategory(category: string, lang: 'en' | 'vi'): string {
  const normalized = category.trim().toLowerCase();
  if (lang === 'vi') {
    switch (normalized) {
      case 'chunks':
        return 'Cụm từ';
      case 'word types':
        return 'Từ loại';
      case 'logic word':
        return 'Từ nối';
      case 'fancy word':
        return 'Từ nâng cao';
      default:
        return category;
    }
  }
  switch (normalized) {
    case 'cụm từ':
      return 'Chunks';
    case 'từ loại':
      return 'Word types';
    case 'từ nối':
      return 'Logic word';
    case 'từ nâng cao':
      return 'Fancy word';
    default:
      return category;
  }
}

function localizePosDetail(detail: string, lang: 'en' | 'vi'): string {
  const normalized = detail.trim().toLowerCase();
  if (lang === 'vi') {
    switch (normalized) {
      case 'noun':
        return 'Danh từ';
      case 'verb':
        return 'Động từ';
      case 'adjective':
        return 'Tính từ';
      case 'adverb':
        return 'Trạng từ';
      default:
        return detail;
    }
  }
  switch (normalized) {
    case 'danh từ':
      return 'Noun';
    case 'động từ':
      return 'Verb';
    case 'tính từ':
      return 'Adjective';
    case 'trạng từ':
      return 'Adverb';
    default:
      return detail;
  }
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

  const lang: 'en' | 'vi' = payload
    ? payload.promptLanguage === 'en' || payload.promptLanguage === 'vi'
      ? payload.promptLanguage
      : payload.mode <= 4
        ? 'en'
        : 'vi'
    : 'en';

  const statusLabel =
    lang === 'vi'
      ? status === 'completed'
        ? 'Hoàn thành'
        : status === 'active'
          ? 'Đang làm'
          : 'Đang chờ'
      : status;

  const fallbackPlacements: RedHintPlacement[] = payload
    ? getRedHintPlacements(
        payload.level,
        Math.min(
          4,
          Math.max(1, payload.hintCount || payload.activeHints.length || 1)
        ) as 1 | 2 | 3 | 4,
        (payload as RedSecondaryScreenPayload & { setId?: TestSetId }).setId
      )
    : [];

  return (
    <div
      data-testid="red-secondary-screen"
      data-sync-status={status}
      data-prompt-language={lang}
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
              {lang === 'vi'
                ? 'Bài kiểm tra Red · Màn hình Gợi ý'
                : 'Red Test · Student Hint Screen'}
            </h1>
            <p className="font-mono text-[11px] text-slate-400">
              {payload
                ? lang === 'vi'
                  ? `Chế độ ${payload.mode} · Cấp độ ${payload.level} · Câu ${payload.currentItemIndex + 1}`
                  : `Mode ${payload.mode} · Level ${payload.level} · Item ${payload.currentItemIndex + 1}`
                : 'Read-only companion view'}
            </p>
          </div>
        </div>

        <div
          data-testid="red-sync-status-pill"
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-semibold tracking-wide ${
            lang === 'en' ? 'uppercase' : ''
          } ${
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
          <span>{statusLabel}</span>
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
          (() => {
            const enrichedHints = payload.activeHints
              .slice(0, 4)
              .map((hint, idx) => {
                const placement: RedHintPlacement =
                  hint.placement ?? fallbackPlacements[idx] ?? 'start';
                return {
                  hint,
                  placement,
                  localizedCategory: localizeHintCategory(hint.category, lang),
                  localizedDetail: hint.detail
                    ? localizePosDetail(hint.detail, lang)
                    : null,
                  placementLabel: formatPlacementLabel(placement, lang),
                };
              });

            const zones: Array<{
              key: RedHintPlacement;
              label: string;
              emptyHint: string;
              items: typeof enrichedHints;
            }> = [
              {
                key: 'start',
                label: lang === 'vi' ? 'Đầu câu' : 'Start',
                emptyHint: lang === 'vi' ? 'Mở đầu câu...' : 'Start of sentence...',
                items: enrichedHints.filter((h) => h.placement === 'start'),
              },
              {
                key: 'middle',
                label: lang === 'vi' ? 'Giữa câu' : 'Middle',
                emptyHint: lang === 'vi' ? 'Phần giữa câu...' : 'Middle of sentence...',
                items: enrichedHints.filter((h) => h.placement === 'middle'),
              },
              {
                key: 'end',
                label: lang === 'vi' ? 'Cuối câu' : 'End',
                emptyHint: lang === 'vi' ? 'Kết thúc câu.' : 'End of sentence.',
                items: enrichedHints.filter((h) => h.placement === 'end'),
              },
            ];

            return (
              <div className="w-full max-w-5xl space-y-5">
                <div className="flex items-center justify-between text-xs font-mono text-slate-400 px-1">
                  <span>
                    {lang === 'vi'
                      ? `Chế độ ${payload.mode} · Cấp độ ${payload.level}`
                      : `Mode ${payload.mode} · Level ${payload.level}`}
                  </span>
                  <span>
                    {lang === 'vi'
                      ? `${payload.activeHints.length} Gợi ý`
                      : `${payload.activeHints.length} ${
                          payload.activeHints.length === 1 ? 'Hint' : 'Hints'
                        }`}
                  </span>
                </div>

                {/* Visual Sentence Line: Start ── Middle ── End . */}
                <div
                  data-testid="red-sentence-line"
                  className="rounded-3xl border border-white/10 bg-slate-900/60 p-4 sm:p-6 space-y-5 shadow-2xl"
                >
                  {/* Top Horizontal Sentence Axis */}
                  <div className="relative px-2 sm:px-6 pt-1">
                    <div
                      aria-hidden="true"
                      className="absolute left-6 right-6 top-3 h-0.5 bg-gradient-to-r from-amber-400/60 via-sky-400/50 to-emerald-400/60"
                    />
                    <div className="relative grid grid-cols-3 gap-2">
                      {zones.map((zone, zIdx) => {
                        const hasItems = zone.items.length > 0;
                        const dotColor =
                          zone.key === 'start'
                            ? hasItems
                              ? 'bg-amber-400 ring-amber-400/30'
                              : 'bg-slate-700 ring-white/10'
                            : zone.key === 'middle'
                              ? hasItems
                                ? 'bg-sky-400 ring-sky-400/30'
                                : 'bg-slate-700 ring-white/10'
                              : hasItems
                                ? 'bg-emerald-400 ring-emerald-400/30'
                                : 'bg-slate-700 ring-white/10';
                        const alignClass =
                          zIdx === 0
                            ? 'items-start text-left'
                            : zIdx === 1
                              ? 'items-center text-center'
                              : 'items-end text-right';

                        return (
                          <div
                            key={zone.key}
                            className={`flex flex-col gap-1.5 ${alignClass}`}
                          >
                            <span
                              className={`h-4 w-4 rounded-full ring-4 transition-colors ${dotColor}`}
                            />
                            <span
                              className={`font-mono text-[11px] font-semibold uppercase tracking-wider ${
                                hasItems ? 'text-slate-100' : 'text-slate-500'
                              }`}
                            >
                              {zone.label}
                              {zone.key === 'end' ? ' .' : ''}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 3-Zone Spatial Sentence Track */}
                  <div className="relative grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 items-stretch">
                    <div
                      aria-hidden="true"
                      className="hidden md:block absolute left-8 right-8 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-white/15 pointer-events-none"
                    />

                    {zones.map((zone) => {
                      const zoneAccent =
                        zone.key === 'start'
                          ? 'border-amber-400/40 bg-amber-500/[0.06]'
                          : zone.key === 'middle'
                            ? 'border-sky-400/40 bg-sky-500/[0.06]'
                            : 'border-emerald-400/40 bg-emerald-500/[0.06]';
                      const badgeAccent =
                        zone.key === 'start'
                          ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                          : zone.key === 'middle'
                            ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                            : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200';

                      return (
                        <div
                          key={zone.key}
                          data-testid={`red-zone-${zone.key}`}
                          className="relative z-10 flex flex-col justify-center gap-2.5 min-h-[120px]"
                        >
                          {zone.items.length === 0 ? (
                            <div className="h-full min-h-[108px] rounded-2xl border border-dashed border-white/15 bg-slate-950/60 px-4 py-3 flex flex-col items-center justify-center gap-1 text-center">
                              <span className="font-mono text-base tracking-[0.35em] text-slate-500">
                                {zone.key === 'end' ? '··· .' : '···'}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {zone.emptyHint}
                              </span>
                            </div>
                          ) : (
                            zone.items.map(
                              ({
                                hint,
                                placement,
                                localizedCategory,
                                localizedDetail,
                                placementLabel,
                              }) => (
                                <div
                                  key={hint.slot}
                                  data-testid={`secondary-hint-${hint.slot}`}
                                  data-placement={placement}
                                  className={`rounded-2xl border ${zoneAccent} bg-slate-950/90 p-4 space-y-2.5 shadow-xl`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="font-mono text-[11px] font-semibold text-rose-300">
                                      {localizedCategory}
                                    </span>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {localizedDetail && (
                                        <span
                                          data-testid={`secondary-hint-detail-${hint.slot}`}
                                          className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-200"
                                        >
                                          {localizedDetail}
                                        </span>
                                      )}
                                      <span
                                        data-testid={`secondary-hint-placement-${hint.slot}`}
                                        data-placement={placement}
                                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${badgeAccent}`}
                                      >
                                        {placementLabel}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="font-display text-xl sm:text-2xl font-bold text-white leading-snug tracking-tight">
                                    {hint.text}
                                  </div>
                                </div>
                              )
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {status === 'completed' && (
                  <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-3 text-center text-xs font-medium text-emerald-200">
                    {lang === 'vi'
                      ? 'Đã hoàn thành bài kiểm tra Red.'
                      : 'This Red Test run has been completed.'}
                  </div>
                )}
              </div>
            );
          })()
        )}
      </main>
    </div>
  );
};
