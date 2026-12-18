import React, { useEffect, useMemo, useState } from 'react';
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Info,
  LayoutGrid,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  ObserveSession,
  SpectrumColor,
  Student,
  TimeScope,
  UserAccount,
} from '../types/scoring';
import {
  COLOR_PERCENT_X_VALUES,
  computeMetrics,
  formatNum,
  formatPct,
  getAttemptChunkDepth,
  getExpandedStepsForAttempt,
  SPECTRUM_META,
  SPECTRUM_ORDER,
} from '../lib/metrics';
import { AnalysisChartsPanel } from './AnalysisChartsPanel';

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
  currentUserId?: string;
  isAdmin?: boolean;
  teachers?: UserAccount[];
  teacherStudentCounts?: Record<string, number>;
  selectedTeacherId?: string | 'all';
  onSelectTeacherId?: (teacherId: string | 'all') => void;
}

type HistoryFilter = 'all' | 'warm' | 'cool' | 'probed';

type OverviewMetricKey =
  | 'rfc'
  | 'percentC'
  | 'nCount'
  | 'nDepthMax'
  | 'nDepthAvg'
  | 'percentN'
  | 'percentR1Weighted'
  | 'percentR2'
  | 'percentR2Weighted'
  | 'percentBigN';

const OVERVIEW_METRICS_STORAGE_KEY = 'chunks-scoring:overview-visible-metrics';
const OVERVIEW_METRICS_VERSION_KEY =
  'chunks-scoring:overview-visible-metrics:version';
const OVERVIEW_METRICS_VERSION = '3';

const OVERVIEW_METRIC_OPTIONS: Array<{
  key: OverviewMetricKey;
  label: string;
  bold?: boolean;
  title?: string;
}> = [
  { key: 'rfc', label: 'RFC' },
  { key: 'percentC', label: '%c' },
  { key: 'nCount', label: 'Chunks Count (n_count)' },
  { key: 'nDepthMax', label: 'Max Chunks (n_depth_max)' },
  { key: 'nDepthAvg', label: 'Avg Chunks (n_depth_avg)' },
  {
    key: 'percentN',
    label: '%R1',
    title: '%R1 — (Green + Purple) / finalized',
  },
  {
    key: 'percentR1Weighted',
    label: '%R1',
    bold: true,
    title: '%R1 (weighted) — (50%×Green + 100%×Purple) / finalized',
  },
  {
    key: 'percentR2',
    label: '%R2',
    title: '%R2 — (Blue + Indigo) / (probed Yellow + Blue + Indigo)',
  },
  {
    key: 'percentR2Weighted',
    label: '%R2',
    bold: true,
    title:
      '%R2 (weighted) — (67%×Blue + 84%×Indigo) / (probed Yellow + Blue + Indigo)',
  },
  { key: 'percentBigN', label: 'n mean' },
];

const ALL_OVERVIEW_METRIC_KEYS: OverviewMetricKey[] =
  OVERVIEW_METRIC_OPTIONS.map((m) => m.key);

function insertMetricAfter(
  list: OverviewMetricKey[],
  key: OverviewMetricKey,
  anchor: OverviewMetricKey
) {
  if (list.includes(key)) return;
  const idx = list.indexOf(anchor);
  if (idx >= 0) {
    list.splice(idx + 1, 0, key);
  } else {
    list.push(key);
  }
}

