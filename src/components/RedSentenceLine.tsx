import React from 'react';
import { RedHintPlacement, TestSetId } from '../types/scoring';
import {
  formatPlacementLabel,
  getRedHintPlacements,
} from '../lib/red-placement-matrix';

export type PromptFontSizeScale = 'sm' | 'md' | 'lg';

export interface RedSentenceLineHint {
  slot: number;
  category: string;
  detail?: string;
  text: string;
  placement?: RedHintPlacement;
  translation?: string;
}

export interface RedSentenceLineProps {
  variant: 'student' | 'teacher';
  hints: readonly RedSentenceLineHint[];
  level: number;
  setId?: TestSetId;
  lang: 'en' | 'vi';
  hintCount?: number;
  fontSizeScale?: PromptFontSizeScale;
  headerSlot?: React.ReactNode;
  splitLayout?: boolean;
}

export function localizeHintCategory(category: string, lang: 'en' | 'vi'): string {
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

export function localizePosDetail(detail: string, lang: 'en' | 'vi'): string {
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

const STUDENT_TEXT_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-lg sm:text-xl',
  md: 'text-xl sm:text-2xl',
  lg: 'text-2xl sm:text-3xl',
};

const TEACHER_TEXT_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-[11px] sm:text-xs',
  md: 'text-xs sm:text-sm',
  lg: 'text-sm sm:text-base',
};

const TEACHER_TRANSLATION_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-[9px] sm:text-[10px]',
  md: 'text-[10px] sm:text-[11px]',
  lg: 'text-[11px] sm:text-xs',
};

const TEACHER_SPLIT_TEXT_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-xs md:text-sm',
  md: 'text-xs sm:text-sm md:text-base',
  lg: 'text-sm sm:text-base md:text-lg',
};

const TEACHER_SPLIT_TRANSLATION_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-[10px] md:text-xs',
  md: 'text-[10px] sm:text-xs md:text-[13px]',
  lg: 'text-xs md:text-sm',
};

