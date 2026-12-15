import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Check,
  ClipboardCheck,
  Pencil,
  Play,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ObserveSession, Student, UserAccount } from '../types/scoring';
import {
  computeMetrics,
  SPECTRUM_META,
  SPECTRUM_ORDER,
} from '../lib/metrics';

interface MyStudentsViewProps {
  currentUserId?: string;
  isAdmin?: boolean;
  teachers?: UserAccount[];
  totalStudentCount?: number;
  teacherStudentCounts?: Record<string, number>;
  selectedTeacherId?: string | 'all';
  onSelectTeacherId?: (teacherId: string | 'all') => void;
  students: Student[];
  sessions: ObserveSession[];
  onCreateStudent: (name: string) => Promise<Student | null>;
  onRenameStudent: (studentId: string, newName: string) => Promise<void>;
  onDeleteStudent: (studentId: string) => Promise<void>;
  onScoreLiveStudent: (studentId: string) => void;
  onOpenStudentAnalysis: (studentId: string) => void;
  onOpenStudentResults?: (studentId: string) => void;
}

export const MyStudentsView: React.FC<MyStudentsViewProps> = ({
  currentUserId,
  isAdmin = false,
  teachers = [],
  totalStudentCount,
  teacherStudentCounts,
  selectedTeacherId = 'all',
  onSelectTeacherId,
  students,
  sessions,
  onCreateStudent,
  onRenameStudent,
  onDeleteStudent,
  onScoreLiveStudent,
  onOpenStudentAnalysis,
  onOpenStudentResults,
}) => {
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [savingStudentId, setSavingStudentId] = useState<string | null>(null);
  const [deletingStudentId, setDeletingStudentId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const teacherById = useMemo(() => {
    const map = new Map<string, UserAccount>();
    for (const teacher of teachers) {
      map.set(teacher.id, teacher);
    }
    return map;
  }, [teachers]);

  const selectedTeacher =
    selectedTeacherId !== 'all' ? teacherById.get(selectedTeacherId) : undefined;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || isCreating) return;
    setActionError(null);
    setIsCreating(true);
    try {
      const created = await onCreateStudent(trimmed);
      if (created) {
        setNewName('');
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to create student.'
      );
    } finally {
      setIsCreating(false);
    }
  };

  const startEdit = (student: Student) => {
    setEditingId(student.id);
    setEditingName(student.name);
    setConfirmDeleteId(null);
    setActionError(null);
  };

  const saveEdit = async (studentId: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setEditingId(null);
      setEditingName('');
      return;
    }
    if (savingStudentId) return;
    setActionError(null);
    setSavingStudentId(studentId);
    try {
      await onRenameStudent(studentId, trimmed);
      setEditingId(null);
      setEditingName('');
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to rename student.'
      );
    } finally {
      setSavingStudentId(null);
    }
  };

  const getStudentSummary = (studentId: string) => {
    const studentSessions = sessions.filter((s) =>
      s.attempts.some((a) => a.studentId === studentId && a.status === 'finalized')
    );
    const allAttempts = studentSessions.flatMap((s) =>
      s.attempts.filter((a) => a.studentId === studentId && a.status === 'finalized')
    );
    const overall = computeMetrics(allAttempts);

    // Per-session RFCs for min–max range when > 1 session
    const sessionRfcs = studentSessions
      .map((s) =>
        computeMetrics(
          s.attempts.filter(
            (a) => a.studentId === studentId && a.status === 'finalized'
          )
        ).rfc
      )
      .filter((v): v is number => v !== null);

    const avgRfc =
      sessionRfcs.length > 0
        ? sessionRfcs.reduce((sum, v) => sum + v, 0) / sessionRfcs.length
        : overall.rfc;
    const minRfc = sessionRfcs.length > 1 ? Math.min(...sessionRfcs) : null;
    const maxRfc = sessionRfcs.length > 1 ? Math.max(...sessionRfcs) : null;

    return {
      sessionCount: studentSessions.length,
      overall,
      avgRfc,
      minRfc,
      maxRfc,
    };
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900">
              My Students
            </h1>
            <p className="text-xs text-slate-500">
              {isAdmin
                ? selectedTeacher
                  ? `Viewing ${selectedTeacher.name} (${selectedTeacher.username})'s students across saved sessions`
                  : "Viewing all teachers' students across saved sessions"
                : 'Real RFC, %c, and 7-color spectrum summaries across your saved sessions'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            {isAdmin && (
              <>
                <label className="sr-only" htmlFor="students-teacher-select">
                  Filter by teacher
                </label>
                <select
                  id="students-teacher-select"
                  aria-label="Filter by teacher"
                  value={selectedTeacherId}
                  onChange={(e) => onSelectTeacherId?.(e.target.value)}
                  className="max-w-full min-w-0 px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-red-700"
                >
                  <option value="all">
                    All Teachers ({totalStudentCount ?? students.length})
                  </option>
                  {teachers.map((t) => {
                    const count =
                      teacherStudentCounts?.[t.id] ??
                      students.filter((s) => s.teacherId === t.id).length;
                    return (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.username})
                        {t.status === 'inactive' ? ' (Inactive)' : ''} ({count})
                      </option>
                    );
                  })}
                </select>
              </>
            )}
            <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {students.length} {students.length === 1 ? 'student' : 'students'}
            </span>
          </div>
        </div>

        {/* Add Student Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Add Student
            </h2>
            <span className="text-[11px] text-slate-400">
              {isAdmin
                ? 'Adds to your own account'
                : 'Private to your teacher account'}
            </span>
          </div>
          <form
            onSubmit={handleAdd}
            className="p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="relative flex-1 max-w-md">
              <UserPlus className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Enter student name..."
                aria-label="New student name"
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
              />
            </div>
            <button
              type="submit"
              disabled={!newName.trim() || isCreating}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isCreating ? 'Adding...' : 'Add Student'}</span>
            </button>
          </form>
        </section>

        {actionError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
          >
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Student Roster Cards with RFC, %c, and Mini 7-Color Spectrum Bar */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Student Roster
            </h2>
            <span className="text-[11px] text-slate-400">
              Score Live or inspect full Analysis
            </span>
          </div>

          {students.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-400 mx-auto flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <div className="font-display text-sm font-semibold text-slate-900">
                {isAdmin && selectedTeacher
                  ? `No students for ${selectedTeacher.name} yet`
                  : 'No students in your roster yet'}
              </div>
              <p className="text-xs text-slate-500">
                {isAdmin && selectedTeacher
                  ? 'Select another teacher or add a student to your own account above.'
                  : 'Add your first student above to start running Live Observe sessions.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {students.map((student) => {
                const { sessionCount, overall, avgRfc, minRfc, maxRfc } =
                  getStudentSummary(student.id);
                const bandMeta = overall.percentCBand
                  ? SPECTRUM_META[overall.percentCBand]
                  : null;
                const isEditing = editingId === student.id;
                const isDeleting = confirmDeleteId === student.id;
                const isOwnedByCurrentUser =
                  !currentUserId || student.teacherId === currentUserId;
                const owner = teacherById.get(student.teacherId);
                const ownerLabel = owner
                  ? `${owner.name}${owner.id === currentUserId ? ' (You)' : ''}${owner.status === 'inactive' ? ' · Inactive' : ''}`
                  : 'Unknown teacher';
                const initials = student.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();

                return (
                  <div
                    key={student.id}
                    className="p-4 hover:bg-slate-50/60 transition-colors space-y-3"
                  >
                    {/* Top Row: Identity + Metrics Summary + Quick Actions */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      {/* Identity & Counts */}
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="h-9 w-9 rounded-xl bg-red-50 border border-red-100 text-red-800 font-display text-xs font-bold flex items-center justify-center shrink-0">
                          {initials}
                        </span>
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5 max-w-xs">
                              <input
                                type="text"
                                autoFocus
                                value={editingName}
                                onChange={(e) => setEditingName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') saveEdit(student.id);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                                className="flex-1 px-2.5 py-1 text-xs bg-white border border-red-700 rounded-md text-slate-900 focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={savingStudentId === student.id}
                                onClick={() => void saveEdit(student.id)}
                                aria-label="Save student name"
                                className="p-1.5 rounded-md bg-red-700 text-white hover:bg-red-800 disabled:opacity-50"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={savingStudentId === student.id}
                                onClick={() => setEditingId(null)}
                                aria-label="Cancel rename"
                                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 disabled:opacity-50"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="font-display text-sm font-bold text-slate-900 truncate">
                                {student.name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                  {sessionCount}{' '}
                                  {sessionCount === 1 ? 'session' : 'sessions'}{' '}
                                  · {overall.finalizedCount} finalized
                                </span>
                                {isAdmin && (
                                  <span className="inline-flex items-center rounded-md bg-slate-100 border border-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                    Teacher: {ownerLabel}
                                  </span>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Real Telemetry: Avg RFC (with min–max range) + Avg %c with nearest spectrum pill */}
                      <div className="flex flex-wrap items-center gap-3 sm:gap-5">
                        {/* Avg RFC */}
                        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                          <span className="text-xs font-semibold text-slate-900">
                            RFC{' '}
                            {avgRfc !== null
                              ? `${Math.round(avgRfc * 100)}%`
                              : '—'}
                          </span>
                          {minRfc !== null && maxRfc !== null && (
                            <span className="text-[11px] text-slate-400">
                              ({Math.round(minRfc * 100)}–{Math.round(maxRfc * 100)}%)
                            </span>
                          )}
                        </div>

                        {/* Avg %c + Nearest 7-Color Spectrum Pill */}
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <span className="text-xs font-semibold text-slate-900">
                            %c{' '}
                            {overall.percentC !== null
                              ? `${Math.round(overall.percentC)}%`
                              : '—'}
                          </span>
                          {bandMeta && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold border"
                              style={{
                                backgroundColor: bandMeta.subtleBg,
                                color: bandMeta.subtleText,
                                borderColor: bandMeta.borderColor,
                              }}
                            >
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: bandMeta.hex }}
                              />
                              <span>{bandMeta.label}</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Quick Action Buttons */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isDeleting && isOwnedByCurrentUser ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingStudentId === student.id}
                              onClick={async () => {
                                setActionError(null);
                                setDeletingStudentId(student.id);
                                try {
                                  await onDeleteStudent(student.id);
                                  setConfirmDeleteId(null);
                                } catch (err) {
                                  setActionError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to delete student.'
                                  );
                                } finally {
                                  setDeletingStudentId(null);
                                }
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-red-700 text-white text-[11px] font-semibold hover:bg-red-800 disabled:opacity-50"
                            >
                              {deletingStudentId === student.id
                                ? 'Deleting...'
                                : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingStudentId === student.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <>
                            {isOwnedByCurrentUser && (
                              <button
                                type="button"
                                onClick={() => onScoreLiveStudent(student.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-700 text-white hover:bg-red-800 text-[11px] font-semibold transition-colors whitespace-nowrap"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Score Live</span>
                              </button>
                            )}
                            {onOpenStudentResults && (
                              <button
                                type="button"
                                onClick={() => onOpenStudentResults(student.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-[11px] font-semibold transition-colors whitespace-nowrap"
                              >
                                <ClipboardCheck className="w-3 h-3 text-slate-600" />
                                <span>Results</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenStudentAnalysis(student.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-800 hover:bg-red-100 text-[11px] font-semibold transition-colors whitespace-nowrap"
                            >
                              <BarChart3 className="w-3 h-3 text-red-700" />
                              <span>Analysis</span>
                            </button>
                            {isOwnedByCurrentUser && (
                              <>
                                <button
                                  type="button"
                                  aria-label={`Rename ${student.name}`}
                                  onClick={() => startEdit(student)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Delete ${student.name}`}
                                  onClick={() => {
                                    setEditingId(null);
                                    setConfirmDeleteId(student.id);
                                  }}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Compact Mini 7-Color Spectrum Bar */}
                    <div className="flex items-center gap-2.5">
                      <div className="flex-1 h-2 rounded-full overflow-hidden flex bg-slate-100 border border-slate-200/70">
                        {overall.breakdown.N_total > 0 ? (
                          SPECTRUM_ORDER.map((color) => {
                            const count = overall.breakdown.byColor[color];
                            if (count === 0) return null;
                            const pct =
                              (count / overall.breakdown.N_total) * 100;
                            const meta = SPECTRUM_META[color];
                            return (
                              <div
                                key={color}
                                title={`${meta.label}: ${count} steps (${pct.toFixed(1)}%)`}
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: meta.hex,
                                }}
                                className="h-full"
                              />
                            );
                          })
                        ) : (
                          <div className="w-full h-full bg-slate-100" />
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                        N={overall.breakdown.N_total}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
