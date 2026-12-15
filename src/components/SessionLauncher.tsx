import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Gauge,
  LayoutGrid,
  List,
  Lock,
  Play,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  LaunchTestSessionInput,
  ObserveSession,
  Student,
  TestModuleKey,
  TestSetId,
  UserAccount,
} from '../types/scoring';
import { computeMetrics, formatNum, SPECTRUM_META } from '../lib/metrics';
import { dataStore } from '../lib/data-store';
import {
  BLUE_SPEED_PRESETS,
  clampAudioRate,
  getDefaultPlaybackSpeed,
  getTestLevelSpec,
  GREEN_RED_SPEED_PRESETS,
  hasModuleAccess,
  isTestSetLocked,
  TEST_LEVELS_24,
} from '../lib/test-catalog-preview';

type LauncherMode = 'observe' | TestModuleKey;

const TEST_SETS: TestSetId[] = ['Set 1', 'Set 2', 'Set 3'];

const MODULE_META: Record<
  TestModuleKey,
  {
    label: string;
    subtitle: string;
    dotClass: string;
    activeClass: string;
    buttonClass: string;
  }
> = {
  green_test: {
    label: 'Green Test',
    subtitle: 'Focus · Listen & Respond (24 questions)',
    dotClass: 'bg-emerald-500',
    activeClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    buttonClass: 'bg-emerald-700 hover:bg-emerald-800',
  },
  red_test: {
    label: 'Red Test',
    subtitle: 'Improv · 1–4 Guided Hints (24 questions)',
    dotClass: 'bg-red-500',
    activeClass: 'border-red-300 bg-red-50 text-red-900',
    buttonClass: 'bg-red-700 hover:bg-red-800',
  },
  blue_test: {
    label: 'Blue Test',
    subtitle: 'Observe · Speed-Controlled Audio (24 questions)',
    dotClass: 'bg-sky-500',
    activeClass: 'border-sky-300 bg-sky-50 text-sky-900',
    buttonClass: 'bg-sky-700 hover:bg-sky-800',
  },
};

interface SessionLauncherProps {
  currentUser: UserAccount;
  students: Student[];
  sessions: ObserveSession[];
  lockedModuleKey?: TestModuleKey | null;
  onAddStudent: (name: string) => Promise<Student | null>;
  onStartSession: (studentIds: string[], title: string) => void;
  onStartTestSession: (input: LaunchTestSessionInput) => void;
}

