import React from 'react';

export interface RedTeacherSplitLayoutProps {
  /** Scoring dock column (primary 4-light or probe 3-light housing + probe counter) */
  dock: React.ReactNode;
  /** Red test content column (TestRunnerPanel with sentence line, hints, translations, and controls) */
  content: React.ReactNode;
  /** Optional subtle caption shown above the scoring dock on tablet/desktop */
  dockLabel?: string;
}

/**
 * Dedicated 2-column teacher workspace layout for Red Test:
 * - Desktop & tablet (`md:` >= 768px): 2 side-by-side columns fitting strictly within 100dvh
 *   - Left (`minmax(0, 1fr)`): Red content (3-zone sentence line, hints, translations, audio/share controls)
 *   - Right (`auto`): Scoring dock (primary or probe housing), vertically centered
 * - Mobile (`< 768px`): Compact vertical stack (`auto` dock on top, `minmax(0, 1fr)` Red content below)
 *   so everything stays within 100dvh with zero viewport overflow.
 */
export const RedTeacherSplitLayout: React.FC<RedTeacherSplitLayoutProps> = ({
  dock,
  content,
  dockLabel = 'Scoring Dock',
}) => {
  return (
    <div
      data-testid="red-teacher-split-layout"
      className="relative z-10 flex-1 min-h-0 w-full my-1.5 md:my-2.5 grid grid-cols-1 grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_auto] md:grid-rows-1 items-stretch gap-2 md:gap-4 overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Red Content Pane: bottom on mobile, left main column on tablet/desktop */}
      <div
        data-testid="red-split-content-pane"
        className="order-2 md:order-1 min-w-0 min-h-0 h-full flex flex-col justify-center overflow-hidden"
      >
        {content}
      </div>

      {/* Scoring Dock Pane: top on mobile, right dedicated column on tablet/desktop */}
      <div
        data-testid="red-split-dock-pane"
        className="order-1 md:order-2 shrink-0 min-h-0 flex flex-col items-center justify-center gap-1 md:gap-2 md:border-l md:border-white/10 md:pl-4 md:pr-1"
      >
        {dockLabel && (
          <span className="hidden md:block font-mono text-[10px] font-semibold uppercase tracking-widest text-slate-500 select-none">
            {dockLabel}
          </span>
        )}
        {dock}
      </div>
    </div>
  );
};
