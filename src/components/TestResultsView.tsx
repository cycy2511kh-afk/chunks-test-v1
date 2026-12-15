import React, { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  ExternalLink,
  Gauge,
  Layers,
  Trash2,
  ArrowUpRight,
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
  computeMetrics,
  formatPct,
  getAttemptChunkDepth,
  getExpandedStepsForAttempt,
  SPECTRUM_META,
} from '../lib/metrics';
import { isTestResultSession } from '../lib/session-scope';
import {
  BLUE_SPEED_DEFAULT,
  TEST_LEVELS_24,
} from '../lib/test-catalog-preview';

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
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Filter Header Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900 truncate">
              {headingTitle}
            </h1>
            <p className="font-mono text-[11px] text-slate-500 tabular-nums mt-0.5">
              {filteredSessions.length}{' '}
              {filteredSessions.length === 1 ? 'test run' : 'test runs'}
              {selectedSession
                ? ` · Selected: ${selectedSession.title} · ${completedLevelsCount}/24 levels`
                : ' · 0D–7D structured diagnostic results'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                  className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700 max-w-[200px]"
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
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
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
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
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
              className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700 max-w-[220px]"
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
            {/* Selected Run Summary Cards */}
            <section
              aria-label="Selected Test Run Summary"
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
            >
              {/* 1. Module / Set / Speed Badge Card */}
              <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between gap-1.5 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">
                    Test Package
                  </span>
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedModuleMeta && (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${selectedModuleMeta.badgeClass}`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${selectedModuleMeta.dotClass}`}
                      />
                      <span>{selectedModuleMeta.label}</span>
                    </span>
                  )}
                  <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                    {selectedSession.setId ?? 'Set 1'}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-600">
                    <Gauge className="w-3 h-3 text-slate-400" />
                    <span>{selectedSpeed.toFixed(1)}x</span>
                  </span>
                </div>
              </div>

              {/* 2. Completed X/24 */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">
                  Completed
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {completedLevelsCount}
                  <span className="text-sm font-medium text-slate-400">/24</span>
                </div>
              </div>

              {/* 3. RFC */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">RFC</div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {formatPct(selectedMetrics.rfc)}
                </div>
              </div>

              {/* 4. %c */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="flex items-center justify-between gap-1.5 text-xs">
                  <span className="font-semibold text-slate-700">%c</span>
                  {selectedBandMeta && (
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-700">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: selectedBandMeta.hex }}
                      />
                      <span>{selectedBandMeta.label}</span>
                    </span>
                  )}
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {selectedMetrics.percentC !== null
                    ? `${selectedMetrics.percentC.toFixed(1)}%`
                    : '—'}
                </div>
              </div>

              {/* 5. Max n */}
              <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm p-3.5">
                <div className="text-xs font-semibold text-slate-700">
                  Max n
                </div>
                <div className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {selectedMetrics.nDepthMax ?? '—'}
                </div>
              </div>
            </section>

            {/* 0D–7D Dimension & 1–24 Level Result Matrix */}
            <section
              aria-label="0D–7D Diagnostic Result Matrix"
              className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden"
            >
              <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    0D–7D &amp; Level 1–24 Result Matrix
                  </h2>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {selectedSession.title}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  Start L{selectedSession.testLevel ?? 1} ·{' '}
                  {selectedSession.studentIds
                    .map((id) => studentNameById.get(id) ?? 'Student')
                    .join(', ')}
                </span>
              </div>

              <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3">
                {LEVELS_BY_DIMENSION.map((group) => (
                  <div
                    key={group.dimension}
                    data-testid={`results-dim-group-${group.dimension}`}
                    className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center justify-center rounded-md bg-slate-900 text-white font-mono text-[11px] font-bold px-2 py-0.5">
                          {group.dimension}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          Mode {group.mode} · {group.language.toUpperCase()}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {
                          group.levels.filter((lvl) =>
                            attemptByLevel.has(lvl.level)
                          ).length
                        }
                        /3 scored
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
                            data-attempt-color={att?.effectiveColor ?? 'unscored'}
                            style={
                              meta
                                ? {
                                    backgroundColor: meta.subtleBg,
                                    borderColor: meta.borderColor,
                                  }
                                : undefined
                            }
                            className={`rounded-lg border p-2.5 space-y-1.5 transition-colors ${
                              meta
                                ? ''
                                : 'bg-white border-slate-200/80 text-slate-400'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                                L{spec.level}
                              </span>
                              {meta ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                                  style={{
                                    backgroundColor: meta.hex,
                                    color: meta.textOnColor,
                                  }}
                                >
                                  {meta.label}
                                </span>
                              ) : (
                                <span className="font-mono text-[10px] text-slate-400">
                                  —
                                </span>
                              )}
                            </div>

                            <div
                              title={spec.handFlowName}
                              className="text-[11px] font-medium text-slate-800 truncate"
                            >
                              {spec.handFlowName}
                            </div>

                            <div className="flex items-center justify-between gap-1 font-mono text-[10px] text-slate-500">
                              <span>
                                {spec.cvrOhm}Ω · {spec.cciA}A
                              </span>
                              {depth !== null && (
                                <span className="font-semibold text-slate-700">
                                  n={depth}
                                </span>
                              )}
                            </div>

                            {steps.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {steps.map((stepColor, idx) => (
                                  <React.Fragment
                                    key={`${spec.level}_step_${idx}`}
                                  >
                                    {idx > 0 && (
                                      <span className="text-slate-400 font-mono text-[9px]">
                                        →
                                      </span>
                                    )}
                                    <span
                                      title={SPECTRUM_META[stepColor].label}
                                      className="w-2 h-2 rounded-full shrink-0 border border-white/60"
                                      style={{
                                        backgroundColor:
                                          SPECTRUM_META[stepColor].hex,
                                      }}
                                    />
                                  </React.Fragment>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Saved Test Runs Table */}
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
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
