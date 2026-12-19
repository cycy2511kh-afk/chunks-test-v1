import React from 'react';
import { Check, Lock } from 'lucide-react';
import {
  RedHintPlacement,
  RedHintRevealMode,
  TestSetId,
} from '../types/scoring';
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
  revealedCount?: number;
  revealMode?: RedHintRevealMode;
  onSelectStep?: (stepNumber: number) => void;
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
        return 'Nâng cao';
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
    case 'logic word':
      return 'Logic';
    case 'từ nâng cao':
    case 'fancy word':
      return 'Fancy';
    default:
      return category;
  }
}

function isWordTypesCategory(category: string): boolean {
  const normalized = category.trim().toLowerCase();
  return normalized === 'word types' || normalized === 'từ loại';
}

function getCompactPlacementParts(
  placement: RedHintPlacement,
  lang: 'en' | 'vi'
): { short: string; srSuffix: string } {
  if (lang === 'vi') {
    if (placement === 'start') return { short: 'Đầu', srSuffix: ' câu' };
    if (placement === 'middle') return { short: 'Giữa', srSuffix: ' câu' };
    return { short: 'Cuối', srSuffix: ' câu' };
  }
  if (placement === 'start') return { short: 'Start', srSuffix: ' of sentence' };
  if (placement === 'middle') return { short: 'Middle', srSuffix: ' of sentence' };
  return { short: 'End', srSuffix: ' of sentence' };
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

function getDesktopCardPlacementClass(idx: number, total: number): string {
  if (total <= 1) {
    return 'order-2 md:order-none md:row-start-1 md:col-span-2 md:max-w-sm md:mx-auto md:w-full';
  }
  if (total === 2) {
    return idx === 0
      ? 'order-2 md:order-none md:row-start-1 md:col-start-1'
      : 'order-3 md:order-none md:row-start-3 md:col-start-2';
  }
  if (total === 3) {
    if (idx === 0) return 'order-2 md:order-none md:row-start-1 md:col-start-1';
    if (idx === 1) {
      return 'order-3 md:order-none md:row-start-3 md:col-span-2 md:max-w-[54%] md:mx-auto md:w-full';
    }
    return 'order-4 md:order-none md:row-start-1 md:col-start-2';
  }
  // total === 4: 1 & 3 above the timeline, 2 & 4 staggered below the timeline
  if (idx === 0) return 'order-2 md:order-none md:row-start-1 md:col-start-1';
  if (idx === 1) return 'order-3 md:order-none md:row-start-3 md:col-start-1 md:ml-3';
  if (idx === 2) return 'order-4 md:order-none md:row-start-1 md:col-start-2';
  return 'order-5 md:order-none md:row-start-3 md:col-start-2 md:ml-3';
}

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
  revealedCount,
  revealMode = 'all',
  onSelectStep,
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
    const displayDetail = hint.detail
      ? isTeacher
        ? hint.detail
        : localizePosDetail(hint.detail, lang)
      : null;
    const hideRedundantCategory =
      Boolean(displayDetail) && isWordTypesCategory(hint.category);
    return {
      hint,
      stepNumber: idx + 1,
      placement,
      localizedCategory: localizeHintCategory(hint.category, lang),
      hideRedundantCategory,
      displayDetail,
      placementParts: getCompactPlacementParts(placement, lang),
      placementLabel: formatPlacementLabel(placement, lang),
    };
  });

  const totalSteps = Math.max(1, enrichedHints.length);
  const effectiveRevealedCount =
    revealMode === 'all'
      ? totalSteps
      : Math.max(1, Math.min(totalSteps, Math.round(revealedCount ?? totalSteps)));

  const progressPercent =
    totalSteps <= 1
      ? 100
      : Math.round(((effectiveRevealedCount - 1) / (totalSteps - 1)) * 100);

  const zones: Array<{
    key: RedHintPlacement;
    label: string;
    hasItems: boolean;
  }> = [
    {
      key: 'start',
      label: lang === 'vi' ? 'Đầu câu' : 'Start',
      hasItems: enrichedHints.some((h) => h.placement === 'start'),
    },
    {
      key: 'middle',
      label: lang === 'vi' ? 'Giữa câu' : 'Middle',
      hasItems: enrichedHints.some((h) => h.placement === 'middle'),
    },
    {
      key: 'end',
      label: lang === 'vi' ? 'Cuối câu' : 'End',
      hasItems: enrichedHints.some((h) => h.placement === 'end'),
    },
  ];

  const hintTestIdPrefix = isTeacher ? 'red-hint' : 'secondary-hint';
  const nodeTestIdPrefix = isTeacher
    ? 'red-timeline-node'
    : 'secondary-timeline-node';

  const revealedTagText = lang === 'vi' ? 'Đã mở' : 'Revealed';
  const activeTagText = lang === 'vi' ? 'ĐANG MỞ' : 'ACTIVE';
  const lockedTagText = lang === 'vi' ? 'Chưa mở' : 'Locked';

  return (
    <div
      data-testid="red-sentence-line"
      data-variant={variant}
      data-reveal-mode={revealMode}
      data-revealed-count={effectiveRevealedCount}
      className={
        isTeacherSplit
          ? 'rounded-2xl border border-white/10 bg-slate-950/70 px-2.5 py-2 md:px-3.5 md:py-2.5 space-y-1.5 md:space-y-2 min-w-0'
          : isTeacher
            ? 'rounded-xl border border-white/10 bg-slate-950/70 px-2 py-1.5 sm:px-2.5 sm:py-2 space-y-1.5 min-w-0'
            : 'rounded-2xl border border-white/10 bg-slate-900/70 p-3 sm:p-4 space-y-3 shadow-2xl'
      }
    >
      {headerSlot && <div className="min-w-0">{headerSlot}</div>}

      {/* 1. Top Subtle Dashed Zone Ruler: START · MIDDLE · END . */}
      <div
        className={
          isTeacher
            ? 'relative px-1.5 py-0.5'
            : 'relative px-2 py-0.5'
        }
      >
        <div
          aria-hidden="true"
          className="absolute left-4 right-4 top-1/2 -translate-y-1/2 border-t border-dashed border-white/15 pointer-events-none"
        />
        <div className="relative grid grid-cols-3 gap-1">
          {zones.map((zone, zIdx) => {
            const dotColor =
              zone.key === 'start'
                ? zone.hasItems
                  ? 'bg-amber-400 ring-amber-400/30'
                  : 'bg-slate-700 ring-white/10'
                : zone.key === 'middle'
                  ? zone.hasItems
                    ? 'bg-sky-400 ring-sky-400/30'
                    : 'bg-slate-700 ring-white/10'
                  : zone.hasItems
                    ? 'bg-emerald-400 ring-emerald-400/30'
                    : 'bg-slate-700 ring-white/10';
            const justifyClass =
              zIdx === 0
                ? 'justify-start'
                : zIdx === 1
                  ? 'justify-center'
                  : 'justify-end';

            return (
              <div
                key={zone.key}
                data-testid={`red-zone-${zone.key}`}
                className={`flex items-center ${justifyClass}`}
              >
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/90 px-2 py-0.5 font-mono font-semibold uppercase tracking-wider ${
                    isTeacher ? 'text-[9px]' : 'text-[10px] sm:text-[11px]'
                  } ${zone.hasItems ? 'text-slate-100' : 'text-slate-500'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`rounded-full ring-2 ${
                      isTeacher ? 'h-1.5 w-1.5' : 'h-2 w-2'
                    } ${dotColor}`}
                  />
                  <span>
                    {zone.label}
                    {zone.key === 'end' ? ' .' : ''}
                  </span>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* 2. Keyword Timeline Journey: Single Responsive Grid (Mobile stacked below track; Desktop alternating above & below track) */}
      <div
        className={
          isTeacher
            ? 'grid grid-cols-2 gap-1.5 md:gap-x-2.5 md:gap-y-1.5 items-stretch min-w-0'
            : 'grid grid-cols-1 md:grid-cols-2 gap-2 md:gap-x-3 md:gap-y-2 items-stretch min-w-0'
        }
      >
        {/* Horizontal Numbered Timeline Track (1 ── 2 ── 3 ── 4) */}
        <div
          data-testid="red-timeline-track"
          className={`col-span-full order-1 md:order-none ${
            totalSteps > 1 ? 'md:row-start-2' : 'md:row-start-2'
          } relative flex items-center justify-between ${
            isTeacher ? 'px-3 py-1' : 'px-4 sm:px-6 py-1.5'
          }`}
        >
          {/* Base rail + glowing rose progress bar */}
          {totalSteps > 1 && (
            <div
              aria-hidden="true"
              className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-white/10 overflow-hidden ${
                isTeacher ? 'left-6 right-6 h-0.5' : 'left-8 right-8 sm:left-12 sm:right-12 h-1'
              }`}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-rose-500 via-red-400 to-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.75)] transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}

          {enrichedHints.map(({ hint, stepNumber }) => {
            const isLocked = stepNumber > effectiveRevealedCount;
            const isActive = stepNumber === effectiveRevealedCount;
            const isRevealedPrev = stepNumber < effectiveRevealedCount;

            const nodeClass = isActive
              ? 'border-rose-300 bg-rose-500 text-white ring-4 ring-rose-500/30 shadow-[0_0_18px_rgba(244,63,94,0.75)] scale-105'
              : isRevealedPrev
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-100 ring-2 ring-emerald-400/20'
                : 'border-white/15 bg-slate-900 text-slate-500';

            const sizeClass = isTeacher
              ? 'h-6 w-6 text-[10px]'
              : 'h-8 w-8 sm:h-9 sm:w-9 text-xs sm:text-sm';

            if (isTeacher && onSelectStep) {
              return (
                <button
                  key={hint.slot}
                  type="button"
                  data-testid={`${nodeTestIdPrefix}-${hint.slot}`}
                  aria-label={
                    lang === 'vi'
                      ? `Mở tới bước ${stepNumber}`
                      : `Reveal through step ${stepNumber}`
                  }
                  aria-pressed={isActive}
                  onClick={() => onSelectStep(stepNumber)}
                  className={`relative z-10 rounded-full border font-mono font-bold flex items-center justify-center transition-all cursor-pointer hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 ${sizeClass} ${nodeClass}`}
                >
                  {isRevealedPrev ? (
                    <Check className="w-3 h-3" aria-hidden="true" />
                  ) : isLocked ? (
                    <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                  ) : (
                    <span>{stepNumber}</span>
                  )}
                </button>
              );
            }

            return (
              <div
                key={hint.slot}
                data-testid={`${nodeTestIdPrefix}-${hint.slot}`}
                className={`relative z-10 rounded-full border font-mono font-bold flex items-center justify-center transition-all ${sizeClass} ${nodeClass}`}
              >
                {isRevealedPrev ? (
                  <Check
                    className={isTeacher ? 'w-3 h-3' : 'w-4 h-4'}
                    aria-hidden="true"
                  />
                ) : isLocked ? (
                  <Lock
                    className={isTeacher ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'}
                    aria-hidden="true"
                  />
                ) : (
                  <span>{stepNumber}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Keyword Step Cards (rendered once each; alternating row 1 / row 3 on md+) */}
        {enrichedHints.map(
          (
            {
              hint,
              stepNumber,
              placement,
              localizedCategory,
              hideRedundantCategory,
              displayDetail,
              placementParts,
              placementLabel,
            },
            idx
          ) => {
            const isLocked = stepNumber > effectiveRevealedCount;
            const isActive = stepNumber === effectiveRevealedCount;
            const hintState: 'locked' | 'active' | 'revealed' = isLocked
              ? 'locked'
              : isActive
                ? 'active'
                : 'revealed';

            const placementPillAccent =
              placement === 'start'
                ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                : placement === 'middle'
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                  : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200';

            const cardStateClass = isActive
              ? 'border-rose-400/75 bg-gradient-to-br from-rose-950/50 via-slate-950/95 to-slate-950/95 ring-1 ring-rose-400/40 shadow-[0_0_20px_-8px_rgba(244,63,94,0.6)]'
              : isLocked
                ? 'border-dashed border-white/15 bg-slate-950/50 opacity-80'
                : 'border-white/15 bg-slate-950/90 shadow-sm';

            const cardPaddingClass = isTeacherSplit
              ? 'rounded-xl border px-2 py-1.5 md:px-2.5 md:py-1.5 space-y-0.5 min-w-0'
              : isTeacher
                ? 'rounded-xl border px-2 py-1 space-y-0.5 min-w-0'
                : 'rounded-xl border p-2.5 sm:p-3 space-y-1.5 min-w-0';

            const cardGridPos = getDesktopCardPlacementClass(idx, totalSteps);

            return (
              <div
                key={hint.slot}
                data-testid={`${hintTestIdPrefix}-${hint.slot}`}
                data-placement={placement}
                data-hint-state={hintState}
                onClick={
                  isTeacher && onSelectStep
                    ? () => onSelectStep(stepNumber)
                    : undefined
                }
                className={`${cardGridPos} ${cardPaddingClass} ${cardStateClass} transition-all ${
                  isTeacher && onSelectStep ? 'cursor-pointer hover:border-rose-300/60' : ''
                }`}
              >
                {/* Top Row: Step # + Compact Placement · Concise Category/POS + State Tag */}
                <div className="flex flex-wrap items-center justify-between gap-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1 min-w-0">
                    <span
                      className={`inline-flex items-center justify-center rounded-full font-mono font-bold shrink-0 ${
                        isTeacher ? 'h-4 w-4 text-[9px]' : 'h-4.5 w-4.5 text-[10px]'
                      } ${
                        isActive
                          ? 'bg-rose-500 text-white'
                          : isLocked
                            ? 'bg-white/10 text-slate-500'
                            : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                      }`}
                    >
                      {stepNumber}
                    </span>
                    <span
                      data-testid={`${hintTestIdPrefix}-placement-${hint.slot}`}
                      data-placement={placement}
                      title={placementLabel}
                      className={`rounded-full border px-1.5 py-[1px] font-mono font-semibold leading-tight ${
                        isTeacher ? 'text-[8px] sm:text-[9px]' : 'text-[10px]'
                      } ${placementPillAccent}`}
                    >
                      {placementParts.short}
                      <span className="sr-only">{placementParts.srSuffix}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="text-slate-600 text-[10px] leading-none"
                    >
                      ·
                    </span>
                    {!hideRedundantCategory && (
                      <span
                        className={`font-mono font-semibold truncate ${
                          isTeacher
                            ? 'text-[9px] text-rose-300 leading-tight'
                            : 'text-[11px] text-rose-300'
                        }`}
                      >
                        {localizedCategory}
                      </span>
                    )}
                    {displayDetail && (
                      <span
                        data-testid={`${hintTestIdPrefix}-detail-${hint.slot}`}
                        className={`rounded-full border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-[1px] font-mono font-semibold text-indigo-200 leading-tight ${
                          isTeacher ? 'text-[8px] sm:text-[9px]' : 'text-[10px]'
                        }`}
                      >
                        {displayDetail}
                      </span>
                    )}
                  </div>

                  {/* State Pill: Revealed / ACTIVE / Locked */}
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-[1px] font-mono font-semibold uppercase tracking-wide whitespace-nowrap shrink-0 ${
                      isTeacher ? 'text-[8px]' : 'text-[9px] sm:text-[10px]'
                    } ${
                      isActive
                        ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                        : isLocked
                          ? 'border-white/10 bg-white/5 text-slate-500'
                          : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    }`}
                  >
                    {isLocked && <Lock className="w-2.5 h-2.5" aria-hidden="true" />}
                    <span>
                      {isActive
                        ? activeTagText
                        : isLocked
                          ? lockedTagText
                          : revealedTagText}
                    </span>
                  </span>
                </div>

                {/* Keyword Body */}
                {!isTeacher && isLocked ? (
                  <div className="flex items-center gap-2 py-1 text-slate-500">
                    <Lock className="w-4 h-4 shrink-0 text-slate-600" aria-hidden="true" />
                    <span className="font-mono text-xs sm:text-sm font-medium">
                      {lang === 'vi'
                        ? `Bước ${stepNumber} sắp mở`
                        : `Upcoming step ${stepNumber}`}
                    </span>
                  </div>
                ) : (
                  <>
                    <div
                      className={
                        isTeacherSplit
                          ? `font-display ${TEACHER_SPLIT_TEXT_SIZE_CLASS[fontSizeScale]} font-bold leading-snug tracking-tight break-words ${
                              isLocked ? 'text-slate-400/80' : 'text-white'
                            }`
                          : isTeacher
                            ? `font-display ${TEACHER_TEXT_SIZE_CLASS[fontSizeScale]} font-bold leading-snug tracking-tight break-words ${
                                isLocked ? 'text-slate-400/80' : 'text-white'
                              }`
                            : `font-display ${STUDENT_TEXT_SIZE_CLASS[fontSizeScale]} font-bold text-white leading-snug tracking-tight`
                      }
                    >
                      {hint.text}
                    </div>
                    {isTeacher && hint.translation && (
                      <div
                        className={`${
                          isTeacherSplit
                            ? TEACHER_SPLIT_TRANSLATION_SIZE_CLASS[fontSizeScale]
                            : TEACHER_TRANSLATION_SIZE_CLASS[fontSizeScale]
                        } ${
                          isLocked ? 'text-slate-500' : 'text-slate-400'
                        } leading-tight break-words`}
                      >
                        {hint.translation}
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          }
        )}
      </div>
    </div>
  );
};
