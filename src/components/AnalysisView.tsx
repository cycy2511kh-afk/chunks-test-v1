import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowUpRight,
  Calendar,
  ExternalLink,
  Trash2,
} from 'lucide-react';
import {
  AcnPreset,
  ObserveSession,
  Student,
  TimeScope,
} from '../types/scoring';
import {
  computeMetrics,
  computeSessionTrends,
  formatNum,
  formatPct,
  getAttemptChunkDepth,
  getExpandedStepsForAttempt,
  SPECTRUM_META,
  SPECTRUM_ORDER,
} from '../lib/metrics';

interface AnalysisViewProps {
  students: Student[];
  sessions: ObserveSession[];
  selectedStudentId: string | 'all';
  onSelectStudentId: (id: string | 'all') => void;
  timeScope: TimeScope;
  onChangeTimeScope: (scope: TimeScope) => void;
  selectedSessionId: string;
  onSelectSessionId: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<void> | void;
  onNavigateToObserve: () => void;
}

const ACN_PRESETS: Array<{ value: AcnPreset; label: string; formula: string }> = [
  {
    value: 'v2_completed',
    label: 'v2_completed',
    formula: '(N_total − (G + B + I)) / finalized',
  },
  {
    value: 'v2_fixed49',
    label: 'v2_fixed49',
    formula: '(N_total − (G + B + I)) / 49',
  },
  {
    value: 'v1_legacy',
    label: 'v1_legacy',
    formula: 'mean(max(1, probeEvents + 1))',
  },
];