export const SessionLauncher: React.FC<SessionLauncherProps> = ({
  currentUser,
  students,
  sessions,
  lockedModuleKey = null,
  onAddStudent,
  onStartSession,
  onStartTestSession,
}) => {
  const permittedModules = useMemo(
    () =>
      (['green_test', 'red_test', 'blue_test'] as TestModuleKey[]).filter(
        (key) => hasModuleAccess(currentUser, key)
      ),
    [currentUser]
  );

  const [selectedMode, setSelectedMode] = useState<LauncherMode>(
    lockedModuleKey ?? 'observe'
  );
  const [selectedSetId, setSelectedSetId] = useState<TestSetId>('Set 1');
  const [selectedLevel, setSelectedLevel] = useState<number>(1);
  const [includeNumberPrefix, setIncludeNumberPrefix] = useState<boolean>(true);
  const [playColorFeedback, setPlayColorFeedback] = useState<boolean>(true);
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(() =>
    getDefaultPlaybackSpeed(lockedModuleKey ?? undefined)
  );
  const [isLaunchingTest, setIsLaunchingTest] = useState<boolean>(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    lockedModuleKey
      ? students.slice(0, 1).map((s) => s.id)
      : students.slice(0, 2).map((s) => s.id)
  );
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sessionTitle, setSessionTitle] = useState(() => {
    const nextDay = sessions.length + 1;
    return `Day ${nextDay}`;
  });
  const [titleDirty, setTitleDirty] = useState(false);
  const [newStudentName, setNewStudentName] = useState('');
  const [isAddingStudent, setIsAddingStudent] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [selectionHint, setSelectionHint] = useState<string | null>(null);

  const isTestMode = selectedMode !== 'observe';
  const isLockedBlocked =
    Boolean(lockedModuleKey) &&
    !hasModuleAccess(currentUser, lockedModuleKey as TestModuleKey);
  const levelSpec = useMemo(
    () => getTestLevelSpec(selectedLevel),
    [selectedLevel]
  );

  // Sync mode when lockedModuleKey changes (or when teacher permissions change)
  useEffect(() => {
    setLaunchError(null);
    if (lockedModuleKey) {
      setSelectedMode(lockedModuleKey);
    } else {
      setSelectedMode('observe');
    }
  }, [lockedModuleKey]);

  // Reset default playback speed when switching launcher mode (1.0x for Green/Red, 1.5x for Blue)
  useEffect(() => {
    setPlaybackSpeed(
      getDefaultPlaybackSpeed(
        selectedMode === 'observe' ? undefined : selectedMode
      )
    );
  }, [selectedMode]);

  // If currently selected mode was revoked while unlocked, revert to observe
  useEffect(() => {
    if (
      !lockedModuleKey &&
      selectedMode !== 'observe' &&
      !hasModuleAccess(currentUser, selectedMode)
    ) {
      setSelectedMode('observe');
    }
  }, [currentUser, lockedModuleKey, selectedMode]);

  // Keep selectedIds valid when switching teacher accounts, deleting students, or switching to 1-student test mode
  useEffect(() => {
    const validIds = new Set(students.map((s) => s.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      if (isTestMode) {
        if (filtered.length > 0) return filtered.slice(0, 1);
        return students.slice(0, 1).map((s) => s.id);
      }
      if (filtered.length > 0) return filtered;
      return students.slice(0, 2).map((s) => s.id);
    });
    setSelectionHint(null);
  }, [isTestMode, students]);

  useEffect(() => {
    if (titleDirty) return;
    if (selectedMode === 'observe') {
      setSessionTitle(`Day ${sessions.length + 1}`);
    } else {
      setSessionTitle(
        `${MODULE_META[selectedMode].label} · ${selectedSetId} · L${selectedLevel}`
      );
    }
  }, [selectedLevel, selectedMode, selectedSetId, sessions.length, titleDirty]);

  const toggleStudent = (id: string) => {
    setSelectionHint(null);
    setSelectedIds((prev) => {
      if (isTestMode) {
        return prev.includes(id) ? [] : [id];
      }
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 2) {
        setSelectionHint(
          'Maximum 2 students per Live Session. Deselect one to switch.'
        );
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStudentName.trim();
    if (!trimmed || isAddingStudent) return;
    setAddError(null);
    setIsAddingStudent(true);
    try {
      const created = await onAddStudent(trimmed);
      setNewStudentName('');
      const maxStudents = isTestMode ? 1 : 2;
      if (created && selectedIds.length < maxStudents) {
        setSelectedIds((prev) =>
          prev.includes(created.id) ? prev : [...prev, created.id]
        );
      }
    } catch (err) {
      setAddError(
        err instanceof Error ? err.message : 'Failed to add student.'
      );
    } finally {
      setIsAddingStudent(false);
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setLaunchError(null);
    if (selectedIds.length === 0) return;

    if (selectedMode === 'observe') {
      onStartSession(
        selectedIds,
        sessionTitle.trim() || `Day ${sessions.length + 1}`
      );
      return;
    }

    if (!hasModuleAccess(currentUser, selectedMode)) {
      setLaunchError(
        `Access to ${MODULE_META[selectedMode].label} is not enabled for your account.`
      );
      return;
    }

    if (isLaunchingTest) return;
    setIsLaunchingTest(true);
    try {
      const [packages, ...levelResults] = await Promise.all([
        dataStore.listTestPackages(selectedMode),
        ...TEST_LEVELS_24.map((spec) =>
          dataStore.listTestItems(selectedMode, selectedSetId, spec.level)
        ),
      ]);
      const allItems = levelResults.flatMap((res) => res.items);
      const matchedPackage = packages.find((p) => p.setId === selectedSetId);
      const packageId = allItems[0]?.packageId ?? matchedPackage?.id;
      const isPreviewFallback =
        levelResults.some((res) => res.isPreviewFallback) ||
        matchedPackage?.isPreviewFallback === true;

      const defaultTitle = `${MODULE_META[selectedMode].label} · ${selectedSetId} · L${selectedLevel}`;

      onStartTestSession({
        studentId: selectedIds[0],
        title: sessionTitle.trim() || defaultTitle,
        moduleKey: selectedMode,
        setId: selectedSetId,
        packageId,
        level: selectedLevel,
        isPreviewFallback,
        items: allItems,
        runnerOptions: {
          includeNumberPrefix,
          playColorFeedback,
          autoAdvance,
          playbackSpeed: clampAudioRate(
            playbackSpeed,
            getDefaultPlaybackSpeed(selectedMode)
          ),
        },
      });
    } catch (err) {
      setLaunchError(
        err instanceof Error ? err.message : 'Failed to load test items.'
      );
    } finally {
      setIsLaunchingTest(false);
    }
  };

  const getStudentStats = (studentId: string) => {
    const attempts = sessions.flatMap((s) =>
      s.attempts.filter((a) => a.studentId === studentId)
    );
    const sessionCount = sessions.filter((s) =>
      s.attempts.some((a) => a.studentId === studentId && a.status === 'finalized')
    ).length;
    const metrics = computeMetrics(attempts);
    return { sessionCount, metrics };
  };

  if (isLockedBlocked && lockedModuleKey) {
    return (
      <div className="flex-1 overflow-y-auto bg-slate-50">
        <div className="max-w-3xl mx-auto px-4 py-8">
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-white shadow-sm p-6 space-y-3"
          >
            <div className="flex items-center gap-2.5 text-red-800">
              <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />
              <h1 className="font-display text-base font-bold">
                {MODULE_META[lockedModuleKey].label} Access Restricted
              </h1>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Your account does not currently have permission to run{' '}
              <strong>{MODULE_META[lockedModuleKey].label}</strong>. Contact an
              administrator to enable this module in Staff Accounts.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Compact Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900">
              {lockedModuleKey
                ? `${MODULE_META[lockedModuleKey].label} Launcher`
                : 'Live Session Launcher'}
            </h1>
            <p className="text-xs text-slate-500">
              {isTestMode
                ? MODULE_META[selectedMode as TestModuleKey].subtitle
                : 'Select 1 or 2 of your students to enter full-screen dark Live Observe mode'}
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-xs text-slate-500 tabular-nums">
            <span>
              {selectedIds.length} / {isTestMode ? 1 : 2} selected
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {isTestMode
                ? 'Single-student test run'
                : selectedIds.length === 2
                  ? 'Split-screen mode'
                  : 'Single-focus mode'}
            </span>
          </div>
        </div>

        {/* Mode / Module Selector */}
        {(lockedModuleKey || permittedModules.length > 0) && (
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              {lockedModuleKey ? (
                <>
                  <Lock className="w-3.5 h-3.5 text-slate-400" />
                  <span>Module</span>
                </>
              ) : (
                <span>Session Mode</span>
              )}
            </div>

            {lockedModuleKey ? (
              <span
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${MODULE_META[lockedModuleKey].activeClass}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${MODULE_META[lockedModuleKey].dotClass}`}
                />
                <span>{MODULE_META[lockedModuleKey].label}</span>
              </span>
            ) : (
              <div
                role="group"
                aria-label="Session mode selector"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={selectedMode === 'observe'}
                  onClick={() => setSelectedMode('observe')}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                    selectedMode === 'observe'
                      ? 'border-red-300 bg-red-50 text-red-800'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                  }`}
                >
                  Live Observe
                </button>
                {permittedModules.map((modKey) => {
                  const meta = MODULE_META[modKey];
                  const active = selectedMode === modKey;
                  return (
                    <button
                      key={modKey}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedMode(modKey)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        active
                          ? meta.activeClass
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`w-2 h-2 rounded-full ${meta.dotClass}`}
                      />
                      <span>{meta.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <form onSubmit={(e) => void handleStart(e)} className="space-y-3">
          {/* Student Selector Panel */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Choose Students
              </h2>

              <div
                role="group"
                aria-label="Student layout mode"
                className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                    viewMode === 'grid'
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span>Cards</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap ${
                    viewMode === 'list'
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  <List className="w-3 h-3" />
                  <span>List</span>
                </button>
              </div>
            </div>

            <div className="p-4 space-y-3.5">
              {selectionHint && (
                <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  {selectionHint}
                </div>
              )}

              {students.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                  No students in your roster yet. Add a student below to start observing.
                </div>
              ) : viewMode === 'grid' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {students.map((student) => {
                    const isSelected = selectedIds.includes(student.id);
                    const slotNumber = selectedIds.indexOf(student.id) + 1;
                    const { sessionCount, metrics } = getStudentStats(student.id);
                    const bandMeta = metrics.percentCBand
                      ? SPECTRUM_META[metrics.percentCBand]
                      : null;

                    return (
                      <div
                        key={student.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleStudent(student.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleStudent(student.id);
                          }
                        }}
                        className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 ${
                          isSelected
                            ? 'border-red-300 bg-red-50/60 ring-1 ring-red-200'
                            : 'border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-display text-sm font-semibold text-slate-900 truncate">
                              {student.name}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                              {sessionCount}s · {metrics.finalizedCount} attempts
                            </div>
                          </div>

                          <div
                            className={`w-6 h-6 rounded-lg border flex items-center justify-center font-mono text-xs font-bold shrink-0 transition-colors ${
                              isSelected
                                ? 'bg-red-700 border-red-700 text-white'
                                : 'bg-white border-slate-300 text-transparent'
                            }`}
                          >
                            {isSelected ? (
                              slotNumber
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                          </div>
                        </div>

                        <div className="mt-3 pt-2.5 border-t border-slate-200/70 flex items-center justify-between text-[11px] font-mono tabular-nums">
                          <span className="text-slate-500">
                            RFC{' '}
                            <strong className="text-slate-800">
                              {formatNum(metrics.rfc, 2)}
                            </strong>
                          </span>
                          <span className="flex items-center gap-1.5 text-slate-500">
                            {bandMeta && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: bandMeta.hex }}
                              />
                            )}
                            <span>
                              %c{' '}
                              <strong className="text-slate-800">
                                {metrics.percentC !== null
                                  ? `${metrics.percentC.toFixed(1)}%`
                                  : '—'}
                              </strong>
                            </span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="border border-slate-200/80 rounded-xl divide-y divide-slate-100 overflow-hidden">
                  {students.map((student) => {
                    const isSelected = selectedIds.includes(student.id);
                    const slotNumber = selectedIds.indexOf(student.id) + 1;
                    const { sessionCount, metrics } = getStudentStats(student.id);
                    const bandMeta = metrics.percentCBand
                      ? SPECTRUM_META[metrics.percentCBand]
                      : null;

                    return (
                      <div
                        key={student.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => toggleStudent(student.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleStudent(student.id);
                          }
                        }}
                        className={`flex items-center justify-between gap-4 px-3.5 py-2.5 cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-red-50/60'
                            : 'bg-white hover:bg-slate-50/70'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-5 h-5 rounded-md border flex items-center justify-center font-mono text-[11px] font-bold shrink-0 ${
                              isSelected
                                ? 'bg-red-700 border-red-700 text-white'
                                : 'bg-white border-slate-300 text-transparent'
                            }`}
                          >
                            {isSelected ? slotNumber : ''}
                          </div>
                          <span className="font-semibold text-xs text-slate-900 truncate">
                            {student.name}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
                            {sessionCount}s · {metrics.finalizedCount} att
                          </span>
                        </div>

                        <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums shrink-0">
                          <span className="text-slate-500">
                            RFC{' '}
                            <strong className="text-slate-800">
                              {formatNum(metrics.rfc, 2)}
                            </strong>
                          </span>
                          <span className="flex items-center gap-1.5 text-slate-500 w-20 justify-end">
                            {bandMeta && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: bandMeta.hex }}
                              />
                            )}
                            <span>
                              {metrics.percentC !== null
                                ? `${metrics.percentC.toFixed(1)}%`
                                : '—'}
                            </span>
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Inline + Add Student */}
              <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative flex-1 max-w-xs">
                  <UserPlus className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={newStudentName}
                    onChange={(e) => setNewStudentName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddStudent(e);
                      }
                    }}
                    placeholder="Quick add student..."
                    aria-label="Quick add student"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddStudent}
                  disabled={!newStudentName.trim() || isAddingStudent}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAddingStudent ? 'Adding...' : 'Add Student'}</span>
                </button>
              </div>
              {addError && (
                <div
                  role="alert"
                  className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
                >
                  {addError}
                </div>
              )}
            </div>
          </section>

          {/* 24-Level Test Configuration Panel */}
          {isTestMode && (
            <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
              <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Test Package &amp; Level (1–24)
                  </h2>
                </div>
                <span className="font-mono text-[11px] text-slate-500">
                  Mode {levelSpec.mode} · {levelSpec.language.toUpperCase()} ·{' '}
                  {levelSpec.dimension}
                </span>
              </div>

              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-4 space-y-1.5">
                    <span className="block text-xs font-semibold text-slate-700">
                      Test Set
                    </span>
                    <div
                      role="group"
                      aria-label="Test Set"
                      className="grid grid-cols-3 gap-1.5"
                    >
                      {TEST_SETS.map((setId) => {
                        const locked = isTestSetLocked(setId, {
                          activeSetId: selectedSetId,
                        });
                        return (
                          <button
                            key={setId}
                            type="button"
                            disabled={locked}
                            aria-disabled={locked}
                            aria-pressed={selectedSetId === setId}
                            data-set-locked={locked ? 'true' : 'false'}
                            onClick={() => {
                              if (!locked) setSelectedSetId(setId);
                            }}
                            className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                              locked
                                ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed opacity-65'
                                : selectedSetId === setId
                                  ? 'border-red-300 bg-red-50 text-red-800'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white hover:text-slate-900'
                            }`}
                          >
                            {locked && <Lock className="w-3 h-3 shrink-0" />}
                            <span>{setId}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="md:col-span-8 space-y-1.5">
                    <label
                      htmlFor="test-level-select"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Level (1–24)
                    </label>
                    <select
                      id="test-level-select"
                      aria-label="Test Level"
                      value={selectedLevel}
                      onChange={(e) => setSelectedLevel(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                    >
                      {TEST_LEVELS_24.map((spec) => (
                        <option key={spec.level} value={spec.level}>
                          Level {spec.level} — Mode {spec.mode} · CVR{' '}
                          {spec.cvrOhm} · {spec.language.toUpperCase()} ·{' '}
                          {spec.dimension} · {spec.handFlowName} ({spec.flowType})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Level Spec Metadata Pills */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Mode
                    </div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5">
                      Mode {levelSpec.mode}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      CVR / CCI
                    </div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5">
                      {levelSpec.cvrOhm} Ω · {levelSpec.cciA} A
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Language
                    </div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5">
                      {levelSpec.language.toUpperCase()}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Dim
                    </div>
                    <div className="font-mono font-semibold text-slate-800 mt-0.5">
                      {levelSpec.dimension}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-2">
                    <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                      Hand Flow
                    </div>
                    <div className="font-semibold text-slate-800 mt-0.5 truncate">
                      {levelSpec.handFlowName} ({levelSpec.flowType})
                    </div>
                  </div>
                  {selectedMode === 'red_test' ? (
                    <div className="rounded-lg bg-red-50/70 border border-red-200/80 px-2.5 py-2">
                      <div className="text-[10px] uppercase tracking-wider text-red-700 font-semibold">
                        Red Hints
                      </div>
                      <div className="font-mono font-semibold text-red-900 mt-0.5">
                        {levelSpec.redHintCount}{' '}
                        {levelSpec.redHintCount === 1 ? 'hint' : 'hints'}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg bg-emerald-50/70 border border-emerald-200/80 px-2.5 py-2">
                      <div className="text-[10px] uppercase tracking-wider text-emerald-700 font-semibold">
                        Green CEFR
                      </div>
                      <div className="font-mono font-semibold text-emerald-900 mt-0.5 truncate">
                        {levelSpec.greenCefrTarget} ·{' '}
                        {levelSpec.greenTargetWordRange}w
                      </div>
                    </div>
                  )}
                </div>

                {/* Runner Options */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={includeNumberPrefix}
                      onClick={() => setIncludeNumberPrefix((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        includeNumberPrefix
                          ? 'border-slate-800 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span>Item Number Prefix:</span>
                      <span>{includeNumberPrefix ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={playColorFeedback}
                      onClick={() => setPlayColorFeedback((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        playColorFeedback
                          ? 'border-slate-800 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span>Color Feedback Sound:</span>
                      <span>{playColorFeedback ? 'ON' : 'OFF'}</span>
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoAdvance}
                      onClick={() => setAutoAdvance((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        autoAdvance
                          ? 'border-slate-800 bg-slate-900 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span>Auto-Advance:</span>
                      <span>{autoAdvance ? 'ON' : 'OFF'}</span>
                    </button>
                  </div>

                  {isTestMode && (
                    <div
                      data-testid="launcher-speed-control"
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${
                          selectedMode === 'blue_test'
                            ? 'text-sky-900'
                            : 'text-slate-800'
                        }`}
                      >
                        <Gauge
                          className={`w-3.5 h-3.5 ${
                            selectedMode === 'blue_test'
                              ? 'text-sky-700'
                              : 'text-slate-600'
                          }`}
                        />
                        <span>Playback Speed</span>
                      </span>
                      <div
                        role="group"
                        aria-label="Initial Playback Speed"
                        className="inline-flex flex-wrap items-center gap-1"
                      >
                        {(selectedMode === 'blue_test'
                          ? BLUE_SPEED_PRESETS
                          : GREEN_RED_SPEED_PRESETS
                        ).map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            aria-pressed={playbackSpeed === rate}
                            onClick={() => setPlaybackSpeed(rate)}
                            className={`px-2 py-1 rounded-md border font-mono text-[11px] font-semibold transition-colors ${
                              playbackSpeed === rate
                                ? selectedMode === 'blue_test'
                                  ? 'border-sky-400 bg-sky-100 text-sky-900'
                                  : 'border-slate-800 bg-slate-900 text-white'
                                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                            }`}
                          >
                            {rate}x
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Session Title & Launch Panel */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            {launchError && (
              <div
                role="alert"
                className="mx-4 mt-4 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
              >
                {launchError}
              </div>
            )}
            <div className="p-4 flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="flex-1 max-w-md space-y-1">
                <label
                  htmlFor="session-title-input"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Session Title / Day #{' '}
                  <span className="text-slate-400 font-normal">(optional)</span>
                </label>
                <input
                  id="session-title-input"
                  type="text"
                  value={sessionTitle}
                  onChange={(e) => {
                    setTitleDirty(true);
                    setSessionTitle(e.target.value);
                  }}
                  placeholder={
                    isTestMode
                      ? 'e.g. Set 1 · Level 1'
                      : 'e.g. Day 4 — Guided Fluency'
                  }
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {selectedIds.length === 0
                      ? isTestMode
                        ? 'Pick 1 student'
                        : 'Pick 1–2 students'
                      : selectedIds
                          .map((id) => students.find((s) => s.id === id)?.name)
                          .filter(Boolean)
                          .join(' + ')}
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={selectedIds.length === 0 || isLaunchingTest}
                  className={`inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold rounded-xl text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 shadow-xs ${
                    isTestMode
                      ? MODULE_META[selectedMode as TestModuleKey].buttonClass
                      : 'bg-red-700 hover:bg-red-800'
                  }`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>
                    {isTestMode
                      ? isLaunchingTest
                        ? 'Starting...'
                        : `Start ${MODULE_META[selectedMode as TestModuleKey].label}`
                      : 'Start Live Observe'}
                  </span>
                </button>
              </div>
            </div>
          </section>
        </form>

        {/* Compact Shortcut Cheat-Sheet */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-600">
          <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center">
              <h3 className="font-display text-xs font-semibold text-slate-900">
                Primary Scoring Keys
              </h3>
            </div>
            <div className="p-3.5 grid grid-cols-2 gap-2 font-mono">
              {[
                { key: '0', label: 'Red', hex: '#ef4444', note: '0%' },
                { key: '1', label: 'Orange', hex: '#f97316', note: '17%' },
                { key: '2', label: 'Green', hex: '#22c55e', note: 'Probe' },
                { key: '3', label: 'Purple', hex: '#a855f7', note: '100%' },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/70"
                >
                  <span className="flex items-center gap-2">
                    <kbd className="w-5 h-5 rounded bg-white border border-slate-300 text-slate-800 flex items-center justify-center text-[11px] font-bold">
                      {item.key}
                    </kbd>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.hex }}
                    />
                    <span className="font-sans font-medium text-slate-800">
                      {item.label}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-500">{item.note}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center">
              <h3 className="font-display text-xs font-semibold text-slate-900">
                Green Probe Flow Keys
              </h3>
            </div>
            <div className="p-3.5 space-y-1.5 font-mono">
              {[
                { keys: 'F / 1', label: 'Fail (Yellow)', hex: '#facc15', note: 'Finalize, n stays' },
                { keys: 'C / 2', label: 'Continue (Blue)', hex: '#38bdf8', note: 'n + 1, stay open' },
                { keys: 'D / 3 / ↵', label: 'Done (Indigo)', hex: '#6366f1', note: 'n + 1, finalize' },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/70"
                >
                  <span className="flex items-center gap-2">
                    <kbd className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-800 text-[10px] font-bold">
                      {item.keys}
                    </kbd>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: item.hex }}
                    />
                    <span className="font-sans font-medium text-slate-800">
                      {item.label}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-500 font-sans">
                    {item.note}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