export const RedSentenceLine: React.FC<RedSentenceLineProps> = ({
  variant,
  hints,
  level,
  setId,
  lang,
  hintCount,
  fontSizeScale = 'md',
  headerSlot,
  splitLayout = false,
}) => {
  const isTeacher = variant === 'teacher';
  const isTeacherSplit = isTeacher && splitLayout;
  const clampedHintCount = Math.min(
    4,
    Math.max(1, hintCount || hints.length || 1)
  ) as 1 | 2 | 3 | 4;
  const fallbackPlacements = getRedHintPlacements(
    level,
    clampedHintCount,
    setId
  );

  const enrichedHints = hints.slice(0, 4).map((hint, idx) => {
    const placement: RedHintPlacement =
      hint.placement ?? fallbackPlacements[idx] ?? 'start';
    return {
      hint,
      placement,
      localizedCategory: localizeHintCategory(hint.category, lang),
      displayDetail: hint.detail
        ? isTeacher
          ? hint.detail
          : localizePosDetail(hint.detail, lang)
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

  const hintTestIdPrefix = isTeacher ? 'red-hint' : 'secondary-hint';

  return (
    <div
      data-testid="red-sentence-line"
      data-variant={variant}
      className={
        isTeacherSplit
          ? 'rounded-2xl border border-white/10 bg-slate-950/60 px-2.5 py-2 md:px-4 md:py-3 space-y-2 md:space-y-3 min-w-0'
          : isTeacher
            ? 'rounded-xl border border-white/10 bg-slate-950/60 px-2 py-1.5 sm:px-2.5 sm:py-2 space-y-1.5 min-w-0'
            : 'rounded-3xl border border-white/10 bg-slate-900/60 p-4 sm:p-6 space-y-5 shadow-2xl'
      }
    >
      {headerSlot && <div className="min-w-0">{headerSlot}</div>}

      {/* Top Horizontal Sentence Axis: Start ── Middle ── End . */}
      <div className={isTeacher ? 'relative px-2 pt-0.5' : 'relative px-2 sm:px-6 pt-1'}>
        <div
          aria-hidden="true"
          className={
            isTeacher
              ? 'absolute left-4 right-4 top-2 h-0.5 bg-gradient-to-r from-amber-400/60 via-sky-400/50 to-emerald-400/60'
              : 'absolute left-6 right-6 top-3 h-0.5 bg-gradient-to-r from-amber-400/60 via-sky-400/50 to-emerald-400/60'
          }
        />
        <div className={isTeacher ? 'relative grid grid-cols-3 gap-1' : 'relative grid grid-cols-3 gap-2'}>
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
                className={`flex flex-col ${isTeacher ? 'gap-0.5' : 'gap-1.5'} ${alignClass}`}
              >
                <span
                  className={
                    isTeacher
                      ? `h-2.5 w-2.5 rounded-full ring-2 transition-colors ${dotColor}`
                      : `h-4 w-4 rounded-full ring-4 transition-colors ${dotColor}`
                  }
                />
                <span
                  className={`font-mono font-semibold uppercase tracking-wider ${
                    isTeacher ? 'text-[9px] leading-tight' : 'text-[11px]'
                  } ${hasItems ? 'text-slate-100' : 'text-slate-500'}`}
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
      <div
        className={
          isTeacherSplit
            ? 'relative grid grid-cols-3 gap-1.5 md:gap-2.5 items-stretch min-w-0'
            : isTeacher
              ? 'relative grid grid-cols-3 gap-1 sm:gap-1.5 items-stretch min-w-0'
              : 'relative grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 items-stretch'
        }
      >
        <div
          aria-hidden="true"
          className={
            isTeacher
              ? 'absolute left-4 right-4 top-1/2 -translate-y-1/2 border-t border-dashed border-white/15 pointer-events-none'
              : 'hidden md:block absolute left-8 right-8 top-1/2 -translate-y-1/2 border-t-2 border-dashed border-white/15 pointer-events-none'
          }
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
              className={
                isTeacherSplit
                  ? 'relative z-10 flex flex-col justify-center gap-1.5 md:gap-2 min-w-0'
                  : isTeacher
                    ? 'relative z-10 flex flex-col justify-center gap-1 min-w-0'
                    : 'relative z-10 flex flex-col justify-center gap-2.5 min-h-[120px]'
              }
            >
              {zone.items.length === 0 ? (
                <div
                  className={
                    isTeacher
                      ? 'h-full min-h-[48px] rounded-xl border border-dashed border-white/15 bg-slate-950/60 px-1.5 py-1 flex flex-col items-center justify-center gap-0.5 text-center min-w-0'
                      : 'h-full min-h-[108px] rounded-2xl border border-dashed border-white/15 bg-slate-950/60 px-4 py-3 flex flex-col items-center justify-center gap-1 text-center'
                  }
                >
                  <span
                    className={
                      isTeacher
                        ? 'font-mono text-xs tracking-[0.25em] text-slate-500'
                        : 'font-mono text-base tracking-[0.35em] text-slate-500'
                    }
                  >
                    {zone.key === 'end' ? '··· .' : '···'}
                  </span>
                  {!isTeacher && (
                    <span className="font-mono text-[10px] text-slate-500">
                      {zone.emptyHint}
                    </span>
                  )}
                </div>
              ) : (
                zone.items.map(
                  ({
                    hint,
                    placement,
                    localizedCategory,
                    displayDetail,
                    placementLabel,
                  }) => (
                    <div
                      key={hint.slot}
                      data-testid={`${hintTestIdPrefix}-${hint.slot}`}
                      data-placement={placement}
                      className={
                        isTeacherSplit
                          ? `rounded-xl border ${zoneAccent} bg-slate-950/90 px-2 py-1.5 md:px-3 md:py-2 space-y-1 md:space-y-1.5 shadow-md min-w-0`
                          : isTeacher
                            ? `rounded-xl border ${zoneAccent} bg-slate-950/90 px-2 py-1 space-y-0.5 shadow-md min-w-0`
                            : `rounded-2xl border ${zoneAccent} bg-slate-950/90 p-4 space-y-2.5 shadow-xl`
                      }
                    >
                      <div
                        className={
                          isTeacher
                            ? 'flex flex-wrap items-center justify-between gap-1 min-w-0'
                            : 'flex flex-wrap items-center justify-between gap-1.5'
                        }
                      >
                        <span
                          className={
                            isTeacher
                              ? 'font-mono text-[9px] font-semibold text-rose-300 leading-tight truncate'
                              : 'font-mono text-[11px] font-semibold text-rose-300'
                          }
                        >
                          {localizedCategory}
                        </span>
                        <div className="flex items-center gap-1 flex-wrap min-w-0">
                          {displayDetail && (
                            <span
                              data-testid={`${hintTestIdPrefix}-detail-${hint.slot}`}
                              className={
                                isTeacher
                                  ? 'rounded-full border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-[1px] font-mono text-[8px] sm:text-[9px] font-semibold text-indigo-200 leading-tight'
                                  : 'rounded-full border border-indigo-400/40 bg-indigo-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-200'
                              }
                            >
                              {displayDetail}
                            </span>
                          )}
                          <span
                            data-testid={`${hintTestIdPrefix}-placement-${hint.slot}`}
                            data-placement={placement}
                            className={
                              isTeacher
                                ? `rounded-full border px-1.5 py-[1px] font-mono text-[8px] sm:text-[9px] font-semibold leading-tight ${badgeAccent}`
                                : `rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${badgeAccent}`
                            }
                          >
                            {placementLabel}
                          </span>
                        </div>
                      </div>
                      <div
                        className={
                          isTeacherSplit
                            ? `font-display ${TEACHER_SPLIT_TEXT_SIZE_CLASS[fontSizeScale]} font-bold text-white leading-snug tracking-tight break-words`
                            : isTeacher
                              ? `font-display ${TEACHER_TEXT_SIZE_CLASS[fontSizeScale]} font-bold text-white leading-snug tracking-tight break-words`
                              : `font-display ${STUDENT_TEXT_SIZE_CLASS[fontSizeScale]} font-bold text-white leading-snug tracking-tight`
                        }
                      >
                        {hint.text}
                      </div>
                      {variant === 'teacher' && hint.translation && (
                        <div
                          className={`${
                            isTeacherSplit
                              ? TEACHER_SPLIT_TRANSLATION_SIZE_CLASS[fontSizeScale]
                              : TEACHER_TRANSLATION_SIZE_CLASS[fontSizeScale]
                          } text-slate-400 leading-tight break-words`}
                        >
                          {hint.translation}
                        </div>
                      )}
                    </div>
                  )
                )
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