function toDateInputString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const AnalysisView: React.FC<AnalysisViewProps> = ({
  students,
  sessions,
  selectedStudentId,
  onSelectStudentId,
  timeScope,
  onChangeTimeScope,
  selectedSessionId,
  onSelectSessionId,
  onDeleteSession,
  onNavigateToObserve,
}) => {
  const [acnPreset, setAcnPreset] = useState<AcnPreset>('v2_completed');
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toDateInputString(d);
  });
  const [dateTo, setDateTo] = useState(() => toDateInputString(new Date()));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const studentNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of students) map.set(s.id, s.name);
    return map;
  }, [students]);

  const sortedSessionsDesc = useMemo(
    () =>
      [...sessions].sort(
        (a, b) =>
          new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
      ),
    [sessions]
  );

  const sessionsForStudent = useMemo(() => {
    if (selectedStudentId === 'all') return sortedSessionsDesc;
    return sortedSessionsDesc.filter(
      (s) =>
        s.studentIds.includes(selectedStudentId) ||
        s.attempts.some((a) => a.studentId === selectedStudentId)
    );
  }, [selectedStudentId, sortedSessionsDesc]);

  const effectiveSingleSessionId = useMemo(() => {
    if (sessionsForStudent.some((s) => s.id === selectedSessionId)) {
      return selectedSessionId;
    }
    return sessionsForStudent[0]?.id ?? '';
  }, [selectedSessionId, sessionsForStudent]);

  const scopedSessions = useMemo(() => {
    if (timeScope === 'single') {
      return sessionsForStudent.filter((s) => s.id === effectiveSingleSessionId);
    }
    if (timeScope === 'range') {
      const fromMs = dateFrom
        ? new Date(`${dateFrom}T00:00:00`).getTime()
        : -Infinity;
      const toMs = dateTo
        ? new Date(`${dateTo}T23:59:59.999`).getTime()
        : Infinity;
      return sessionsForStudent.filter((s) => {
        const t = new Date(s.startedAt).getTime();
        return t >= fromMs && t <= toMs;
      });
    }
    return sessionsForStudent;
  }, [dateFrom, dateTo, effectiveSingleSessionId, sessionsForStudent, timeScope]);

  const scopedAttempts = useMemo(() => {
    const list = scopedSessions.flatMap((s) =>
      s.attempts
        .filter((a) => a.status === 'finalized')
        .filter((a) =>
          selectedStudentId === 'all' ? true : a.studentId === selectedStudentId
        )
        .map((a) => ({ ...a, sessionTitle: s.title }))
    );
    return list.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );
  }, [scopedSessions, selectedStudentId]);

  const metrics = useMemo(
    () => computeMetrics(scopedAttempts, acnPreset),
    [scopedAttempts, acnPreset]
  );

  const trendSourceSessions =
    timeScope === 'range' ? scopedSessions : sessionsForStudent;
  const trendData = useMemo(
    () => computeSessionTrends(trendSourceSessions, selectedStudentId, acnPreset),
    [trendSourceSessions, selectedStudentId, acnPreset]
  );

  const donutData = useMemo(
    () =>
      SPECTRUM_ORDER.map((color) => ({
        color,
        name: SPECTRUM_META[color].label,
        value: metrics.breakdown.byColor[color],
        hex: SPECTRUM_META[color].hex,
        percent: SPECTRUM_META[color].percent,
      })).filter((d) => d.value > 0),
    [metrics.breakdown.byColor]
  );

  const probeOutcomeTotal =
    metrics.probeOutcomeIndigoCount + metrics.probeOutcomeYellowCount;

  const probeOutcomeData = useMemo(
    () =>
      [
        {
          color: 'indigo' as const,
          name: 'Indigo (Done)',
          value: metrics.probeOutcomeIndigoCount,
          hex: SPECTRUM_META.indigo.hex,
        },
        {
          color: 'yellow' as const,
          name: 'Yellow (Fail)',
          value: metrics.probeOutcomeYellowCount,
          hex: SPECTRUM_META.yellow.hex,
        },
      ].filter((d) => d.value > 0),
    [metrics.probeOutcomeIndigoCount, metrics.probeOutcomeYellowCount]
  );

  const percentCBandMeta = metrics.percentCBand
    ? SPECTRUM_META[metrics.percentCBand]
    : null;

  const activeAcnMeta =
    ACN_PRESETS.find((p) => p.value === acnPreset) ?? ACN_PRESETS[0];

  const handleOpenSession = (sessionId: string) => {
    onSelectSessionId(sessionId);
    onChangeTimeScope('single');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Compact Filter Bar Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 truncate">
              {selectedStudentId === 'all'
                ? 'Analysis · All My Students'
                : `Analysis · ${studentNameById.get(selectedStudentId) ?? 'Student'}`}
            </h1>
            <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
              {scopedSessions.length} {scopedSessions.length === 1 ? 'session' : 'sessions'} ·{' '}
              {metrics.finalizedCount} finalized · N_total = {metrics.breakdown.N_total} (Warm{' '}
              {metrics.breakdown.warmSteps} / Cool {metrics.breakdown.coolSteps})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="sr-only" htmlFor="analysis-student-select">
              Select Student
            </label>
            <select
              id="analysis-student-select"
              value={selectedStudentId}
              onChange={(e) => onSelectStudentId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
            >
              <option value="all">All My Students ({students.length})</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>

            {/* Time Scope Tabs (Red active state) */}
            <div
              role="group"
              aria-label="Time scope filter"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/80"
            >
              {(
                [
                  { id: 'all', label: 'All Sessions' },
                  { id: 'single', label: 'Single Session' },
                  { id: 'range', label: 'Date Range' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeTimeScope(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    timeScope === tab.id
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {timeScope === 'single' && (
              <select
                aria-label="Select session"
                value={effectiveSingleSessionId}
                onChange={(e) => onSelectSessionId(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700 max-w-[210px]"
              >
                {sessionsForStudent.length === 0 ? (
                  <option value="">No sessions</option>
                ) : (
                  sessionsForStudent.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({new Date(s.startedAt).toLocaleDateString()})
                    </option>
                  ))
                )}
              </select>
            )}

            {timeScope === 'range' && (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="date"
                  aria-label="Start date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="font-mono text-[11px] bg-transparent text-slate-800 focus:outline-none"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  aria-label="End date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="font-mono text-[11px] bg-transparent text-slate-800 focus:outline-none"
                />
              </div>
            )}
          </div>
        </section>

        {/* Empty State */}
        {scopedAttempts.length === 0 ? (
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-10 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 mx-auto flex items-center justify-center">
              <Activity className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="font-display text-base font-semibold text-slate-900">
                No finalized attempts in this view
              </h2>
              <p className="text-xs text-slate-500">
                Adjust the student or time scope filter, or record a new Live Session to generate telemetry.
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateToObserve}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-xl transition-colors"
            >
              <span>Go to Live Session</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </section>
        ) : (
          <>
            {/* 11-Metric KPI Grid + Dynamic ACN Preset Switcher */}
            <section
              aria-label="Key Performance Metrics"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
            >
              {/* 1. RFC */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">RFC</span>
                  <span className="font-mono text-[10px]">Lower is better</span>
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatNum(metrics.rfc, 3)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {metrics.breakdown.warmSteps} / {metrics.breakdown.N_total} steps ({formatPct(metrics.rfc)})
                </div>
              </div>

              {/* 2. %c */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">%c (Avg %x)</span>
                  {percentCBandMeta && (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-slate-700">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: percentCBandMeta.hex }}
                      />
                      <span>{percentCBandMeta.label}</span>
                    </span>
                  )}
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {metrics.percentC !== null ? `${metrics.percentC.toFixed(1)}%` : '—'}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Weighted mean over N_total
                </div>
              </div>

              {/* 3. Average Performance */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Average Performance</span>
                  <span className="font-mono text-[10px]">0–1 scale</span>
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatPct(metrics.averagePerformance)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  Mean %x = {formatNum(metrics.averagePerformance, 3)} ({metrics.finalizedCount} att)
                </div>
              </div>

              {/* 4. Purple Mastery */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">Purple Mastery</span>
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: SPECTRUM_META.purple.hex }}
                  />
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatPct(metrics.purpleMastery)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {metrics.breakdown.byColor.purple} / {metrics.finalizedCount} finalized
                </div>
              </div>

              {/* 5. Clarification Rate */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">Clarification Rate</div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatPct(metrics.clarificationRate)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {metrics.nCount ?? 0} probed / {metrics.finalizedCount} finalized
                </div>
              </div>

              {/* 6. n_count */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">Chunks Count (n_count)</div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {metrics.nCount ?? '—'}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Probed attempts entered
                </div>
              </div>

              {/* 7. n_depth_max */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">Max Chunks (n_depth_max)</div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {metrics.nDepthMax ?? '—'}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Peak max(1, probeEvents + 1)
                </div>
              </div>

              {/* 8. n_depth_avg */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">Avg Chunks (n_depth_avg)</div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatNum(metrics.nDepthAvg, 2)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Mean depth across probed
                </div>
              </div>

              {/* 9. Dynamic ACN with Preset Switcher */}
              <div className="sm:col-span-2 rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5 flex flex-col justify-between gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-700">Dynamic ACN</span>
                  <div
                    role="group"
                    aria-label="Dynamic ACN preset"
                    className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80"
                  >
                    {ACN_PRESETS.map((preset) => (
                      <button
                        key={preset.value}
                        type="button"
                        onClick={() => setAcnPreset(preset.value)}
                        className={`px-2 py-0.5 font-mono text-[11px] rounded-md transition-colors whitespace-nowrap ${
                          acnPreset === preset.value
                            ? 'bg-red-50 text-red-800 font-semibold'
                            : 'text-slate-500 hover:text-slate-900'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <div className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {formatNum(metrics.dynamicAcn, 3)}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 truncate">
                    {activeAcnMeta.formula}
                  </div>
                </div>
              </div>

              {/* 10. Awareness Recovery */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">Awareness Recovery</div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatPct(metrics.awarenessRecovery)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  Indigo/Purple ÷ probed
                </div>
              </div>

              {/* 11. Focus Stability */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">Focus Stability</div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatNum(metrics.focusStability, 3)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500">
                  1 − mean(|ΔScore|) / 3
                </div>
              </div>

              {/* 12. %n = (Green + Purple) / finalized */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">%n</span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: SPECTRUM_META.green.hex }}
                    />
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: SPECTRUM_META.purple.hex }}
                    />
                  </span>
                </div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatPct(metrics.percentN)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  ({metrics.breakdown.byColor.green} G + {metrics.breakdown.byColor.purple} P) /{' '}
                  {metrics.finalizedCount}
                </div>
              </div>

              {/* 13. %N = sum(n depth) / (probed + purple) */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">%N</span>
                  <span className="font-mono text-[10px]">Decimal ratio</span>
                </div>
                <div className="font-mono text-xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatNum(metrics.percentBigN, 2)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  Σn depth / ({metrics.nCount ?? 0} n + {metrics.breakdown.byColor.purple} P)
                </div>
              </div>
            </section>

            {/* 7-Color Spectrum Horizontal Bar + Recharts Donut Chart */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
              {/* Horizontal Spectrum Bar */}
              <div className="lg:col-span-7 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
                <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    7-Color Spectrum Distribution
                  </h2>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    Primary {metrics.breakdown.primaryRecords} + Probe {metrics.breakdown.probeRecords} = {metrics.breakdown.N_total}
                  </span>
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div className="h-7 w-full rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200">
                    {SPECTRUM_ORDER.map((color) => {
                      const count = metrics.breakdown.byColor[color];
                      if (count === 0 || metrics.breakdown.N_total === 0) return null;
                      const pct = (count / metrics.breakdown.N_total) * 100;
                      const meta = SPECTRUM_META[color];
                      return (
                        <div
                          key={color}
                          title={`${meta.label}: ${count} steps (${pct.toFixed(1)}%)`}
                          style={{
                            width: `${pct}%`,
                            backgroundColor: meta.hex,
                            color: meta.textOnColor,
                          }}
                          className="h-full flex items-center justify-center font-mono text-[11px] font-semibold overflow-hidden"
                        >
                          {pct >= 7 ? `${pct.toFixed(0)}%` : ''}
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-7 gap-1.5">
                    {SPECTRUM_ORDER.map((color) => {
                      const meta = SPECTRUM_META[color];
                      const count = metrics.breakdown.byColor[color];
                      const share =
                        metrics.breakdown.N_total > 0
                          ? (count / metrics.breakdown.N_total) * 100
                          : 0;
                      return (
                        <div
                          key={color}
                          className="rounded-lg border border-slate-200/80 p-2 bg-slate-50/60"
                        >
                          <div className="flex items-center gap-1">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: meta.hex }}
                            />
                            <span className="text-[10px] font-medium text-slate-700 truncate">
                              {meta.label}
                            </span>
                          </div>
                          <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-1">
                            {count}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {share.toFixed(0)}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Recharts Donut Chart */}
              <div className="lg:col-span-5 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col">
                <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Spectrum Donut
                  </h2>
                  <span className="text-[11px] text-slate-400">
                    Step share
                  </span>
                </div>

                <div className="relative h-52 w-full p-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={donutData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={54}
                        outerRadius={82}
                        paddingAngle={1.5}
                        stroke="#ffffff"
                        strokeWidth={2}
                      >
                        {donutData.map((entry) => (
                          <Cell key={entry.color} fill={entry.hex} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value: unknown, name: unknown) => {
                          const num = Number(value) || 0;
                          const pct =
                            metrics.breakdown.N_total > 0
                              ? ((num / metrics.breakdown.N_total) * 100).toFixed(1)
                              : '0.0';
                          return [`${num} steps (${pct}%)`, String(name)];
                        }}
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderColor: '#e2e8f0',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontFamily: 'JetBrains Mono, monospace',
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {metrics.breakdown.N_total}
                    </span>
                    <span className="text-[11px] text-slate-500">N_total</span>
                  </div>
                </div>
              </div>
            </section>

            {/* Probe Outcome Distribution (Indigo vs Yellow Only) */}
            <section
              aria-label="Probe Outcome Distribution"
              className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden"
            >
              <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Probe Outcome Distribution (Indigo vs Yellow)
                </h2>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {probeOutcomeTotal} {probeOutcomeTotal === 1 ? 'probed question' : 'probed questions'}
                </span>
              </div>

              {probeOutcomeTotal === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No Green probe attempts finalized in this scope yet.
                </div>
              ) : (
                <div className="p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-7 space-y-3">
                    <div className="h-7 w-full rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200">
                      {metrics.probeOutcomeIndigoCount > 0 && (
                        <div
                          title={`Indigo (Done): ${metrics.probeOutcomeIndigoCount} (${formatPct(metrics.probeOutcomeIndigoRate)})`}
                          style={{
                            width: `${(metrics.probeOutcomeIndigoRate ?? 0) * 100}%`,
                            backgroundColor: SPECTRUM_META.indigo.hex,
                            color: SPECTRUM_META.indigo.textOnColor,
                          }}
                          className="h-full flex items-center justify-center font-mono text-[11px] font-semibold overflow-hidden"
                        >
                          {(metrics.probeOutcomeIndigoRate ?? 0) >= 0.1
                            ? `Indigo ${formatPct(metrics.probeOutcomeIndigoRate, 0)}`
                            : ''}
                        </div>
                      )}
                      {metrics.probeOutcomeYellowCount > 0 && (
                        <div
                          title={`Yellow (Fail): ${metrics.probeOutcomeYellowCount} (${formatPct(metrics.probeOutcomeYellowRate)})`}
                          style={{
                            width: `${(metrics.probeOutcomeYellowRate ?? 0) * 100}%`,
                            backgroundColor: SPECTRUM_META.yellow.hex,
                            color: SPECTRUM_META.yellow.textOnColor,
                          }}
                          className="h-full flex items-center justify-center font-mono text-[11px] font-semibold overflow-hidden"
                        >
                          {(metrics.probeOutcomeYellowRate ?? 0) >= 0.1
                            ? `Yellow ${formatPct(metrics.probeOutcomeYellowRate, 0)}`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/50 p-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-800">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: SPECTRUM_META.indigo.hex }}
                          />
                          <span>Indigo (Done)</span>
                        </div>
                        <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
                          <span className="text-xl font-bold text-slate-900">
                            {metrics.probeOutcomeIndigoCount}
                          </span>
                          <span className="text-xs font-semibold text-indigo-700">
                            {formatPct(metrics.probeOutcomeIndigoRate)}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-lg border border-yellow-300/80 bg-yellow-50/60 p-3">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-yellow-800">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: SPECTRUM_META.yellow.hex }}
                          />
                          <span>Yellow (Fail)</span>
                        </div>
                        <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
                          <span className="text-xl font-bold text-slate-900">
                            {metrics.probeOutcomeYellowCount}
                          </span>
                          <span className="text-xs font-semibold text-yellow-800">
                            {formatPct(metrics.probeOutcomeYellowRate)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="md:col-span-5 relative h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={probeOutcomeData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={44}
                          outerRadius={70}
                          paddingAngle={2}
                          stroke="#ffffff"
                          strokeWidth={2}
                        >
                          {probeOutcomeData.map((entry) => (
                            <Cell key={entry.color} fill={entry.hex} />
                          ))}
                        </Pie>
                        <Tooltip
                          formatter={(value: unknown, name: unknown) => {
                            const num = Number(value) || 0;
                            const pct =
                              probeOutcomeTotal > 0
                                ? ((num / probeOutcomeTotal) * 100).toFixed(1)
                                : '0.0';
                            return [`${num} (${pct}%)`, String(name)];
                          }}
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            borderColor: '#e2e8f0',
                            borderRadius: '8px',
                            fontSize: '12px',
                            fontFamily: 'JetBrains Mono, monospace',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                        {probeOutcomeTotal}
                      </span>
                      <span className="text-[10px] text-slate-500">Probed</span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Session-by-Session Trend Chart */}
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
              <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Session-by-Session Trend (RFC &amp; %c)
                </h2>
                <div className="flex items-center gap-4 text-[11px] font-mono">
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="w-3 h-0.5 bg-indigo-500 inline-block" />
                    <span>%c (0–100%)</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span className="w-3 h-0.5 bg-red-600 inline-block" />
                    <span>RFC (0–1.0)</span>
                  </span>
                </div>
              </div>

              <div className="p-4">
                {trendData.length === 0 ? (
                  <div className="h-48 flex items-center justify-center text-xs text-slate-400">
                    Not enough session data to plot a trend.
                  </div>
                ) : (
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={trendData}
                        margin={{ top: 8, right: 12, left: 0, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis
                          dataKey="label"
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          tickLine={false}
                          axisLine={{ stroke: '#cbd5e1' }}
                        />
                        <YAxis
                          yAxisId="left"
                          domain={[0, 100]}
                          tickFormatter={(v) => `${v}%`}
                          tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                          width={42}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          domain={[0, 1]}
                          tickFormatter={(v) => Number(v).toFixed(1)}
                          tick={{ fontSize: 11, fill: '#64748b', fontFamily: 'JetBrains Mono' }}
                          tickLine={false}
                          axisLine={false}
                          width={34}
                        />
                        <Tooltip
                          formatter={(value: unknown, name: unknown) => {
                            const num = Number(value);
                            if (String(name) === 'percentC') {
                              return [`${num.toFixed(1)}%`, '%c'];
                            }
                            return [num.toFixed(3), 'RFC'];
                          }}
                          contentStyle={{
                            backgroundColor: '#ffffff',
                            borderColor: '#e2e8f0',
                            borderRadius: '8px',
                            fontSize: '12px',
                            fontFamily: 'JetBrains Mono, monospace',
                          }}
                        />
                        <Line
                          yAxisId="left"
                          type="monotone"
                          dataKey="percentC"
                          name="percentC"
                          stroke="#6366f1"
                          strokeWidth={2.5}
                          dot={{ r: 3.5, fill: '#6366f1', strokeWidth: 2, stroke: '#ffffff' }}
                          activeDot={{ r: 5 }}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="rfc"
                          name="rfc"
                          stroke="#dc2626"
                          strokeWidth={2}
                          strokeDasharray="4 3"
                          dot={{ r: 3.5, fill: '#dc2626', strokeWidth: 2, stroke: '#ffffff' }}
                          activeDot={{ r: 5 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </section>

            {/* Tightened By-Session Summary Table (fits cleanly at 1280px with zero horizontal scroll) */}
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
              <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  By-Session Summary
                </h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {sessionsForStudent.length} {sessionsForStudent.length === 1 ? 'session' : 'sessions'}
                </span>
              </div>

              {deleteError && (
                <div
                  role="alert"
                  className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  {deleteError}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] table-fixed text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 pl-4 pr-2 w-[24%]">Session</th>
                      <th className="py-2 px-2 w-[10%]">Date</th>
                      <th className="py-2 px-2 w-[14%]">Students</th>
                      <th className="py-2 px-2 text-right w-[7%]">Att</th>
                      <th className="py-2 px-2 text-right w-[7%]">N</th>
                      <th className="py-2 px-2 text-right w-[8%]">RFC</th>
                      <th className="py-2 px-2 text-right w-[10%]">%c</th>
                      <th className="py-2 px-2 text-right w-[7%]">Max n</th>
                      <th className="py-2 pl-2 pr-4 text-right w-[13%]">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {sessionsForStudent.map((s) => {
                      const sAttempts =
                        selectedStudentId === 'all'
                          ? s.attempts
                          : s.attempts.filter(
                              (a) => a.studentId === selectedStudentId
                            );
                      const sm = computeMetrics(sAttempts, acnPreset);
                      const sBand = sm.percentCBand
                        ? SPECTRUM_META[sm.percentCBand]
                        : null;
                      const isCurrentSingle =
                        timeScope === 'single' &&
                        effectiveSingleSessionId === s.id;
                      const studentNames = s.studentIds
                        .map((id) => studentNameById.get(id) ?? 'Student')
                        .join(', ');

                      return (
                        <tr
                          key={s.id}
                          className={`transition-colors ${
                            isCurrentSingle
                              ? 'bg-red-50/50'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td
                            title={s.title}
                            className="py-2.5 pl-4 pr-2 font-medium text-slate-900 truncate"
                          >
                            {s.title}
                          </td>
                          <td className="py-2.5 px-2 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                            {new Date(s.startedAt).toLocaleDateString('en-US', {
                              month: 'short',
                              day: 'numeric',
                            })}
                          </td>
                          <td
                            title={studentNames}
                            className="py-2.5 px-2 text-slate-600 truncate"
                          >
                            {studentNames}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-800">
                            {sm.finalizedCount}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-800">
                            {sm.breakdown.N_total}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-800">
                            {formatNum(sm.rfc, 2)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="inline-flex items-center gap-1 justify-end text-slate-800">
                              {sBand && (
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: sBand.hex }}
                                />
                              )}
                              <span>
                                {sm.percentC !== null
                                  ? `${sm.percentC.toFixed(1)}%`
                                  : '—'}
                              </span>
                            </span>
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-800">
                            {sm.nDepthMax ?? '—'}
                          </td>
                          <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                            {confirmDeleteId === s.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={deletingSessionId === s.id}
                                  onClick={async () => {
                                    setDeleteError(null);
                                    setDeletingSessionId(s.id);
                                    try {
                                      await onDeleteSession(s.id);
                                      setConfirmDeleteId(null);
                                    } catch (err) {
                                      setDeleteError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Failed to delete session.'
                                      );
                                    } finally {
                                      setDeletingSessionId(null);
                                    }
                                  }}
                                  className="px-2 py-0.5 text-[11px] font-semibold bg-red-700 text-white rounded hover:bg-red-800 disabled:opacity-50"
                                >
                                  {deletingSessionId === s.id ? 'Deleting...' : 'Delete'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingSessionId === s.id}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[11px] font-medium text-slate-500 hover:text-slate-900 disabled:opacity-50"
                                >
                                  No
                                </button>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 justify-end">
                                <button
                                  type="button"
                                  onClick={() => handleOpenSession(s.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-800 bg-red-50 hover:bg-red-100 rounded-md transition-colors"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Open</span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${s.title}`}
                                  onClick={() => setConfirmDeleteId(s.id)}
                                  className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Attempt History Table */}
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
              <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Attempt History
                </h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {scopedAttempts.length} {scopedAttempts.length === 1 ? 'record' : 'records'}
                </span>
              </div>

              <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-100 z-10">
                    <tr className="text-[11px] font-semibold text-slate-500">
                      <th className="py-2 pl-4 pr-2">Q#</th>
                      <th className="py-2 px-3">Student</th>
                      {timeScope !== 'single' && (
                        <th className="py-2 px-3">Session</th>
                      )}
                      <th className="py-2 px-3">Expanded Color Steps</th>
                      <th className="py-2 px-3 text-right">n Depth</th>
                      <th className="py-2 pl-3 pr-4 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {scopedAttempts.map((att) => {
                      const steps = getExpandedStepsForAttempt(att);
                      const depth = getAttemptChunkDepth(att);
                      const studentName =
                        studentNameById.get(att.studentId) ?? 'Student';

                      return (
                        <tr
                          key={att.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="py-2 pl-4 pr-2 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            Q{att.questionNumber}
                          </td>
                          <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                            {studentName}
                          </td>
                          {timeScope !== 'single' && (
                            <td className="py-2 px-3 text-slate-500 whitespace-nowrap">
                              {att.sessionTitle}
                            </td>
                          )}
                          <td className="py-2 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {steps.map((stepColor, idx) => (
                                <React.Fragment key={`${att.id}_step_${idx}`}>
                                  {idx > 0 && (
                                    <span className="text-slate-300 font-mono text-[10px]">
                                      →
                                    </span>
                                  )}
                                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700">
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{
                                        backgroundColor:
                                          SPECTRUM_META[stepColor].hex,
                                      }}
                                    />
                                    <span>{SPECTRUM_META[stepColor].label}</span>
                                  </span>
                                </React.Fragment>
                              ))}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {depth !== null ? `n=${depth}` : '—'}
                          </td>
                          <td className="py-2 pl-3 pr-4 text-right font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                            {new Date(att.timestamp).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
