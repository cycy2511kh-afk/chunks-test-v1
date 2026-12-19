import React from 'react';
import { Lock } from 'lucide-react';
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
  sm: 'text-base sm:text-lg',
  md: 'text-lg sm:text-xl',
  lg: 'text-xl sm:text-2xl',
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
  md: 'text-[10px] sm:text-xs',
  lg: 'text-xs md:text-sm',
};

const DESKTOP_GRID_COLS_CLASS: Record<number, string> = {
  1: 'md:grid-cols-1',
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-3',
  4: 'md:grid-cols-4',
};

const TRACK_GRID_COLS_CLASS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

const DESKTOP_COL_START_CLASS: Record<number, string> = {
  0: 'md:col-start-1',
  1: 'md:col-start-2',
  2: 'md:col-start-3',
  3: 'md:col-start-4',
};

const MOBILE_ORDER_CLASS: Record<number, string> = {
  0: 'order-2',
  1: 'order-3',
  2: 'order-4',
  3: 'order-5',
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

  const totalSteps = Math.max(1, Math.min(4, enrichedHints.length));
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

  const activeTagText = lang === 'vi' ? 'ĐANG MỞ' : 'ACTIVE';
  const trackInsetPercent = 50 / totalSteps;

  return (
    <div
      data-testid="red-sentence-line"
      data-variant={variant}
      data-reveal-mode={revealMode}
      data-revealed-count={effectiveRevealedCount}
      className={
        isTeacherSplit
          ? 'rounded-2xl border border-white/10 bg-slate-950/70 px-2.5 py-2 md:px-3.5 md:py-2.5 space-y-2 min-w-0'
          : isTeacher
            ? 'rounded-xl border border-white/10 bg-slate-950/70 px-2 py-1.5 sm:px-2.5 sm:py-2 space-y-1.5 min-w-0'
            : 'rounded-2xl border border-white/10 bg-slate-900/70 p-3 sm:p-4 space-y-3 shadow-2xl'
      }
    >
      {headerSlot && <div className="min-w-0">{headerSlot}</div>}

      {/* 1. Top Subtle Dashed Zone Ruler: START · MIDDLE · END . */}
      <div className={isTeacher ? 'relative px-1.5 py-0.5' : 'relative px-2 py-0.5'}>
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
                    isTeacher ? 'text-[9px]' : 'text-[10px]'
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

      {/* 2. True N-Column Aligned Keyword Timeline Journey */}
      <div
        className={`grid ${
          isTeacher
            ? `grid-cols-2 gap-1.5 ${DESKTOP_GRID_COLS_CLASS[totalSteps]} md:gap-x-3 md:gap-y-0`
            : `grid-cols-1 gap-2 ${DESKTOP_GRID_COLS_CLASS[totalSteps]} md:gap-x-5 md:gap-y-0`
        } items-stretch min-w-0`}
      >
        {/* Row 2 on md+: Horizontal Numbered Timeline Track (1 ── 2 ── 3 ── 4) */}
        <div
          data-testid="red-timeline-track"
          className={`col-span-full order-1 md:order-none md:row-start-2 relative grid ${TRACK_GRID_COLS_CLASS[totalSteps]} ${
            isTeacher ? 'md:gap-x-3 py-1' : 'md:gap-x-5 py-1.5'
          } items-center`}
        >
          {/* Continuous base rail + glowing rose progress line spanning node 1 center to node N center */}
          {totalSteps > 1 && (
            <div
              aria-hidden="true"
              style={{
                left: `${trackInsetPercent}%`,
                right: `${trackInsetPercent}%`,
              }}
              className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-white/10 overflow-hidden ${
                isTeacher ? 'h-0.5' : 'h-[3px]'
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
              ? 'border-rose-300 bg-rose-500 text-white ring-4 ring-rose-500/30 shadow-[0_0_16px_rgba(244,63,94,0.7)]'
              : isRevealedPrev
                ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200 ring-2 ring-emerald-400/20'
                : 'border-white/15 bg-slate-900 text-slate-500';

            const sizeClass = isTeacher
              ? 'h-6 w-6 text-[11px]'
              : 'h-7 w-7 sm:h-8 sm:w-8 text-xs sm:text-sm';

            return (
              <div
                key={hint.slot}
                className="relative z-10 flex items-center justify-center"
              >
                {isTeacher && onSelectStep ? (
                  <button
                    type="button"
                    data-testid={`${nodeTestIdPrefix}-${hint.slot}`}
                    aria-label={
                      lang === 'vi'
                        ? `Mở tới bước ${stepNumber}`
                        : `Reveal through step ${stepNumber}`
                    }
                    aria-pressed={isActive}
                    onClick={() => onSelectStep(stepNumber)}
                    className={`rounded-full border font-mono font-bold flex items-center justify-center transition-all cursor-pointer hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300 ${sizeClass} ${nodeClass}`}
                  >
                    <span>{stepNumber}</span>
                  </button>
                ) : (
                  <div
                    data-testid={`${nodeTestIdPrefix}-${hint.slot}`}
                    className={`rounded-full border font-mono font-bold flex items-center justify-center transition-all ${sizeClass} ${nodeClass}`}
                  >
                    <span>{stepNumber}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Row 1 (odd: 1, 3) & Row 3 (even: 2, 4) on md+: Compact Content-Hugging Cards with Vertical Stems */}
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
            const isTopOnDesktop = idx % 2 === 0; // Steps 1 & 3 above track; Steps 2 & 4 below track
            const hintState: 'locked' | 'active' | 'revealed' = isLocked
              ? 'locked'
              : isActive
                ? 'active'
                : 'revealed';

            const placementTextAccent =
              placement === 'start'
                ? 'text-amber-300'
                : placement === 'middle'
                  ? 'text-sky-300'
                  : 'text-emerald-300';

            const stemColorClass = isActive
              ? 'bg-rose-400/80'
              : isLocked
                ? 'bg-white/15'
                : 'bg-emerald-400/50';

            const cardStateClass = isActive
              ? 'border-rose-400/75 bg-gradient-to-br from-rose-950/45 via-slate-950/95 to-slate-950/95 ring-1 ring-rose-400/35 shadow-[0_0_20px_-8px_rgba(244,63,94,0.55)]'
              : isLocked
                ? 'border-dashed border-white/15 bg-slate-950/50 opacity-80'
                : 'border-white/15 bg-slate-950/90 shadow-sm';

            const cardSizingClass = isTeacherSplit
              ? 'w-full md:w-fit md:min-w-[104px] md:max-w-[195px] rounded-xl border px-2.5 py-1.5 space-y-0.5'
              : isTeacher
                ? 'w-full md:w-fit md:min-w-[96px] md:max-w-[180px] rounded-xl border px-2 py-1 space-y-0.5'
                : 'w-full md:w-fit md:min-w-[118px] md:max-w-[210px] rounded-xl border px-3 py-2 space-y-1';

            const slotWrapperClass = `${MOBILE_ORDER_CLASS[idx] ?? 'order-2'} md:order-none ${
              DESKTOP_COL_START_CLASS[idx] ?? 'md:col-start-1'
            } ${
              isTopOnDesktop
                ? 'md:row-start-1 md:justify-end'
                : 'md:row-start-3 md:justify-start'
            } flex flex-col items-center min-w-0`;

            const showActiveTag = revealMode === 'step' && isActive;

            return (
              <div key={hint.slot} className={slotWrapperClass}>
                {/* Vertical stem from node down into bottom card (Steps 2 & 4 on md+) */}
                {!isTopOnDesktop && (
                  <div
                    aria-hidden="true"
                    className={`hidden md:block w-px h-4 shrink-0 ${stemColorClass}`}
                  />
                )}

                <div
                  data-testid={`${hintTestIdPrefix}-${hint.slot}`}
                  data-placement={placement}
                  data-hint-state={hintState}
                  onClick={
                    isTeacher && onSelectStep
                      ? () => onSelectStep(stepNumber)
                      : undefined
                  }
                  className={`${cardSizingClass} ${cardStateClass} mx-auto md:text-center min-w-0 transition-all ${
                    isTeacher && onSelectStep
                      ? 'cursor-pointer hover:border-rose-300/60'
                      : ''
                  }`}
                >
                  {/* Compact Single-Line Meta: [Mobile Step #] Placement · Category/POS [ACTIVE in Step mode] */}
                  <div className="flex items-center md:justify-center gap-1 min-w-0 flex-wrap">
                    <span
                      className={`md:hidden inline-flex items-center justify-center rounded-full font-mono font-bold shrink-0 ${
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
                      className={`font-mono font-semibold leading-tight whitespace-nowrap ${
                        isTeacher ? 'text-[9px]' : 'text-[10px]'
                      } ${placementTextAccent}`}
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
                        className={`font-mono font-semibold whitespace-nowrap ${
                          isTeacher
                            ? 'text-[9px] text-rose-300 leading-tight'
                            : 'text-[10px] text-rose-300'
                        }`}
                      >
                        {localizedCategory}
                      </span>
                    )}
                    {displayDetail && (
                      <span
                        data-testid={`${hintTestIdPrefix}-detail-${hint.slot}`}
                        className={`font-mono font-semibold text-indigo-300 leading-tight whitespace-nowrap ${
                          isTeacher ? 'text-[9px]' : 'text-[10px]'
                        }`}
                      >
                        {displayDetail}
                      </span>
                    )}
                    {showActiveTag && (
                      <span className="rounded-full bg-rose-500/25 border border-rose-400/50 px-1.5 py-[0.5px] font-mono text-[8px] font-bold uppercase tracking-wide text-rose-200 whitespace-nowrap">
                        {activeTagText}
                      </span>
                    )}
                  </div>

                  {/* Keyword Body */}
                  {!isTeacher && isLocked ? (
                    <div className="flex items-center md:justify-center gap-1.5 py-0.5 text-slate-500">
                      <Lock
                        className="w-3.5 h-3.5 shrink-0 text-slate-600"
                        aria-hidden="true"
                      />
                      <span className="font-mono text-xs font-medium whitespace-nowrap">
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
                              : `font-display ${STUDENT_TEXT_SIZE_CLASS[fontSizeScale]} font-bold text-white leading-snug tracking-tight break-words`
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

                {/* Vertical stem from top card down into node (Steps 1 & 3 on md+) */}
                {isTopOnDesktop && (
                  <div
                    aria-hidden="true"
                    className={`hidden md:block w-px h-4 shrink-0 ${stemColorClass}`}
                  />
                )}
              </div>
            );
          }
        )}
      </div>
    </div>
  );
};
