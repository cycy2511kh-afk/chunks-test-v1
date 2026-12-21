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

export function localizeHintCategory(category: string, _lang?: 'en' | 'vi'): string {
  const normalized = category.trim().toLowerCase();
  switch (normalized) {
    case 'chunks':
    case 'cụm từ':
      return 'Chunks';
    case 'word types':
    case 'từ loại':
      return 'Word types';
    case 'logic word':
    case 'từ nối':
      return 'Logic';
    case 'fancy word':
    case 'từ nâng cao':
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
  placement: RedHintPlacement
): { short: string; srSuffix: string } {
  if (placement === 'start') return { short: 'Start', srSuffix: ' of sentence' };
  if (placement === 'middle') return { short: 'Middle', srSuffix: ' of sentence' };
  return { short: 'End', srSuffix: ' of sentence' };
}

export function localizePosDetail(detail: string, _lang?: 'en' | 'vi'): string {
  const normalized = detail.trim().toLowerCase();
  switch (normalized) {
    case 'noun':
    case 'danh từ':
      return 'Noun';
    case 'verb':
    case 'động từ':
      return 'Verb';
    case 'adjective':
    case 'tính từ':
      return 'Adjective';
    case 'adverb':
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
  md: 'text-[10px] sm:text-xs md:text-[13px]',
  lg: 'text-xs md:text-sm',
};

const DESKTOP_GRID_COLS_CLASS: Record<number, string> = {
  1: 'md:grid-cols-1',
  2: 'md:grid-cols-2',
  3: 'md:grid-cols-3',
  4: 'md:grid-cols-4',
  5: 'md:grid-cols-5',
  6: 'md:grid-cols-6',
};

const TRACK_GRID_COLS_CLASS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
  5: 'grid-cols-5',
  6: 'grid-cols-6',
};

const DESKTOP_COL_START_CLASS: Record<number, string> = {
  1: 'md:col-start-1',
  2: 'md:col-start-2',
  3: 'md:col-start-3',
  4: 'md:col-start-4',
  5: 'md:col-start-5',
  6: 'md:col-start-6',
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
  revealMode = 'step',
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
    const displayDetail = hint.detail ? localizePosDetail(hint.detail, 'en') : null;
    const hideRedundantCategory =
      Boolean(displayDetail) && isWordTypesCategory(hint.category);
    return {
      hint,
      stepNumber: idx + 1,
      placement,
      localizedCategory: localizeHintCategory(hint.category, 'en'),
      hideRedundantCategory,
      displayDetail,
      placementParts: getCompactPlacementParts(placement),
      placementLabel: formatPlacementLabel(placement, 'en'),
    };
  });

  const totalSteps = Math.max(1, Math.min(4, enrichedHints.length));
  const effectiveRevealedCount =
    revealMode === 'all'
      ? totalSteps
      : Math.max(
          0,
          Math.min(
            totalSteps,
            Math.round(revealedCount ?? (revealMode === 'after_audio' ? 0 : 1))
          )
        );
  const isWaitingForAudio =
    revealMode === 'after_audio' && effectiveRevealedCount === 0;

  const hasStartHint = enrichedHints.some((h) => h.placement === 'start');
  const hasEndHint = enrichedHints.some((h) => h.placement === 'end');
  const hasOpenStart = !hasStartHint;
  const hasOpenEnd = !hasEndHint;

  const colOffset = hasOpenStart ? 1 : 0;
  const totalTrackCols = colOffset + totalSteps + (hasOpenEnd ? 1 : 0);

  // Column centers along the 0..100% horizontal timeline axis
  const firstColCenterPct = (0.5 / totalTrackCols) * 100;
  const lastColCenterPct = ((totalTrackCols - 0.5) / totalTrackCols) * 100;
  const firstHintCenterPct = ((colOffset + 0.5) / totalTrackCols) * 100;
  const lastHintCenterPct =
    ((colOffset + totalSteps - 0.5) / totalTrackCols) * 100;
  const activeHintCenterPct =
    ((colOffset + effectiveRevealedCount - 0.5) / totalTrackCols) * 100;

  const zones: Array<{
    key: RedHintPlacement;
    label: string;
    hasItems: boolean;
  }> = [
    {
      key: 'start',
      label: 'Start',
      hasItems: hasStartHint,
    },
    {
      key: 'middle',
      label: 'Middle',
      hasItems: enrichedHints.some((h) => h.placement === 'middle'),
    },
    {
      key: 'end',
      label: 'End',
      hasItems: hasEndHint,
    },
  ];

  const hintTestIdPrefix = isTeacher ? 'red-hint' : 'secondary-hint';
  const nodeTestIdPrefix = isTeacher
    ? 'red-timeline-node'
    : 'secondary-timeline-node';

  const activeTagText = 'ACTIVE';

  return (
    <div
      data-testid="red-sentence-line"
      data-variant={variant}
      data-reveal-mode={revealMode}
      data-revealed-count={effectiveRevealedCount}
      data-open-start={hasOpenStart ? 'true' : 'false'}
      data-open-end={hasOpenEnd ? 'true' : 'false'}
      className={
        isTeacherSplit
          ? 'rounded-2xl border border-white/10 bg-slate-950/70 px-2.5 py-2 md:px-3.5 md:py-2.5 space-y-2 min-w-0'
          : isTeacher
            ? 'rounded-xl border border-white/10 bg-slate-950/70 px-2 py-1.5 sm:px-2.5 sm:py-2 space-y-1.5 min-w-0'
            : 'rounded-2xl border border-white/10 bg-slate-900/70 p-3 sm:p-4 space-y-3 shadow-2xl'
      }
    >
      {headerSlot && <div className="min-w-0">{headerSlot}</div>}

      {!isTeacher && isWaitingForAudio && (
        <div
          data-testid="red-after-audio-waiting"
          className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-1.5 text-center font-mono text-[11px] font-medium text-indigo-200"
        >
          Listening · Hints appear after audio
        </div>
      )}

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
                  ? 'bg-emerald-400 ring-emerald-400/30'
                  : 'bg-slate-700 ring-white/10'
                : zone.key === 'middle'
                  ? zone.hasItems
                    ? 'bg-amber-400 ring-amber-400/30'
                    : 'bg-slate-700 ring-white/10'
                  : zone.hasItems
                    ? 'bg-rose-400 ring-rose-400/30'
                    : 'bg-slate-700 ring-white/10';
            const labelColor = zone.hasItems
              ? zone.key === 'start'
                ? 'text-emerald-200'
                : zone.key === 'middle'
                  ? 'text-amber-200'
                  : 'text-rose-200'
              : 'text-slate-500';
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
                  } ${labelColor}`}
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

      {/* 2. Honest Positional N-Column Aligned Keyword Timeline Journey */}
      <div
        className={`grid ${
          isTeacher
            ? `grid-cols-2 gap-1.5 ${DESKTOP_GRID_COLS_CLASS[totalTrackCols]} md:gap-x-2.5 md:gap-y-0`
            : `grid-cols-1 gap-2 ${DESKTOP_GRID_COLS_CLASS[totalTrackCols]} md:gap-x-4 md:gap-y-0`
        } items-stretch min-w-0`}
      >
        {/* Row 2 on md+: Horizontal Numbered Timeline Track with Honest Open Start / Open End Bookends */}
        <div
          data-testid="red-timeline-track"
          className={`col-span-full order-1 md:order-none md:row-start-2 relative grid ${TRACK_GRID_COLS_CLASS[totalTrackCols]} ${
            isTeacher ? 'md:gap-x-2.5 py-1' : 'md:gap-x-4 py-1.5'
          } items-center`}
        >
          {/* Leading dashed open-start continuation line (when no Start hint exists) */}
          {hasOpenStart && (
            <div
              aria-hidden="true"
              style={{
                left: `${firstColCenterPct}%`,
                width: `${Math.max(0, firstHintCenterPct - firstColCenterPct)}%`,
              }}
              className="absolute top-1/2 -translate-y-1/2 border-t-2 border-dashed border-emerald-400/45 pointer-events-none"
            />
          )}

          {/* Unreached / base dashed rail between Hint 1 and Hint N */}
          {totalSteps > 1 && (
            <div
              aria-hidden="true"
              style={{
                left: `${firstHintCenterPct}%`,
                width: `${Math.max(0, lastHintCenterPct - firstHintCenterPct)}%`,
              }}
              className="absolute top-1/2 -translate-y-1/2 border-t-2 border-dashed border-white/15 pointer-events-none"
            />
          )}

          {/* Solid glowing rose progress bar from Hint 1 up to Active Revealed Hint */}
          {totalSteps > 1 && effectiveRevealedCount > 1 && (
            <div
              aria-hidden="true"
              style={{
                left: `${firstHintCenterPct}%`,
                width: `${Math.max(0, activeHintCenterPct - firstHintCenterPct)}%`,
              }}
              className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-gradient-to-r from-rose-500 via-red-400 to-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.75)] transition-all duration-300 pointer-events-none ${
                isTeacher ? 'h-0.5' : 'h-[3px]'
              }`}
            />
          )}

          {/* Trailing dashed open-end continuation line (when no End hint exists) */}
          {hasOpenEnd && (
            <div
              aria-hidden="true"
              style={{
                left: `${lastHintCenterPct}%`,
                width: `${Math.max(0, lastColCenterPct - lastHintCenterPct)}%`,
              }}
              className="absolute top-1/2 -translate-y-1/2 border-t-2 border-dashed border-rose-400/45 pointer-events-none"
            />
          )}

          {/* Leading Open Start Bookend Cap (○ ···) */}
          {hasOpenStart && (
            <div
              data-testid="red-open-start-anchor"
              title="Sentence begins before Hint 1"
              className="relative z-10 flex items-center justify-center"
            >
              <span
                className={`inline-flex items-center gap-1 rounded-full border border-dashed border-emerald-400/45 bg-slate-950/95 font-mono text-emerald-200/85 whitespace-nowrap select-none ${
                  isTeacher ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full border border-emerald-300/85 bg-transparent shrink-0"
                />
                <span>···</span>
              </span>
            </div>
          )}

          {/* Numbered Step Nodes (1..N) */}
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
                    aria-label={`Reveal through step ${stepNumber}`}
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

          {/* Trailing Open End Bookend Cap (··· ● .) */}
          {hasOpenEnd && (
            <div
              data-testid="red-open-end-anchor"
              title="Sentence continues after last hint"
              className="relative z-10 flex items-center justify-center"
            >
              <span
                className={`inline-flex items-center gap-1 rounded-full border border-dashed border-rose-400/45 bg-slate-950/95 font-mono text-rose-200/85 whitespace-nowrap select-none ${
                  isTeacher ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
                }`}
              >
                <span>···</span>
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-rose-400/85 shrink-0"
                />
                <span>.</span>
              </span>
            </div>
          )}
        </div>

        {/* Row 1 (odd: 1, 3) & Row 3 (even: 2, 4) on md+: Compact Content-Hugging Cards aligned over their exact column */}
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
                ? 'text-emerald-300'
                : placement === 'middle'
                  ? 'text-amber-300'
                  : 'text-rose-300';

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
              ? 'w-full md:w-fit md:min-w-[100px] md:max-w-[185px] rounded-xl border px-2.5 py-1.5 space-y-0.5'
              : isTeacher
                ? 'w-full md:w-fit md:min-w-[92px] md:max-w-[170px] rounded-xl border px-2 py-1 space-y-0.5'
                : 'w-full md:w-fit md:min-w-[114px] md:max-w-[200px] rounded-xl border px-3 py-2 space-y-1';

            const desktopColIndex = colOffset + idx + 1;
            const slotWrapperClass = `${MOBILE_ORDER_CLASS[idx] ?? 'order-2'} md:order-none ${
              DESKTOP_COL_START_CLASS[desktopColIndex] ?? 'md:col-start-1'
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
                        {`Upcoming step ${stepNumber}`}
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