function loadVisibleOverviewMetrics(): OverviewMetricKey[] {
  try {
    const raw = window.localStorage.getItem(OVERVIEW_METRICS_STORAGE_KEY);
    if (!raw) return ALL_OVERVIEW_METRIC_KEYS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return ALL_OVERVIEW_METRIC_KEYS;
    const validSet = new Set<string>(ALL_OVERVIEW_METRIC_KEYS);
    const filtered = parsed.filter((k): k is OverviewMetricKey =>
      validSet.has(String(k))
    );
    const version = window.localStorage.getItem(OVERVIEW_METRICS_VERSION_KEY);
    if (version !== '2' && version !== OVERVIEW_METRICS_VERSION) {
      insertMetricAfter(filtered, 'percentR2', 'percentN');
    }
    if (version !== OVERVIEW_METRICS_VERSION) {
      insertMetricAfter(filtered, 'percentR1Weighted', 'percentN');
      insertMetricAfter(filtered, 'percentR2Weighted', 'percentR2');
    }
    return filtered;
  } catch {
    return ALL_OVERVIEW_METRIC_KEYS;
  }
}

const WARM_COLOR_SET = new Set<SpectrumColor>(['red', 'orange', 'yellow']);
const COOL_COLOR_SET = new Set<SpectrumColor>([
  'green',
  'blue',
  'indigo',
  'purple',
]);

