import React from 'react';
import { Eye, Flame, Target } from 'lucide-react';
import { TestModuleKey } from '../types/scoring';

export interface StudentCardTestBadgeProps {
  moduleKey: TestModuleKey;
}

export interface TestModuleVisualMeta {
  label: string;
  shortLabel: string;
  subtitle: string;
  badgeClass: string;
  iconBgClass: string;
  cardBorderClass: string;
  topAccentClass: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}

export const TEST_MODULE_CARD_META: Record<TestModuleKey, TestModuleVisualMeta> = {
  green_test: {
    label: 'Green Test',
    shortLabel: 'Green',
    subtitle: 'Focus · Shadowing',
    badgeClass:
      'border-emerald-400/75 bg-emerald-500/20 text-emerald-100 shadow-[0_0_18px_-4px_rgba(16,185,129,0.75)]',
    iconBgClass: 'bg-emerald-400 text-slate-950',
    cardBorderClass:
      'border-emerald-400/60 bg-emerald-500/[0.07] ring-2 ring-emerald-400/30',
    topAccentClass:
      'bg-gradient-to-r from-emerald-500/80 via-emerald-300 to-teal-400/80',
    Icon: Target,
  },
  red_test: {
    label: 'Red Test',
    shortLabel: 'Red',
    subtitle: 'Improv · Sentence Hints',
    badgeClass:
      'border-rose-400/75 bg-rose-500/20 text-rose-100 shadow-[0_0_18px_-4px_rgba(244,63,94,0.75)]',
    iconBgClass: 'bg-rose-500 text-white',
    cardBorderClass:
      'border-rose-400/60 bg-rose-500/[0.07] ring-2 ring-rose-400/30',
    topAccentClass:
      'bg-gradient-to-r from-rose-500/80 via-red-400 to-rose-500/80',
    Icon: Flame,
  },
  blue_test: {
    label: 'Blue Test',
    shortLabel: 'Blue',
    subtitle: 'Observe · Listening',
    badgeClass:
      'border-sky-400/75 bg-sky-500/20 text-sky-100 shadow-[0_0_18px_-4px_rgba(56,189,248,0.75)]',
    iconBgClass: 'bg-sky-400 text-slate-950',
    cardBorderClass:
      'border-sky-400/60 bg-sky-500/[0.07] ring-2 ring-sky-400/30',
    topAccentClass:
      'bg-gradient-to-r from-sky-500/80 via-cyan-300 to-blue-400/80',
    Icon: Eye,
  },
};

/**
 * Distinct, high-visibility color-coded badge rendered in the top-right corner of a
 * student card during Green / Red / Blue Test sessions so teachers can immediately
 * distinguish the active test mode while keeping the Chunks dock centered.
 */
export const StudentCardTestBadge: React.FC<StudentCardTestBadgeProps> = ({
  moduleKey,
}) => {
  const meta = TEST_MODULE_CARD_META[moduleKey];
  const Icon = meta.Icon;

  return (
    <div
      data-testid="student-card-test-badge"
      data-test-module={moduleKey}
      role="status"
      aria-label={`${meta.label} active`}
      title={`${meta.label} — ${meta.subtitle}`}
      className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full border px-1.5 py-0.5 sm:px-2.5 sm:py-1 font-display text-[10px] sm:text-xs font-bold tracking-tight whitespace-nowrap shrink-0 select-none ${meta.badgeClass}`}
    >
      <span
        className={`h-4 w-4 sm:h-5 sm:w-5 rounded-full flex items-center justify-center shrink-0 ${meta.iconBgClass}`}
      >
        <Icon className="w-2.5 h-2.5 sm:w-3 sm:h-3" aria-hidden={true} />
      </span>
      <span className="sm:hidden">{meta.shortLabel}</span>
      <span className="hidden sm:inline">{meta.label}</span>
    </div>
  );
};
