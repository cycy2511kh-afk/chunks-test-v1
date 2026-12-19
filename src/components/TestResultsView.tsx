import React, { useEffect, useMemo, useState } from 'react';
import {
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import {
  ArrowUpRight,
  ClipboardCheck,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  Info,
  Layers,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  Attempt,
  ObserveSession,
  Student,
  TestLevelSpec,
  TestModuleKey,
  TestSetId,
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
import { isTestResultSession } from '../lib/session-scope';
import {
  BLUE_SPEED_DEFAULT,
  TEST_LEVELS_24,
} from '../lib/test-catalog-preview';
import { AnalysisChartsPanel } from './AnalysisChartsPanel';

interface TestResultsViewProps {
  students: Student[];
  sessions: ObserveSession[];
  selectedStudentId: string | 'all';
  onSelectStudentId: (id: string | 'all') => void;
  selectedModuleFilter: 'all' | TestModuleKey;
  onChangeModuleFilter: (moduleKey: 'all' | TestModuleKey) => void;
  selectedSetFilter: 'all' | TestSetId;
  onChangeSetFilter: (setId: 'all' | TestSetId) => void;
  selectedSessionId: string;
  onSelectSessionId: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<void> | void;
  onNavigateToTest?: (moduleKey: TestModuleKey) => void;
  onNavigateToLive: () => void;
  currentUserId?: string;
  isAdmin?: boolean;
  teachers?: UserAccount[];
  teacherStudentCounts?: Record<string, number>;
  selectedTeacherId?: string | 'all';
  onSelectTeacherId?: (teacherId: string | 'all') => void;
  canAccessModule?: (moduleKey: TestModuleKey) => boolean;
}

const MODULE_META: Record<
  TestModuleKey,
  { label: string; shortLabel: string; dotClass: string; badgeClass: string }
> = {
  green_test: {
    label: 'Green Test',
    shortLabel: 'Green',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  red_test: {
    label: 'Red Test',
    shortLabel: 'Red',
    dotClass: 'bg-red-500',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
  },
  blue_test: {
    label: 'Blue Test',
    shortLabel: 'Blue',
    dotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200',
  },
};

const DIMENSION_ORDER = ['0D', '1D', '2D', '3D', '4D', '5D', '6D', '7D'] as const;

const LEVELS_BY_DIMENSION: Array<{
  dimension: (typeof DIMENSION_ORDER)[number];
  mode: number;
  language: 'en' | 'vi';
  levels: TestLevelSpec[];
}> = DIMENSION_ORDER.map((dim) => {
  const levels = TEST_LEVELS_24.filter((spec) => spec.dimension === dim);
  return {
    dimension: dim,
    mode: levels[0]?.mode ?? 1,
    language: levels[0]?.language ?? 'en',
    levels,
  };
});

type TestResultsMetricKey =
  | 'testPackage'
  | 'completed'
  | 'rfc'
  | 'percentC'
  | 'nDepthMax'
  | 'percentN'
  | 'percentR1Weighted'
  | 'percentR2'
  | 'percentR2Weighted'
  | 'percentBigN';

const TEST_RESULTS_METRICS_STORAGE_KEY =
  'chunks-scoring:test-results-visible-metrics';

const TEST_RESULTS_METRIC_OPTIONS: Array<{
  key: TestResultsMetricKey;
  label: string;
  bold?: boolean;
  title?: string;
}> = [
  { key: 'testPackage', label: 'Test Package' },
  { key: 'completed', label: 'Completed' },
  { key: 'rfc', label: 'RFC' },
  { key: 'percentC', label: '%c' },
  { key: 'nDepthMax', label: 'Max n' },
  {
    key: 'percentN',
    label: '%R1',
    title: '%R1 — (Green + Purple) / challenges',
  },
  {
    key: 'percentR1Weighted',
    label: '%R1',
    bold: true,
    title: '%R1 (weighted) — (50%×Green + 100%×Purple) / challenges',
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

const ALL_TEST_RESULTS_METRIC_KEYS: TestResultsMetricKey[] =
  TEST_RESULTS_METRIC_OPTIONS.map((m) => m.key);

function loadVisibleTestResultsMetrics(): TestResultsMetricKey[] {
  try {
    const raw = window.localStorage.getItem(TEST_RESULTS_METRICS_STORAGE_KEY);
    if (!raw) return ALL_TEST_RESULTS_METRIC_KEYS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return ALL_TEST_RESULTS_METRIC_KEYS;
    const validSet = new Set<string>(ALL_TEST_RESULTS_METRIC_KEYS);
    return parsed.filter((k): k is TestResultsMetricKey =>
      validSet.has(String(k))
    );
  } catch {
    return ALL_TEST_RESULTS_METRIC_KEYS;
  }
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

export const TestResultsView: React.FC<TestResultsViewProps> = ({
  students,
  sessions,
  selectedStudentId,
  onSelectStudentId,
  selectedModuleFilter,
  onChangeModuleFilter,
  selectedSetFilter,
  onChangeSetFilter,
  selectedSessionId,
  onSelectSessionId,
  onDeleteSession,
  onNavigateToTest,
  onNavigateToLive,
  currentUserId,
  isAdmin = false,
  teachers,
  teacherStudentCounts,
  selectedTeacherId = 'all',
  onSelectTeacherId,
  canAccessModule,
}) => {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(
    null
  );
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [chartScope, setChartScope] = useState<'selected' | 'all'>('selected');
  const [visibleMetrics, setVisibleMetrics] = useState<TestResultsMetricKey[]>(
    () => loadVisibleTestResultsMetrics()
  );
  const [showMetricPicker, setShowMetricPicker] = useState(false);
  const [showResultMatrix, setShowResultMatrix] = useState(true);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        TEST_RESULTS_METRICS_STORAGE_KEY,
        JSON.stringify(visibleMetrics)
      );
    } catch {
      // ignore storage errors
    }
  }, [visibleMetrics]);

  const toggleMetricVisibility = (key: TestResultsMetricKey) => {
    setVisibleMetrics((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const isMetricVisible = (key: TestResultsMetricKey) =>
    visibleMetrics.includes(key);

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

  const sortedTestSessionsDesc = useMemo(
    () =>
      [...sessions]
        .filter(isTestResultSession)
        .sort(
          (a, b) =>
            new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
        ),
    [sessions]
  );

  const filteredSessions = useMemo(() => {
    return sortedTestSessionsDesc.filter((s) => {
      if (
        selectedStudentId !== 'all' &&
        !s.studentIds.includes(selectedStudentId) &&
        !s.attempts.some((a) => a.studentId === selectedStudentId)
      ) {
        return false;
      }
      if (
        selectedModuleFilter !== 'all' &&
        s.moduleKey !== selectedModuleFilter
      ) {
        return false;
      }
      if (selectedSetFilter !== 'all' && s.setId !== selectedSetFilter) {
        return false;
      }
      return true;
    });
  }, [
    selectedModuleFilter,
    selectedSetFilter,
    selectedStudentId,
    sortedTestSessionsDesc,
  ]);

  const selectedSession = useMemo(() => {
    if (filteredSessions.length === 0) return null;
    return (
      filteredSessions.find((s) => s.id === selectedSessionId) ??
      filteredSessions[0]
    );
  }, [filteredSessions, selectedSessionId]);

  const selectedAttempts = useMemo(() => {
    if (!selectedSession) return [];
    return selectedSession.attempts.filter(
      (a) =>
        a.status === 'finalized' &&
        (selectedStudentId === 'all' || a.studentId === selectedStudentId)
    );
  }, [selectedSession, selectedStudentId]);

  const selectedMetrics = useMemo(
    () => computeMetrics(selectedAttempts),
    [selectedAttempts]
  );

  const chartSessions = useMemo(() => {
    if (chartScope === 'all') return filteredSessions;
    return selectedSession ? [selectedSession] : [];
  }, [chartScope, filteredSessions, selectedSession]);

  const chartAttempts = useMemo(() => {
    return chartSessions.flatMap((s) =>
      s.attempts.filter(
        (a) =>
          a.status === 'finalized' &&
          (selectedStudentId === 'all' || a.studentId === selectedStudentId)
      )
    );
  }, [chartSessions, selectedStudentId]);

  const chartMetrics = useMemo(
    () =>
      chartScope === 'selected' ? selectedMetrics : computeMetrics(chartAttempts),
    [chartAttempts, chartScope, selectedMetrics]
  );

  const donutData = useMemo(
    () =>
      SPECTRUM_ORDER.map((color) => ({
        color,
        name: SPECTRUM_META[color].label,
        value: chartMetrics.breakdown.byColor[color],
        hex: SPECTRUM_META[color].hex,
        percent: SPECTRUM_META[color].percent,
      })).filter((d) => d.value > 0),
    [chartMetrics.breakdown.byColor]
  );

  const probeOutcomeTotal =
    chartMetrics.probeOutcomeIndigoCount + chartMetrics.probeOutcomeYellowCount;

  const probeOutcomeData = useMemo(
    () =>
      [
        {
          color: 'indigo' as const,
          name: 'Indigo (Done)',
          value: chartMetrics.probeOutcomeIndigoCount,
          hex: SPECTRUM_META.indigo.hex,
        },
        {
          color: 'yellow' as const,
          name: 'Yellow (Fail)',
          value: chartMetrics.probeOutcomeYellowCount,
          hex: SPECTRUM_META.yellow.hex,
        },
      ].filter((d) => d.value > 0),
    [
      chartMetrics.probeOutcomeIndigoCount,
      chartMetrics.probeOutcomeYellowCount,
    ]
  );

  const attemptByLevel = useMemo(() => {
    const map = new Map<number, Attempt>();
    const ordered = [...selectedAttempts].sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );
    for (const att of ordered) {
      map.set(att.questionNumber, att);
    }
    return map;
  }, [selectedAttempts]);

  const completedLevelsCount = attemptByLevel.size;

  const headingTitle = useMemo(() => {
    if (selectedStudentId !== 'all') {
      return `Test Results · ${studentNameById.get(selectedStudentId) ?? 'Student'}`;
    }
    if (isAdmin && selectedTeacherId && selectedTeacherId !== 'all') {
      return `Test Results · ${teacherNameById.get(selectedTeacherId) ?? 'Teacher'}`;
    }
    if (isAdmin) {
      return 'Test Results · All Teachers';
    }
    return 'Test Results · All My Students';
  }, [
    isAdmin,
    selectedStudentId,
    selectedTeacherId,
    studentNameById,
    teacherNameById,
  ]);

  const selectedBandMeta = selectedMetrics.percentCBand
    ? SPECTRUM_META[selectedMetrics.percentCBand]
    : null;

  const selectedModuleMeta = selectedSession?.moduleKey
    ? MODULE_META[selectedSession.moduleKey]
    : null;

  const selectedSpeed = selectedSession
    ? selectedSession.playbackSpeed ??
      (selectedSession.moduleKey === 'blue_test' ? BLUE_SPEED_DEFAULT : 1.0)
    : 1.0;

  const accessibleQuickModule = useMemo(() => {
    if (!onNavigateToTest) return null;
    for (const key of ['green_test', 'red_test', 'blue_test'] as const) {
      if (!canAccessModule || canAccessModule(key)) return key;
    }
    return null;
  }, [canAccessModule, onNavigateToTest]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50/70">
      <div className="max-w-6xl mx-auto space-y-4 px-4 sm:px-5 py-5">
        {/* Minimalist Filter Header */}
        <section className="rounded-xl border border-slate-200/70 bg-white px-4 py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-semibold tracking-tight text-slate-900 truncate">
              {headingTitle}
            </h1>
            <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
              {filteredSessions.length}{' '}
              {filteredSessions.length === 1 ? 'run' : 'runs'}
              {selectedSession
                ? ` · ${selectedSession.title} · ${completedLevelsCount}/24 levels`
                : ' · 0D–7D diagnostic results'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {isAdmin && teachers && onSelectTeacherId && (
              <>
                <label className="sr-only" htmlFor="results-teacher-select">
                  Filter by teacher
                </label>
                <select
                  id="results-teacher-select"
                  aria-label="Filter by teacher"
                  value={selectedTeacherId}
                  onChange={(e) => onSelectTeacherId(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium bg-slate-50/80 border border-slate-200/80 rounded-lg text-slate-800 hover:bg-slate-100/70 focus:outline-none focus:bg-white focus:border-red-700 max-w-[200px] transition-colors"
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

            <label className="sr-only" htmlFor="results-student-select">
              Select Student
            </label>
            <select
              id="results-student-select"
              aria-label="Select Student"
              value={selectedStudentId}
              onChange={(e) => onSelectStudentId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50/80 border border-slate-200/80 rounded-lg text-slate-800 hover:bg-slate-100/70 focus:outline-none focus:bg-white focus:border-red-700 transition-colors"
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

            <label className="sr-only" htmlFor="results-module-select">
              Filter by test module
            </label>
            <select
              id="results-module-select"
              aria-label="Filter by test module"
              value={selectedModuleFilter}
              onChange={(e) =>
                onChangeModuleFilter(e.target.value as 'all' | TestModuleKey)
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50/80 border border-slate-200/80 rounded-lg text-slate-800 hover:bg-slate-100/70 focus:outline-none focus:bg-white focus:border-red-700 transition-colors"
            >
              <option value="all">All Tests</option>
              <option value="green_test">Green Test</option>
              <option value="red_test">Red Test</option>
              <option value="blue_test">Blue Test</option>
            </select>

            <label className="sr-only" htmlFor="results-set-select">
              Filter by test set
            </label>
            <select
              id="results-set-select"
              aria-label="Filter by test set"
              value={selectedSetFilter}
              onChange={(e) =>
                onChangeSetFilter(e.target.value as 'all' | TestSetId)
              }
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50/80 border border-slate-200/80 rounded-lg text-slate-800 hover:bg-slate-100/70 focus:outline-none focus:bg-white focus:border-red-700 transition-colors"
            >
              <option value="all">All Sets</option>
              <option value="Set 1">Set 1</option>
              <option value="Set 2">Set 2</option>
              <option value="Set 3">Set 3</option>
            </select>

            <label className="sr-only" htmlFor="results-session-select">
              Select test run
            </label>
            <select
              id="results-session-select"
              aria-label="Select test run"
              value={selectedSession?.id ?? ''}
              onChange={(e) => onSelectSessionId(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50/80 border border-slate-200/80 rounded-lg text-slate-800 hover:bg-slate-100/70 focus:outline-none focus:bg-white focus:border-red-700 max-w-[220px] transition-colors"
            >
              {filteredSessions.length === 0 ? (
                <option value="">No test runs</option>
              ) : (
                filteredSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({new Date(s.startedAt).toLocaleDateString()})
                  </option>
                ))
              )}
            </select>
          </div>
        </section>

        {!selectedSession ? (
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-10 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-red-50 text-red-700 mx-auto flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h2 className="font-display text-base font-semibold text-slate-900">
                No saved test results in this filter
              </h2>
              <p className="text-xs text-slate-500">
                Adjust the student, module, or set filter, or run a Green, Red,
                or Blue diagnostic test to inspect 0D–7D results here.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {accessibleQuickModule && onNavigateToTest ? (
                <button
                  type="button"
                  onClick={() => onNavigateToTest(accessibleQuickModule)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-xl transition-colors"
                >
                  <span>Open {MODULE_META[accessibleQuickModule].label}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onNavigateToLive}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-xl transition-colors"
                >
                  <span>Go to Live Session</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </section>
        ) : (
          <>
            {/* Minimalist Metrics Visibility Bar */}
            <div className="rounded-xl border border-slate-200/70 bg-white px-3.5 py-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={showMetricPicker}
                  onClick={() => setShowMetricPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-red-800 transition-colors"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
                  <span>Overview Metrics</span>
                  <span className="font-mono text-[11px] font-medium text-slate-400 tabular-nums">
                    ({visibleMetrics.length}/{ALL_TEST_RESULTS_METRIC_KEYS.length})
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  {visibleMetrics.length <
                    ALL_TEST_RESULTS_METRIC_KEYS.length && (
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleMetrics(ALL_TEST_RESULTS_METRIC_KEYS)
                      }
                      className="text-[11px] font-semibold text-red-700 hover:text-red-800 transition-colors"
                    >
                      Show all
                    </button>
                  )}
                  {visibleMetrics.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVisibleMetrics([])}
                      className="text-[11px] font-medium text-slate-400 hover:text-slate-700 transition-colors"
                    >
                      Hide all
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="test-results-metrics-toggle"
                    onClick={() => setShowMetricPicker((v) => !v)}
                    className="rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                  >
                    {showMetricPicker ? 'Hide controls' : 'Show / Hide metrics'}
                  </button>
                </div>
              </div>

              {showMetricPicker && (
                <div
                  role="group"
                  aria-label="Toggle test results metrics visibility"
                  className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100"
                >
                  {TEST_RESULTS_METRIC_OPTIONS.map((opt) => {
                    const active = isMetricVisible(opt.key);
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        aria-pressed={active}
                        aria-label={opt.title ?? opt.label}
                        title={opt.title}
                        onClick={() => toggleMetricVisibility(opt.key)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                          opt.bold ? 'font-extrabold' : 'font-semibold'
                        } ${
                          active
                            ? 'border-red-200 bg-red-50/80 text-red-800'
                            : 'border-slate-200/80 bg-slate-50/60 text-slate-400 hover:text-slate-700'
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

            {/* Selected Run Summary Cards */}
            {visibleMetrics.length > 0 ? (
              <section
                aria-label="Selected Test Run Summary"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5"
              >
                {/* 1. Module / Set / Speed Badge Card */}
                {isMetricVisible('testPackage') && (
                  <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200/70 bg-white p-3.5 flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-600">
                        Test Package
                      </span>
                      <Layers className="w-3.5 h-3.5 text-slate-300" />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedModuleMeta && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${selectedModuleMeta.badgeClass}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${selectedModuleMeta.dotClass}`}
                          />
                          <span>{selectedModuleMeta.label}</span>
                        </span>
                      )}
                      <span className="font-mono text-[11px] font-medium text-slate-600">
                        {selectedSession.setId ?? 'Set 1'}
                      </span>
                      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-slate-400">
                        <Gauge className="w-3 h-3" />
                        <span>{selectedSpeed.toFixed(1)}x</span>
                      </span>
                    </div>
                  </div>
                )}

                {/* 2. Completed X/24 */}
                {isMetricVisible('completed') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="text-xs font-medium text-slate-500">
                      Completed
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {completedLevelsCount}
                      <span className="text-sm font-medium text-slate-400">
                        /24
                      </span>
                    </div>
                  </div>
                )}

                {/* 3. RFC */}
                {isMetricVisible('rfc') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-500 truncate">
                        RFC
                      </span>
                      <MetricTooltip
                        label="RFC"
                        detail={`Lower is better\nWarm / Bell number: ${selectedMetrics.breakdown.warmSteps} / ${selectedMetrics.breakdown.N_total} steps`}
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatPct(selectedMetrics.rfc)}
                    </div>
                  </div>
                )}

                {/* 4. %c */}
                {isMetricVisible('percentC') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs">
                      <span className="font-medium text-slate-500">%c</span>
                      <div className="inline-flex items-center gap-1.5 shrink-0">
                        {selectedBandMeta && (
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-600">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: selectedBandMeta.hex }}
                            />
                            <span>{selectedBandMeta.label}</span>
                          </span>
                        )}
                        <MetricTooltip
                          label="%c"
                          detail={`Avg %x — Weighted mean over Bell number (${selectedMetrics.breakdown.N_total} steps)`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {selectedMetrics.percentC !== null
                        ? `${selectedMetrics.percentC.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                )}

                {/* 5. Max n */}
                {isMetricVisible('nDepthMax') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-500 truncate">
                        Max n
                      </span>
                      <MetricTooltip
                        label="Max Chunks (n_depth_max)"
                        detail={`Peak max(1, probeEvents + 1)\nChunks Count: ${selectedMetrics.nCount ?? '—'} · Avg Chunks: ${formatNum(selectedMetrics.nDepthAvg, 2)}`}
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {selectedMetrics.nDepthMax ?? '—'}
                    </div>
                  </div>
                )}

                {/* 6. %R1 = (Green + Purple) / finalized */}
                {isMetricVisible('percentN') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-500 truncate">
                        %R1
                      </span>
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
                          detail={`(Green + Purple) / challenges\n(${selectedMetrics.breakdown.byColor.green} G + ${selectedMetrics.breakdown.byColor.purple} P) / ${selectedMetrics.finalizedCount}`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatPct(selectedMetrics.percentN)}
                    </div>
                  </div>
                )}

                {/* 7. Bold %R1 (weighted) */}
                {isMetricVisible('percentR1Weighted') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <strong className="font-extrabold text-slate-900 truncate">
                        %R1
                      </strong>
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
                          detail={`Weighted %R1: (${COLOR_PERCENT_X_VALUES.green}%×G + ${COLOR_PERCENT_X_VALUES.purple}%×P) / challenges\n(${COLOR_PERCENT_X_VALUES.green}×${selectedMetrics.breakdown.byColor.green} + ${COLOR_PERCENT_X_VALUES.purple}×${selectedMetrics.breakdown.byColor.purple}) / ${selectedMetrics.finalizedCount}\nScale: G=${COLOR_PERCENT_X_VALUES.green}%, P=${COLOR_PERCENT_X_VALUES.purple}%`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {selectedMetrics.percentR1Weighted !== null
                        ? `${selectedMetrics.percentR1Weighted.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                )}

                {/* 8. %R2 */}
                {isMetricVisible('percentR2') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-500 truncate">
                        %R2
                      </span>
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
                          detail={`(Blue + Indigo) / (probed Yellow + Blue + Indigo)\n(${selectedMetrics.breakdown.byColor.blue} B + ${selectedMetrics.breakdown.byColor.indigo} I) / (${selectedMetrics.probeOutcomeYellowCount} Y + ${selectedMetrics.breakdown.byColor.blue} B + ${selectedMetrics.breakdown.byColor.indigo} I)`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatPct(selectedMetrics.percentR2)}
                    </div>
                  </div>
                )}

                {/* 9. Bold %R2 (weighted) */}
                {isMetricVisible('percentR2Weighted') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <strong className="font-extrabold text-slate-900 truncate">
                        %R2
                      </strong>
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
                          detail={`Weighted %R2: (${COLOR_PERCENT_X_VALUES.blue}%×B + ${COLOR_PERCENT_X_VALUES.indigo}%×I) / (probed Y + B + I)\n(${COLOR_PERCENT_X_VALUES.blue}×${selectedMetrics.breakdown.byColor.blue} + ${COLOR_PERCENT_X_VALUES.indigo}×${selectedMetrics.breakdown.byColor.indigo}) / (${selectedMetrics.probeOutcomeYellowCount} + ${selectedMetrics.breakdown.byColor.blue} + ${selectedMetrics.breakdown.byColor.indigo})\nScale: B=${COLOR_PERCENT_X_VALUES.blue}%, I=${COLOR_PERCENT_X_VALUES.indigo}%`}
                        />
                      </div>
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {selectedMetrics.percentR2Weighted !== null
                        ? `${selectedMetrics.percentR2Weighted.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                )}

                {/* 10. n mean */}
                {isMetricVisible('percentBigN') && (
                  <div className="rounded-xl border border-slate-200/70 bg-white p-3.5">
                    <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                      <span className="font-medium text-slate-500 truncate">
                        n mean
                      </span>
                      <MetricTooltip
                        label="n mean"
                        detail={`Decimal ratio\nΣn depth / (${selectedMetrics.nCount ?? 0} n + ${selectedMetrics.breakdown.byColor.purple} P)`}
                      />
                    </div>
                    <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                      {formatNum(selectedMetrics.percentBigN, 2)}
                    </div>
                  </div>
                )}
              </section>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 px-4 py-4 text-center text-xs text-slate-500">
                All KPI metrics are hidden. Click{' '}
                <button
                  type="button"
                  onClick={() => setVisibleMetrics(ALL_TEST_RESULTS_METRIC_KEYS)}
                  className="font-semibold text-red-700 underline hover:text-red-800"
                >
                  Show all
                </button>{' '}
                to restore metrics.
              </div>
            )}

            {/* Analysis Charts & Spectrum Breakdown */}
            <div
              data-testid="test-results-analysis-charts"
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Analysis Charts &amp; Spectrum Breakdown
                  </h2>
                  <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {chartSessions.length}{' '}
                    {chartSessions.length === 1 ? 'run' : 'runs'} ·{' '}
                    {chartMetrics.finalizedCount}{' '}
                    {chartMetrics.finalizedCount === 1
                      ? 'challenge'
                      : 'challenges'}{' '}
                    · Bell number {chartMetrics.breakdown.N_total} (Warm{' '}
                    {chartMetrics.breakdown.warmSteps} / Cool{' '}
                    {chartMetrics.breakdown.coolSteps})
                  </p>
                </div>

                {filteredSessions.length > 1 && (
                  <div
                    role="group"
                    aria-label="Test results chart scope"
                    className="inline-flex items-center p-0.5 bg-slate-100/90 rounded-lg border border-slate-200/70 shrink-0"
                  >
                    <button
                      type="button"
                      aria-pressed={chartScope === 'selected'}
                      onClick={() => setChartScope('selected')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        chartScope === 'selected'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Selected Run
                    </button>
                    <button
                      type="button"
                      aria-pressed={chartScope === 'all'}
                      onClick={() => setChartScope('all')}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        chartScope === 'all'
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      All Filtered ({filteredSessions.length})
                    </button>
                  </div>
                )}
              </div>

              {chartAttempts.length === 0 ? (
                <section className="rounded-xl border border-dashed border-slate-200 bg-white/80 p-6 text-center text-xs text-slate-500">
                  No finalized attempts recorded in this scope yet. Record at
                  least one scored level to view spectrum, probe, and R1/R2
                  charts.
                </section>
              ) : (
                <>
                  {/* 7-Color Spectrum Distribution + Spectrum Donut */}
                  <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
                    <div className="lg:col-span-7 rounded-xl border border-slate-200/70 bg-white overflow-hidden flex flex-col min-w-0">
                      <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                        <h3 className="font-display text-sm font-semibold text-slate-900">
                          7-Color Spectrum Distribution
                        </h3>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          Primary {chartMetrics.breakdown.primaryRecords} +
                          Probe {chartMetrics.breakdown.probeRecords} ={' '}
                          {chartMetrics.breakdown.N_total}
                        </span>
                      </div>

                      <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                        <div className="h-6 w-full rounded-lg overflow-hidden flex bg-slate-100">
                          {SPECTRUM_ORDER.map((color) => {
                            const count = chartMetrics.breakdown.byColor[color];
                            if (
                              count === 0 ||
                              chartMetrics.breakdown.N_total === 0
                            ) {
                              return null;
                            }
                            const pct =
                              (count / chartMetrics.breakdown.N_total) * 100;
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
                            const count = chartMetrics.breakdown.byColor[color];
                            const share =
                              chartMetrics.breakdown.N_total > 0
                                ? (count / chartMetrics.breakdown.N_total) * 100
                                : 0;
                            return (
                              <div
                                key={color}
                                className="rounded-lg border border-slate-100 p-2 bg-slate-50/50 min-w-0"
                              >
                                <div className="flex items-center gap-1">
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: meta.hex }}
                                  />
                                  <span className="text-[10px] font-medium text-slate-600 truncate">
                                    {meta.label}
                                  </span>
                                </div>
                                <div className="font-mono text-base font-bold text-slate-900 tabular-nums mt-1">
                                  {count}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                                  {share.toFixed(0)}%
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-5 rounded-xl border border-slate-200/70 bg-white overflow-hidden flex flex-col min-w-0">
                      <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                        <h3 className="font-display text-sm font-semibold text-slate-900">
                          Spectrum Donut
                        </h3>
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
                                  chartMetrics.breakdown.N_total > 0
                                    ? (
                                        (num / chartMetrics.breakdown.N_total) *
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
                            {chartMetrics.breakdown.N_total}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            Bell number
                          </span>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Probe Outcome Distribution (Indigo vs Yellow) */}
                  <section
                    aria-label="Probe Outcome Distribution"
                    className="rounded-xl border border-slate-200/70 bg-white overflow-hidden"
                  >
                    <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-slate-900">
                        Probe Outcome Distribution (Indigo vs Yellow)
                      </h3>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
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
                          <div className="h-6 w-full rounded-lg overflow-hidden flex bg-slate-100">
                            {chartMetrics.probeOutcomeIndigoCount > 0 && (
                              <div
                                title={`Indigo (Done): ${chartMetrics.probeOutcomeIndigoCount} (${formatPct(chartMetrics.probeOutcomeIndigoRate)})`}
                                style={{
                                  width: `${(chartMetrics.probeOutcomeIndigoRate ?? 0) * 100}%`,
                                  backgroundColor: SPECTRUM_META.indigo.hex,
                                  color: SPECTRUM_META.indigo.textOnColor,
                                }}
                                className="h-full flex items-center justify-center font-mono text-[11px] font-semibold overflow-hidden"
                              >
                                {(chartMetrics.probeOutcomeIndigoRate ?? 0) >=
                                0.1
                                  ? `Indigo ${formatPct(chartMetrics.probeOutcomeIndigoRate, 0)}`
                                  : ''}
                              </div>
                            )}
                            {chartMetrics.probeOutcomeYellowCount > 0 && (
                              <div
                                title={`Yellow (Fail): ${chartMetrics.probeOutcomeYellowCount} (${formatPct(chartMetrics.probeOutcomeYellowRate)})`}
                                style={{
                                  width: `${(chartMetrics.probeOutcomeYellowRate ?? 0) * 100}%`,
                                  backgroundColor: SPECTRUM_META.yellow.hex,
                                  color: SPECTRUM_META.yellow.textOnColor,
                                }}
                                className="h-full flex items-center justify-center font-mono text-[11px] font-semibold overflow-hidden"
                              >
                                {(chartMetrics.probeOutcomeYellowRate ?? 0) >=
                                0.1
                                  ? `Yellow ${formatPct(chartMetrics.probeOutcomeYellowRate, 0)}`
                                  : ''}
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-800">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: SPECTRUM_META.indigo.hex,
                                  }}
                                />
                                <span>Indigo (Done)</span>
                              </div>
                              <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
                                <span className="text-xl font-bold text-slate-900">
                                  {chartMetrics.probeOutcomeIndigoCount}
                                </span>
                                <span className="text-xs font-semibold text-indigo-700">
                                  {formatPct(
                                    chartMetrics.probeOutcomeIndigoRate
                                  )}
                                </span>
                              </div>
                            </div>

                            <div className="rounded-lg border border-yellow-200/80 bg-yellow-50/40 p-3">
                              <div className="flex items-center gap-1.5 text-xs font-medium text-yellow-800">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{
                                    backgroundColor: SPECTRUM_META.yellow.hex,
                                  }}
                                />
                                <span>Yellow (Fail)</span>
                              </div>
                              <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
                                <span className="text-xl font-bold text-slate-900">
                                  {chartMetrics.probeOutcomeYellowCount}
                                </span>
                                <span className="text-xs font-semibold text-yellow-800">
                                  {formatPct(
                                    chartMetrics.probeOutcomeYellowRate
                                  )}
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
                                      ? (
                                          (num / probeOutcomeTotal) *
                                          100
                                        ).toFixed(1)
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
                            <span className="text-[10px] text-slate-400">
                              Probed
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </section>

                  {/* Interactive Analysis Charts Workbench */}
                  <AnalysisChartsPanel
                    sessions={chartSessions}
                    students={students}
                    selectedStudentId={selectedStudentId}
                    timeScope={chartScope === 'selected' ? 'single' : 'all'}
                    selectedSessionId={selectedSession.id}
                  />
                </>
              )}
            </div>

            {/* Compact & Collapsible 0D–7D & Level 1–24 Result Matrix */}
            <section
              aria-label="0D–7D Diagnostic Result Matrix"
              className="rounded-xl border border-slate-200/70 bg-white overflow-hidden"
            >
              <div
                className={`min-h-10 px-4 py-2 flex flex-wrap items-center justify-between gap-2 ${
                  showResultMatrix ? 'border-b border-slate-100' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    0D–7D &amp; Level 1–24 Result Matrix
                  </h2>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums truncate">
                    {completedLevelsCount}/24 · Start L
                    {selectedSession.testLevel ?? 1} ·{' '}
                    {selectedSession.studentIds
                      .map((id) => studentNameById.get(id) ?? 'Student')
                      .join(', ')}
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="results-matrix-toggle"
                  aria-expanded={showResultMatrix}
                  onClick={() => setShowResultMatrix((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors shrink-0"
                >
                  {showResultMatrix ? (
                    <>
                      <EyeOff className="h-3 w-3" />
                      <span>Hide matrix</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>Show matrix</span>
                    </>
                  )}
                </button>
              </div>

              {showResultMatrix && (
                <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {LEVELS_BY_DIMENSION.map((group) => (
                    <div
                      key={group.dimension}
                      data-testid={`results-dim-group-${group.dimension}`}
                      className="rounded-lg border border-slate-100 bg-slate-50/40 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1.5 px-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex items-center justify-center rounded bg-slate-800 text-white font-mono text-[10px] font-semibold px-1.5 py-0.5 leading-none">
                            {group.dimension}
                          </span>
                          <span className="font-mono text-[10px] text-slate-400">
                            M{group.mode} · {group.language.toUpperCase()}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {
                            group.levels.filter((lvl) =>
                              attemptByLevel.has(lvl.level)
                            ).length
                          }
                          /3
                        </span>
                      </div>

                      <div className="space-y-1">
                        {group.levels.map((spec) => {
                          const att = attemptByLevel.get(spec.level);
                          const meta = att
                            ? SPECTRUM_META[att.effectiveColor]
                            : null;
                          const steps = att
                            ? getExpandedStepsForAttempt(att)
                            : [];
                          const depth = att ? getAttemptChunkDepth(att) : null;

                          return (
                            <div
                              key={spec.level}
                              data-testid={`results-level-cell-${spec.level}`}
                              data-attempt-color={
                                att?.effectiveColor ?? 'unscored'
                              }
                              style={
                                meta
                                  ? {
                                      backgroundColor: meta.subtleBg,
                                      borderColor: meta.borderColor,
                                    }
                                  : undefined
                              }
                              className={`rounded-md border px-2 py-1 flex items-center justify-between gap-1.5 transition-colors ${
                                meta
                                  ? ''
                                  : 'bg-white border-slate-200/70 text-slate-400'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="font-mono text-[11px] font-semibold text-slate-900 tabular-nums shrink-0">
                                  L{spec.level}
                                </span>
                                <span
                                  title={spec.handFlowName}
                                  className="text-[11px] text-slate-600 truncate"
                                >
                                  {spec.handFlowName}
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {steps.length > 1 && (
                                  <span
                                    className="inline-flex items-center gap-0.5"
                                    title={steps
                                      .map((c) => SPECTRUM_META[c].label)
                                      .join(' → ')}
                                  >
                                    {steps.map((stepColor, idx) => (
                                      <span
                                        key={`${spec.level}_step_${idx}`}
                                        className="w-1.5 h-1.5 rounded-full"
                                        style={{
                                          backgroundColor:
                                            SPECTRUM_META[stepColor].hex,
                                        }}
                                      />
                                    ))}
                                  </span>
                                )}
                                {depth !== null && (
                                  <span className="font-mono text-[10px] font-semibold text-slate-600 tabular-nums">
                                    n={depth}
                                  </span>
                                )}
                                {meta ? (
                                  <span
                                    className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold"
                                    style={{ color: meta.subtleText }}
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full shrink-0"
                                      style={{ backgroundColor: meta.hex }}
                                    />
                                    <span>{meta.label}</span>
                                  </span>
                                ) : (
                                  <span className="font-mono text-[10px] text-slate-300">
                                    —
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Saved Test Runs Table */}
            <section className="rounded-xl border border-slate-200/70 bg-white overflow-hidden">
              <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Saved Test Runs
                </h2>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {filteredSessions.length}{' '}
                  {filteredSessions.length === 1 ? 'run' : 'runs'}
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
                <table className="w-full min-w-[760px] table-fixed text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                      <th className="py-2 pl-4 pr-2 w-[26%]">Test Run</th>
                      <th className="py-2 px-2 w-[12%]">Module / Set</th>
                      <th className="py-2 px-2 w-[10%]">Date</th>
                      <th className="py-2 px-2 w-[14%]">Student</th>
                      <th className="py-2 px-2 text-right w-[8%]">Done</th>
                      <th className="py-2 px-2 text-right w-[8%]">RFC</th>
                      <th className="py-2 px-2 text-right w-[9%]">%c</th>
                      <th className="py-2 px-2 text-right w-[6%]">Max n</th>
                      <th className="py-2 pl-2 pr-4 text-right w-[13%]">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredSessions.map((s) => {
                      const sAttempts =
                        selectedStudentId === 'all'
                          ? s.attempts.filter((a) => a.status === 'finalized')
                          : s.attempts.filter(
                              (a) =>
                                a.status === 'finalized' &&
                                a.studentId === selectedStudentId
                            );
                      const sm = computeMetrics(sAttempts);
                      const distinctLevels = new Set(
                        sAttempts.map((a) => a.questionNumber)
                      ).size;
                      const sBand = sm.percentCBand
                        ? SPECTRUM_META[sm.percentCBand]
                        : null;
                      const modMeta = s.moduleKey
                        ? MODULE_META[s.moduleKey]
                        : null;
                      const isCurrentSelected = selectedSession.id === s.id;
                      const studentNames = s.studentIds
                        .map((id) => studentNameById.get(id) ?? 'Student')
                        .join(', ');
                      const canDelete =
                        !currentUserId || s.teacherId === currentUserId;

                      return (
                        <tr
                          key={s.id}
                          className={`transition-colors ${
                            isCurrentSelected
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
                          <td className="py-2.5 px-2 whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              {modMeta && (
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${modMeta.dotClass}`}
                                />
                              )}
                              <span className="font-mono text-[11px] text-slate-700">
                                {modMeta?.shortLabel ?? 'Test'} ·{' '}
                                {s.setId ?? 'Set 1'}
                              </span>
                            </span>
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
                            {distinctLevels}/24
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
                                          : 'Failed to delete test run.'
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
                                  onClick={() => onSelectSessionId(s.id)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-800 bg-red-50 hover:bg-red-100 rounded-md transition-colors"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Open</span>
                                </button>
                                {canDelete && (
                                  <button
                                    type="button"
                                    aria-label={`Delete ${s.title}`}
                                    onClick={() => setConfirmDeleteId(s.id)}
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
        )}
      </div>
    </div>
  );
};