function toDateInputString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const MetricTooltip: React.FC<{ label: string; detail: string }> = ({
  label,
  detail,
}) => (
  <span className="relative inline-flex items-center group">
    <button
      type="button"
      aria-label={`${label} formula details`}
      title={detail}
      className="inline-flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 focus:outline-none focus:text-red-700 transition-colors"
    >
      <Info className="w-3.5 h-3.5" />
    </button>
    <span
      role="tooltip"
      className="pointer-events-none invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 transition-opacity absolute right-0 bottom-full mb-1.5 z-30 w-64 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 py-2 text-[11px] font-mono leading-snug text-slate-100 shadow-lg whitespace-pre-line text-left"
    >
      {detail}
    </span>
  </span>
);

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
  currentUserId,
  isAdmin = false,
  teachers,
  teacherStudentCounts,
  selectedTeacherId = 'all',
  onSelectTeacherId,
}) => {
  const [activeSection, setActiveSection] = useState<'overview' | 'history'>(
    'overview'
  );
  const [visibleMetrics, setVisibleMetrics] = useState<OverviewMetricKey[]>(() =>
    loadVisibleOverviewMetrics()
  );
  const [showMetricPicker, setShowMetricPicker] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');

  useEffect(() => {
    try {
      window.localStorage.setItem(
        OVERVIEW_METRICS_STORAGE_KEY,
        JSON.stringify(visibleMetrics)
      );
      window.localStorage.setItem(
        OVERVIEW_METRICS_VERSION_KEY,
        OVERVIEW_METRICS_VERSION
      );
    } catch {
      // ignore storage errors
    }
  }, [visibleMetrics]);

  const toggleOverviewMetric = (key: OverviewMetricKey) => {
    setVisibleMetrics((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const isMetricVisible = (key: OverviewMetricKey) =>
    visibleMetrics.includes(key);
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toDateInputString(d);
  });
  const [dateTo, setDateTo] = useState(() => toDateInputString(new Date()));
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Deterministic reset to Overview on mount and when teacher or student filter changes
  useEffect(() => {
    setActiveSection('overview');
  }, [selectedTeacherId, selectedStudentId]);

  const studentNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of students) map.set(s.id, s.name);
    return map;
  }, [students]);

  const teacherNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teachers ?? []) map.set(t.id, t.name);
    return map;
  }, [teachers]);

  const totalTeacherStudentsCount = useMemo(() => {
    if (teacherStudentCounts) {
      return Object.values(teacherStudentCounts).reduce((sum, n) => sum + n, 0);
    }
    return students.length;
  }, [teacherStudentCounts, students.length]);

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
      return sessionsForStudent.filter(
        (s) => s.id === effectiveSingleSessionId
      );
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
  }, [
    dateFrom,
    dateTo,
    effectiveSingleSessionId,
    sessionsForStudent,
    timeScope,
  ]);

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
    () => computeMetrics(scopedAttempts),
    [scopedAttempts]
  );

  const historyCounts = useMemo(() => {
    let warm = 0;
    let cool = 0;
    let probed = 0;
    for (const att of scopedAttempts) {
      if (WARM_COLOR_SET.has(att.effectiveColor)) warm += 1;
      if (COOL_COLOR_SET.has(att.effectiveColor)) cool += 1;
      if (att.enteredProbeFlow) probed += 1;
    }
    return {
      all: scopedAttempts.length,
      warm,
      cool,
      probed,
    };
  }, [scopedAttempts]);

  const filteredHistoryAttempts = useMemo(() => {
    if (historyFilter === 'all') return scopedAttempts;
    if (historyFilter === 'warm') {
      return scopedAttempts.filter((a) => WARM_COLOR_SET.has(a.effectiveColor));
    }
    if (historyFilter === 'cool') {
      return scopedAttempts.filter((a) => COOL_COLOR_SET.has(a.effectiveColor));
    }
    return scopedAttempts.filter((a) => a.enteredProbeFlow);
  }, [historyFilter, scopedAttempts]);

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

  const headingTitle = useMemo(() => {
    if (selectedStudentId !== 'all') {
      return `Analysis · ${studentNameById.get(selectedStudentId) ?? 'Student'}`;
    }
    if (isAdmin && selectedTeacherId && selectedTeacherId !== 'all') {
      return `Analysis · ${teacherNameById.get(selectedTeacherId) ?? 'Teacher'}`;
    }
    if (isAdmin) {
      return 'Analysis · All Teachers';
    }
    return 'Analysis · All My Students';
  }, [
    isAdmin,
    selectedStudentId,
    selectedTeacherId,
    studentNameById,
    teacherNameById,
  ]);

  const handleOpenSession = (sessionId: string) => {
    onSelectSessionId(sessionId);
    onChangeTimeScope('single');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Compact Filter Bar Panel (Always rendered, including on empty states) */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 truncate">
              {headingTitle}
            </h1>
            <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
              {scopedSessions.length}{' '}
              {scopedSessions.length === 1 ? 'session' : 'sessions'} ·{' '}
              {metrics.finalizedCount} finalized · N_total ={' '}
              {metrics.breakdown.N_total} (Warm {metrics.breakdown.warmSteps} /
              Cool {metrics.breakdown.coolSteps})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isAdmin && teachers && onSelectTeacherId && (
              <>
                <label className="sr-only" htmlFor="analysis-teacher-select">
                  Filter by teacher
                </label>
                <select
                  id="analysis-teacher-select"
                  aria-label="Filter by teacher"
                  value={selectedTeacherId}
                  onChange={(e) => onSelectTeacherId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700 max-w-[220px]"
                >
                  <option value="all">
                    All Teachers ({totalTeacherStudentsCount})
                  </option>
                  {teachers.map((t) => {
                    const count = teacherStudentCounts?.[t.id] ?? 0;
                    const inactiveSuffix =
                      t.status === 'inactive' ? ' (Inactive)' : '';
                    return (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.username}){inactiveSuffix} ({count})
                      </option>
                    );
                  })}
                </select>
              </>
            )}

            <label className="sr-only" htmlFor="analysis-student-select">
              Select Student
            </label>
            <select
              id="analysis-student-select"
              value={selectedStudentId}
              onChange={(e) => onSelectStudentId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
            >
              <option value="all">
                {isAdmin
                  ? `All Students (${students.length})`
                  : `All My Students (${students.length})`}
              </option>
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
                Adjust the teacher, student, or time scope filter, or record a
                new Live Session to generate telemetry.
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
            {/* Overview vs Attempt History Section Switcher */}
            <nav
              aria-label="Analysis sections"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 shadow-sm"
            >
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={activeSection === 'overview'}
                  onClick={() => setActiveSection('overview')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeSection === 'overview'
                      ? 'bg-red-50 text-red-800 border border-red-200/80'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span>Overview</span>
                </button>
                <button
                  type="button"
                  aria-pressed={activeSection === 'history'}
                  onClick={() => setActiveSection('history')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeSection === 'history'
                      ? 'bg-red-50 text-red-800 border border-red-200/80'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  <span>Attempt History</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                      activeSection === 'history'
                        ? 'bg-red-100 text-red-800'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {scopedAttempts.length}
                  </span>
                </button>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {activeSection === 'overview'
                  ? 'Metrics, spectrum charts & session summary'
                  : 'Question-level step log'}
              </span>
            </nav>

            {activeSection === 'overview' ? (
              <>
                {/* Dynamic Metrics Visibility Bar */}
                <div className="rounded-xl border border-slate-200/80 bg-white px-3 py-2 shadow-sm space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={showMetricPicker}
                      onClick={() => setShowMetricPicker((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-red-800 transition-colors"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                      <span>Overview Metrics</span>
                      <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                        ({visibleMetrics.length}/{ALL_OVERVIEW_METRIC_KEYS.length})
                      </span>
                    </button>
                    <div className="flex items-center gap-2">
                      {visibleMetrics.length < ALL_OVERVIEW_METRIC_KEYS.length && (
                        <button
                          type="button"
                          onClick={() => setVisibleMetrics(ALL_OVERVIEW_METRIC_KEYS)}
                          className="text-[11px] font-semibold text-red-700 hover:text-red-800 transition-colors"
                        >
                          Show all
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowMetricPicker((v) => !v)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                      >
                        {showMetricPicker ? 'Hide controls' : 'Show / Hide metrics'}
                      </button>
                    </div>
                  </div>

                  {showMetricPicker && (
                    <div
                      role="group"
                      aria-label="Toggle overview metrics visibility"
                      className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100"
                    >
                      {OVERVIEW_METRIC_OPTIONS.map((opt) => {
                        const active = isMetricVisible(opt.key);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            aria-pressed={active}
                            aria-label={opt.title ?? opt.label}
                            title={opt.title}
                            onClick={() => toggleOverviewMetric(opt.key)}
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                              opt.bold ? 'font-extrabold' : 'font-semibold'
                            } ${
                              active
                                ? 'border-red-200 bg-red-50 text-red-800'
                                : 'border-slate-200 bg-slate-50 text-slate-400 hover:text-slate-700'
                            }`}
                          >
                            {active ? (
                              <Eye className="h-3 w-3 shrink-0" />
                            ) : (
                              <EyeOff className="h-3 w-3 shrink-0" />
                            )}
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Dynamic KPI Grid (5 per row on desktop) */}
                {visibleMetrics.length > 0 ? (
                <section
                  aria-label="Key Performance Metrics"
                  className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
                >
                  {/* 1. RFC (%) */}
                  {isMetricVisible('rfc') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">RFC</span>
                      <MetricTooltip
                        label="RFC"
                        detail={`Lower is better\nWarm / N_total: ${metrics.breakdown.warmSteps} / ${metrics.breakdown.N_total} steps`}
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatPct(metrics.rfc)}
                    </div>
                  </div>
                  )}

                  {/* 2. %c */}
                  {isMetricVisible('percentC') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">%c</span>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        {percentCBandMeta && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-700">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: percentCBandMeta.hex }}
                            />
                            <span>{percentCBandMeta.label}</span>
                          </span>
                        )}
                        <MetricTooltip
                          label="%c"
                          detail={`Avg %x — Weighted mean over N_total (${metrics.breakdown.N_total} steps)`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {metrics.percentC !== null
                        ? `${metrics.percentC.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  )}

                  {/* 3. Chunks Count (n_count) */}
                  {isMetricVisible('nCount') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">
                        Chunks Count
                      </span>
                      <MetricTooltip
                        label="Chunks Count (n_count)"
                        detail="n_count — Probed attempts entered"
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {metrics.nCount ?? '—'}
                    </div>
                  </div>
                  )}

                  {/* 4. Max Chunks (n_depth_max) */}
                  {isMetricVisible('nDepthMax') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">
                        Max Chunks
                      </span>
                      <MetricTooltip
                        label="Max Chunks (n_depth_max)"
                        detail="n_depth_max — Peak max(1, probeEvents + 1)"
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {metrics.nDepthMax ?? '—'}
                    </div>
                  </div>
                  )}

                  {/* 5. Avg Chunks (n_depth_avg) */}
                  {isMetricVisible('nDepthAvg') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">
                        Avg Chunks
                      </span>
                      <MetricTooltip
                        label="Avg Chunks (n_depth_avg)"
                        detail="n_depth_avg — Mean depth across probed attempts"
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatNum(metrics.nDepthAvg, 2)}
                    </div>
                  </div>
                  )}

                  {/* 6. %R1 = (Green + Purple) / finalized */}
                  {isMetricVisible('percentN') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">%R1</span>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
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
                        <MetricTooltip
                          label="%R1"
                          detail={`(Green + Purple) / finalized\n(${metrics.breakdown.byColor.green} G + ${metrics.breakdown.byColor.purple} P) / ${metrics.finalizedCount}`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatPct(metrics.percentN)}
                    </div>
                  </div>
                  )}

                  {/* 6b. Bold %R1 (weighted) = (50%×Green + 100%×Purple) / finalized */}
                  {isMetricVisible('percentR1Weighted') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <strong className="font-extrabold text-slate-900 truncate">%R1</strong>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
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
                        <MetricTooltip
                          label="%R1 (weighted)"
                          detail={`Weighted %R1: (${COLOR_PERCENT_X_VALUES.green}%×G + ${COLOR_PERCENT_X_VALUES.purple}%×P) / finalized\n(${COLOR_PERCENT_X_VALUES.green}×${metrics.breakdown.byColor.green} + ${COLOR_PERCENT_X_VALUES.purple}×${metrics.breakdown.byColor.purple}) / ${metrics.finalizedCount}\nScale: G=${COLOR_PERCENT_X_VALUES.green}%, P=${COLOR_PERCENT_X_VALUES.purple}%`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {metrics.percentR1Weighted !== null
                        ? `${metrics.percentR1Weighted.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  )}

                  {/* 7. %R2 = (Blue + Indigo) / (probed Yellow + Blue + Indigo) */}
                  {isMetricVisible('percentR2') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">%R2</span>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SPECTRUM_META.blue.hex }}
                          />
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SPECTRUM_META.indigo.hex }}
                          />
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SPECTRUM_META.yellow.hex }}
                          />
                        </span>
                        <MetricTooltip
                          label="%R2"
                          detail={`(Blue + Indigo) / (probed Yellow + Blue + Indigo)\n(${metrics.breakdown.byColor.blue} B + ${metrics.breakdown.byColor.indigo} I) / (${metrics.probeOutcomeYellowCount} Y + ${metrics.breakdown.byColor.blue} B + ${metrics.breakdown.byColor.indigo} I)`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatPct(metrics.percentR2)}
                    </div>
                  </div>
                  )}

                  {/* 7b. Bold %R2 (weighted) = (67%×Blue + 84%×Indigo) / (probed Yellow + Blue + Indigo) */}
                  {isMetricVisible('percentR2Weighted') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <strong className="font-extrabold text-slate-900 truncate">%R2</strong>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        <span className="inline-flex items-center gap-1">
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SPECTRUM_META.blue.hex }}
                          />
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SPECTRUM_META.indigo.hex }}
                          />
                          <span
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: SPECTRUM_META.yellow.hex }}
                          />
                        </span>
                        <MetricTooltip
                          label="%R2 (weighted)"
                          detail={`Weighted %R2: (${COLOR_PERCENT_X_VALUES.blue}%×B + ${COLOR_PERCENT_X_VALUES.indigo}%×I) / (probed Y + B + I)\n(${COLOR_PERCENT_X_VALUES.blue}×${metrics.breakdown.byColor.blue} + ${COLOR_PERCENT_X_VALUES.indigo}×${metrics.breakdown.byColor.indigo}) / (${metrics.probeOutcomeYellowCount} + ${metrics.breakdown.byColor.blue} + ${metrics.breakdown.byColor.indigo})\nScale: B=${COLOR_PERCENT_X_VALUES.blue}%, I=${COLOR_PERCENT_X_VALUES.indigo}%`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {metrics.percentR2Weighted !== null
                        ? `${metrics.percentR2Weighted.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  )}

                  {/* 8. n mean = sum(n depth) / (probed + purple) */}
                  {isMetricVisible('percentBigN') && (
                  <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 truncate">n mean</span>
                      <MetricTooltip
                        label="n mean"
                        detail={`Decimal ratio\nΣn depth / (${metrics.nCount ?? 0} n + ${metrics.breakdown.byColor.purple} P)`}
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatNum(metrics.percentBigN, 2)}
                    </div>
                  </div>
                  )}
                </section>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 px-4 py-5 text-center text-xs text-slate-500">
                    All KPI cards are hidden. Click{' '}
                    <button
                      type="button"
                      onClick={() => setVisibleMetrics(ALL_OVERVIEW_METRIC_KEYS)}
                      className="font-semibold text-red-700 underline hover:text-red-800"
                    >
                      Show all
                    </button>{' '}
                    to restore metrics.
                  </div>
                )}

                {/* Overview Color Mix: 7-Color Spectrum Distribution + Spectrum Donut */}
                <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                  {/* Horizontal Spectrum Bar */}
                  <div className="lg:col-span-7 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col min-w-0">
                    <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        7-Color Spectrum Distribution
                      </h2>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        Primary {metrics.breakdown.primaryRecords} + Probe{' '}
                        {metrics.breakdown.probeRecords} ={' '}
                        {metrics.breakdown.N_total}
                      </span>
                    </div>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                      <div className="h-7 w-full rounded-lg overflow-hidden flex bg-slate-100 border border-slate-200">
                        {SPECTRUM_ORDER.map((color) => {
                          const count = metrics.breakdown.byColor[color];
                          if (count === 0 || metrics.breakdown.N_total === 0) {
                            return null;
                          }
                          const pct =
                            (count / metrics.breakdown.N_total) * 100;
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

                      <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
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
                              className="rounded-lg border border-slate-200/80 p-2 bg-slate-50/60 min-w-0"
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

                  {/* Spectrum Donut */}
                  <div className="lg:col-span-5 rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden flex flex-col min-w-0">
                    <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        Spectrum Donut
                      </h2>
                      <span className="text-[11px] text-slate-400">
                        Step share
                      </span>
                    </div>

                    <div className="relative h-52 w-full p-2 min-w-0">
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
                            isAnimationActive={false}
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
                                  ? (
                                      (num / metrics.breakdown.N_total) *
                                      100
                                    ).toFixed(1)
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
                        <span className="text-[11px] text-slate-500">
                          N_total
                        </span>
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
                      {probeOutcomeTotal}{' '}
                      {probeOutcomeTotal === 1
                        ? 'probed question'
                        : 'probed questions'}
                    </span>
                  </div>

                  {probeOutcomeTotal === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      No Green probe attempts finalized in this scope yet.
                    </div>
                  ) : (
                    <div className="p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                      <div className="md:col-span-7 space-y-3 min-w-0">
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
                                style={{
                                  backgroundColor: SPECTRUM_META.indigo.hex,
                                }}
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
                                style={{
                                  backgroundColor: SPECTRUM_META.yellow.hex,
                                }}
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

                      <div className="md:col-span-5 relative h-44 w-full min-w-0">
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
                              isAnimationActive={false}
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
                                    ? ((num / probeOutcomeTotal) * 100).toFixed(
                                        1
                                      )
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
                          <span className="text-[10px] text-slate-500">
                            Probed
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                {/* Restored Chunks-LMS Interactive Charts Workbench */}
                <AnalysisChartsPanel
                  sessions={scopedSessions}
                  students={students}
                  selectedStudentId={selectedStudentId}
                  timeScope={timeScope}
                  selectedSessionId={effectiveSingleSessionId}
                />

                {/* By-Session Summary Table */}
                <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                  <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold text-slate-900">
                      By-Session Summary
                    </h2>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {sessionsForStudent.length}{' '}
                      {sessionsForStudent.length === 1 ? 'session' : 'sessions'}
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
                          <th className="py-2 pl-2 pr-4 text-right w-[13%]">
                            Actions
                          </th>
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
                          const sm = computeMetrics(sAttempts);
                          const sBand = sm.percentCBand
                            ? SPECTRUM_META[sm.percentCBand]
                            : null;
                          const isCurrentSingle =
                            timeScope === 'single' &&
                            effectiveSingleSessionId === s.id;
                          const studentNames = s.studentIds
                            .map((id) => studentNameById.get(id) ?? 'Student')
                            .join(', ');
                          const canDelete =
                            !currentUserId || s.teacherId === currentUserId;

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
                                {new Date(s.startedAt).toLocaleDateString(
                                  'en-US',
                                  {
                                    month: 'short',
                                    day: 'numeric',
                                  }
                                )}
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
                                {formatPct(sm.rfc)}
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
                                      {deletingSessionId === s.id
                                        ? 'Deleting...'
                                        : 'Delete'}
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
                                    {canDelete && (
                                      <button
                                        type="button"
                                        aria-label={`Delete ${s.title}`}
                                        onClick={() =>
                                          setConfirmDeleteId(s.id)
                                        }
                                        className="p-1 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-md transition-colors"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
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
              </>
            ) : (
              /* On-Demand Attempt History Detail View */
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveSection('overview')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900 transition-colors"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Back to Overview</span>
                  </button>
                </div>

                <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                  <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-sm font-semibold text-slate-900">
                        Attempt History
                      </h2>
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {filteredHistoryAttempts.length}{' '}
                        {filteredHistoryAttempts.length === 1
                          ? 'record'
                          : 'records'}
                      </span>
                    </div>

                    <div
                      role="group"
                      aria-label="Attempt history color filter"
                      className="inline-flex flex-wrap items-center gap-1"
                    >
                      {(
                        [
                          { id: 'all', label: `All (${historyCounts.all})` },
                          { id: 'warm', label: `Warm (${historyCounts.warm})` },
                          { id: 'cool', label: `Cool (${historyCounts.cool})` },
                          {
                            id: 'probed',
                            label: `Probed Only (${historyCounts.probed})`,
                          },
                        ] as const
                      ).map((pill) => (
                        <button
                          key={pill.id}
                          type="button"
                          aria-pressed={historyFilter === pill.id}
                          onClick={() => setHistoryFilter(pill.id)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                            historyFilter === pill.id
                              ? 'border-red-200 bg-red-50 text-red-800'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          {pill.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredHistoryAttempts.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                      No attempts match the selected filter.
                    </div>
                  ) : (
                    <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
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
                            <th className="py-2 pl-3 pr-4 text-right">
                              Timestamp
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {filteredHistoryAttempts.map((att) => {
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
                                      <React.Fragment
                                        key={`${att.id}_step_${idx}`}
                                      >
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
                                          <span>
                                            {SPECTRUM_META[stepColor].label}
                                          </span>
                                        </span>
                                      </React.Fragment>
                                    ))}
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                  {depth !== null ? `n=${depth}` : '—'}
                                </td>
                                <td className="py-2 pl-3 pr-4 text-right font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                  {new Date(att.timestamp).toLocaleString(
                                    'en-US',
                                    {
                                      month: 'short',
                                      day: 'numeric',
                                      hour: '2-digit',
                                      minute: '2-digit',
                                      second: '2-digit',
                                    }
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
