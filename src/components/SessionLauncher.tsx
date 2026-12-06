import React, { useEffect, useState } from 'react';
import {
  Check,
  LayoutGrid,
  List,
  Play,
  Plus,
  UserPlus,
  Users,
} from 'lucide-react';
import { ObserveSession, Student } from '../types/scoring';
import { computeMetrics, formatNum, SPECTRUM_META } from '../lib/metrics';

interface SessionLauncherProps {
  students: Student[];
  sessions: ObserveSession[];
  onAddStudent: (name: string) => Promise<Student | null>;
  onStartSession: (studentIds: string[], title: string) => void;
}

export const SessionLauncher: React.FC<SessionLauncherProps> = ({
  students,
  sessions,
  onAddStudent,
  onStartSession,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    students.slice(0, 2).map((s) => s.id)
  );
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [sessionTitle, setSessionTitle] = useState(() => {
    const nextDay = sessions.length + 1;
    return `Day ${nextDay}`;
  });
  const [newStudentName, setNewStudentName] = useState('');
  const [isAddingStudent, setIsAddingStudent] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [selectionHint, setSelectionHint] = useState<string | null>(null);

  // Keep selectedIds valid when switching teacher accounts or deleting students
  useEffect(() => {
    const validIds = new Set(students.map((s) => s.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      if (filtered.length > 0) return filtered;
      return students.slice(0, 2).map((s) => s.id);
    });
  }, [students]);

  useEffect(() => {
    setSessionTitle(`Day ${sessions.length + 1}`);
  }, [sessions.length]);

  const toggleStudent = (id: string) => {
    setSelectionHint(null);
    setSelectedIds((prev) => {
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
      if (created && selectedIds.length < 2) {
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

  const handleStart = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) return;
    onStartSession(
      selectedIds,
      sessionTitle.trim() || `Day ${sessions.length + 1}`
    );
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

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Compact Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Live Session Launcher
            </h1>
            <p className="text-xs text-slate-500">
              Select 1 or 2 of your students to enter full-screen dark Live Observe mode
            </p>
          </div>
          <div className="flex items-center gap-2 font-mono text-xs text-slate-500 tabular-nums">
            <span>{selectedIds.length} / 2 selected</span>
            <span aria-hidden="true">·</span>
            <span>
              {selectedIds.length === 2 ? 'Split-screen mode' : 'Single-focus mode'}
            </span>
          </div>
        </div>

        <form onSubmit={handleStart} className="space-y-3">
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

          {/* Session Title & Launch Panel */}
          <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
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
                  onChange={(e) => setSessionTitle(e.target.value)}
                  placeholder="e.g. Day 4 — Guided Fluency"
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs text-slate-500">
                  <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>
                    {selectedIds.length === 0
                      ? 'Pick 1–2 students'
                      : selectedIds
                          .map((id) => students.find((s) => s.id === id)?.name)
                          .filter(Boolean)
                          .join(' + ')}
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={selectedIds.length === 0}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2 text-xs font-semibold rounded-xl bg-red-700 hover:bg-red-800 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 shadow-xs"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Start Live Observe</span>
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
