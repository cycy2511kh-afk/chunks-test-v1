import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Grid3X3,
  Keyboard,
  Map as MapIcon,
  X,
} from 'lucide-react';
import { Attempt, Student } from '../types/scoring';
import {
  computeMetrics,
  formatNum,
  getAttemptChunkDepth,
  getExpandedStepsForAttempt,
  SPECTRUM_META,
  SPECTRUM_ORDER,
} from '../lib/metrics';

interface ModalBackdropProps {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  onClose: () => void;
  maxWidthClass?: string;
  children: React.ReactNode;
}

const ModalBackdrop: React.FC<ModalBackdropProps> = ({
  title,
  subtitle,
  icon,
  onClose,
  maxWidthClass = 'max-w-2xl',
  children,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`w-full ${maxWidthClass} bg-slate-900 border border-white/15 rounded-2xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col text-slate-100`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-indigo-300 shrink-0">{icon}</span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-white truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="text-xs text-slate-400 truncate">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 1. Dynamic Question Map Modal (H) — starts at Q1 only, grows organically   */
/* -------------------------------------------------------------------------- */
interface QuestionMapModalProps {
  students: Student[];
  attempts: Attempt[];
  currentQuestionByStudent: Record<string, number>;
  maxQuestionByStudent: Record<string, number>;
  onJumpToQuestion: (studentId: string, questionNumber: number) => void;
  onClose: () => void;
}

export const QuestionMapModal: React.FC<QuestionMapModalProps> = ({
  students,
  attempts,
  currentQuestionByStudent,
  maxQuestionByStudent,
  onJumpToQuestion,
  onClose,
}) => {
  return (
    <ModalBackdrop
      title="Question Map"
      subtitle="Click any question to jump directly to it"
      icon={<MapIcon className="w-4 h-4" />}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-6">
        {students.map((student) => {
          const studentAttempts = new Map<number, Attempt>(
            attempts
              .filter((a) => a.studentId === student.id)
              .map((a) => [a.questionNumber, a])
          );
          const currentQ = currentQuestionByStudent[student.id] ?? 1;
          const maxQ = Math.max(
            1,
            currentQ,
            maxQuestionByStudent[student.id] ?? 1,
            ...Array.from(studentAttempts.keys())
          );
          const questionNumbers = Array.from({ length: maxQ }, (_, i) => i + 1);
          const finalizedCount = Array.from(studentAttempts.values()).filter(
            (a) => a.status === 'finalized'
          ).length;

          return (
            <div key={student.id} className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-display font-semibold text-sm text-white">
                  {student.name}
                </span>
                <span className="font-mono text-slate-400 tabular-nums">
                  Q{currentQ}/{maxQ} · {finalizedCount}/{maxQ} done
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {questionNumbers.map((qNum) => {
                  const att = studentAttempts.get(qNum);
                  const isCurrent = currentQ === qNum;
                  const isProbeOpen = att?.status === 'probe_open';
                  const meta = att ? SPECTRUM_META[att.effectiveColor] : null;
                  const depth = att ? getAttemptChunkDepth(att) : null;

                  return (
                    <button
                      key={qNum}
                      type="button"
                      onClick={() => {
                        onJumpToQuestion(student.id, qNum);
                        onClose();
                      }}
                      className={`relative h-11 min-w-[3.25rem] px-2 rounded-xl border flex flex-col items-center justify-center font-mono text-xs transition-transform active:scale-95 ${
                        isCurrent
                          ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900 border-white'
                          : 'border-white/10 hover:border-white/35'
                      }`}
                      style={
                        att && meta
                          ? {
                              backgroundColor: isProbeOpen
                                ? 'rgba(34, 197, 94, 0.22)'
                                : meta.hex,
                              color: isProbeOpen ? '#86efac' : meta.textOnColor,
                              borderColor: isProbeOpen
                                ? SPECTRUM_META.green.hex
                                : meta.hex,
                            }
                          : {
                              backgroundColor: 'rgba(255,255,255,0.05)',
                              color: '#94a3b8',
                            }
                      }
                    >
                      <span className="font-semibold tabular-nums">Q{qNum}</span>
                      {depth !== null && (
                        <span className="text-[10px] opacity-90 tabular-nums">
                          {isProbeOpen ? `n=${depth}*` : `n=${depth}`}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </ModalBackdrop>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Observe Heatmap Popup (supports single-student or all-student view)     */
/* -------------------------------------------------------------------------- */
interface ObserveHeatmapModalProps {
  students: Student[];
  focusStudentId: string | null;
  attempts: Attempt[];
  currentQuestionByStudent: Record<string, number>;
  maxQuestionByStudent: Record<string, number>;
  onJumpToQuestion: (studentId: string, questionNumber: number) => void;
  onClose: () => void;
}

export const ObserveHeatmapModal: React.FC<ObserveHeatmapModalProps> = ({
  students,
  focusStudentId,
  attempts,
  currentQuestionByStudent,
  maxQuestionByStudent,
  onJumpToQuestion,
  onClose,
}) => {
  const visibleStudents = focusStudentId
    ? students.filter((s) => s.id === focusStudentId)
    : students;

  return (
    <ModalBackdrop
      title={
        visibleStudents.length === 1
          ? `${visibleStudents[0].name} — Observe Heatmap`
          : 'Observe Heatmap'
      }
      subtitle="Color-coded questions and expanded probe steps"
      icon={<Grid3X3 className="w-4 h-4" />}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        {/* Compact Legend */}
        <div className="flex flex-wrap items-center gap-3 pb-3 border-b border-white/10 text-[11px] text-slate-300">
          {SPECTRUM_ORDER.map((color) => (
            <span key={color} className="inline-flex items-center gap-1.5 font-mono">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: SPECTRUM_META[color].hex }}
              />
              <span>{SPECTRUM_META[color].label}</span>
            </span>
          ))}
        </div>

        {visibleStudents.map((student) => {
          const studentAttemptsList = attempts
            .filter((a) => a.studentId === student.id)
            .sort((a, b) => a.questionNumber - b.questionNumber);
          const attemptByQ = new Map<number, Attempt>(
            studentAttemptsList.map((a) => [a.questionNumber, a])
          );
          const currentQ = currentQuestionByStudent[student.id] ?? 1;
          const maxQ = Math.max(
            1,
            currentQ,
            maxQuestionByStudent[student.id] ?? 1,
            ...Array.from(attemptByQ.keys())
          );
          const questionNumbers = Array.from({ length: maxQ }, (_, i) => i + 1);
          const metrics = computeMetrics(studentAttemptsList);

          return (
            <div key={student.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-display font-semibold text-sm text-white">
                  {student.name}
                </span>
                <div className="flex items-center gap-2.5 text-xs font-mono text-slate-400 tabular-nums">
                  <span>
                    {metrics.finalizedCount}/{maxQ} done
                  </span>
                  <span>·</span>
                  <span>N={metrics.breakdown.N_total}</span>
                  <span>·</span>
                  <span>
                    RFC {metrics.rfc !== null ? `${Math.round(metrics.rfc * 100)}%` : '—'}
                  </span>
                  <span>·</span>
                  <span>
                    %c {metrics.percentC !== null ? `${metrics.percentC.toFixed(1)}%` : '—'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {questionNumbers.map((qNum) => {
                  const att = attemptByQ.get(qNum);
                  const isCurrent = currentQ === qNum;
                  const steps = att ? getExpandedStepsForAttempt(att) : [];
                  const meta = att ? SPECTRUM_META[att.effectiveColor] : null;
                  const depth = att ? getAttemptChunkDepth(att) : null;
                  const isOpen = att?.status === 'probe_open';

                  return (
                    <button
                      key={qNum}
                      type="button"
                      onClick={() => {
                        onJumpToQuestion(student.id, qNum);
                        onClose();
                      }}
                      title={
                        att
                          ? `Q${qNum}: ${steps
                              .map((s) => SPECTRUM_META[s].label)
                              .join(' → ')}${depth ? ` (n=${depth})` : ''}`
                          : `Q${qNum}: Unscored`
                      }
                      className={`rounded-xl border overflow-hidden text-left transition-colors bg-slate-950 ${
                        isCurrent
                          ? 'border-white ring-1 ring-white'
                          : 'border-white/15 hover:border-white/40'
                      }`}
                    >
                      <div
                        className="h-9 px-2 flex items-center justify-between font-mono text-xs font-semibold"
                        style={
                          att && meta
                            ? {
                                backgroundColor: isOpen
                                  ? 'rgba(34, 197, 94, 0.25)'
                                  : meta.hex,
                                color: isOpen ? '#86efac' : meta.textOnColor,
                              }
                            : {
                                backgroundColor: 'rgba(255,255,255,0.04)',
                                color: '#94a3b8',
                              }
                        }
                      >
                        <span>Q{qNum}</span>
                        {depth !== null && (
                          <span className="text-[10px]">
                            {isOpen ? `n=${depth}*` : `n=${depth}`}
                          </span>
                        )}
                      </div>
                      <div className="flex h-2 w-full bg-slate-900">
                        {steps.length > 0 ? (
                          steps.map((stepColor, idx) => (
                            <span
                              key={`${qNum}_${idx}`}
                              className="flex-1 h-full"
                              style={{ backgroundColor: SPECTRUM_META[stepColor].hex }}
                            />
                          ))
                        ) : (
                          <span className="flex-1 h-full bg-white/5" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </ModalBackdrop>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Keyboard Shortcuts Modal (?)                                            */
/* -------------------------------------------------------------------------- */
export const KeyboardShortcutsModal: React.FC<{ onClose: () => void }> = ({
  onClose,
}) => {
  const sections = [
    {
      title: 'Primary Scoring (Active Student)',
      items: [
        { key: '0', desc: 'Red (0%) — Finalize directly' },
        { key: '1', desc: 'Orange (17%) — Finalize directly' },
        { key: '2', desc: 'Green (50%) — Open Probe Flow (n = 1)' },
        { key: '3', desc: 'Purple (100%) — Finalize mastery directly' },
      ],
    },
    {
      title: 'Green Probe Flow (When Probe Is Open)',
      items: [
        { key: 'F  /  1', desc: 'Fail (Yellow · 34%) — Finalize yellow, probeEventCount unchanged' },
        { key: 'C  /  2', desc: 'Continue (Blue · 67%) — Increment n (+1), stay in probe flow' },
        { key: 'D  /  3  /  Enter', desc: 'Done (Indigo · 84%) — Increment n (+1), finalize indigo' },
        { key: 'Esc', desc: 'Cancel open probe without finalizing' },
      ],
    },
    {
      title: 'Navigation & Workspace',
      items: [
        { key: 'Tab', desc: 'Switch active student in 2-student split-screen' },
        { key: '←  /  →', desc: 'Previous / Next question for active student' },
        { key: 'H', desc: 'Open Question Map modal' },
        { key: '?', desc: 'Toggle Keyboard Shortcuts reference' },
        { key: 'M', desc: 'Toggle audio feedback mute' },
      ],
    },
  ];

  return (
    <ModalBackdrop
      title="Keyboard Shortcuts"
      subtitle="Zero-mouse rapid observation controls"
      icon={<Keyboard className="w-4 h-4" />}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5">
        {sections.map((section) => (
          <div key={section.title}>
            <h3 className="text-xs font-semibold text-slate-400 mb-2">
              {section.title}
            </h3>
            <div className="border border-white/10 rounded-xl divide-y divide-white/10 bg-white/[0.02]">
              {section.items.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-4 px-3.5 py-2.5 text-xs"
                >
                  <span className="text-slate-200">{item.desc}</span>
                  <kbd className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-white whitespace-nowrap shrink-0">
                    {item.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ModalBackdrop>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Session Summary & Save Modal                                            */
/* -------------------------------------------------------------------------- */
interface SessionSummaryModalProps {
  title: string;
  students: Student[];
  attempts: Attempt[];
  onSaveAndViewAnalysis: () => Promise<void> | void;
  onDiscardSession: () => Promise<void> | void;
  onClose: () => void;
}

export const SessionSummaryModal: React.FC<SessionSummaryModalProps> = ({
  title,
  students,
  attempts,
  onSaveAndViewAnalysis,
  onDiscardSession,
  onClose,
}) => {
  const [isSaving, setIsSaving] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const overall = computeMetrics(attempts);
  const openProbes = attempts.filter((a) => a.status === 'probe_open');

  const handleSave = async () => {
    if (isSaving || isDiscarding || overall.finalizedCount === 0) return;
    setSaveError(null);
    setIsSaving(true);
    try {
      await onSaveAndViewAnalysis();
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Failed to save session. Please try again.'
      );
      setIsSaving(false);
    }
  };

  const handleDiscard = async () => {
    if (isSaving || isDiscarding) return;
    setIsDiscarding(true);
    try {
      await onDiscardSession();
    } catch {
      setIsDiscarding(false);
    }
  };

  return (
    <ModalBackdrop
      title="Session Summary"
      subtitle={`${title} · ${students.map((s) => s.name).join(' & ')}`}
      icon={<CheckCircle2 className="w-4 h-4 text-emerald-400" />}
      onClose={() => {
        if (!isSaving && !isDiscarding) onClose();
      }}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        {saveError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-500/15 border border-red-400/30 text-red-200 text-xs"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{saveError}</span>
          </div>
        )}
        {openProbes.length > 0 && (
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed">
              <strong className="font-semibold text-amber-100">
                {openProbes.length} unfinalized{' '}
                {openProbes.length === 1 ? 'probe is' : 'probes are'} still open.
              </strong>{' '}
              Open probes (
              {openProbes
                .map((p) => {
                  const sName =
                    students.find((s) => s.id === p.studentId)?.name ?? 'Student';
                  return `${sName} Q${p.questionNumber}`;
                })
                .join(', ')}
              ) will not be counted in finalized metrics unless you go back and finalize them with Fail (F) or Done (D).
            </div>
          </div>
        )}

        {overall.finalizedCount === 0 && (
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-white/5 border border-white/10 text-slate-300 text-xs">
            <AlertTriangle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              No finalized attempts have been recorded yet. Score at least one question before saving.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] text-slate-400">Finalized</div>
            <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
              {overall.finalizedCount}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] text-slate-400">N_total Steps</div>
            <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
              {overall.breakdown.N_total}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] text-slate-400">Max Chunks (n)</div>
            <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
              {overall.nDepthMax ?? '—'}
            </div>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.04] border border-white/10">
            <div className="text-[11px] text-slate-400">RFC / %c</div>
            <div className="font-mono text-base font-bold text-white tabular-nums mt-2">
              {formatNum(overall.rfc, 2)} ·{' '}
              {overall.percentC !== null ? `${overall.percentC.toFixed(1)}%` : '—'}
            </div>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span className="font-medium text-slate-200">
              7-Color Expanded Step Counts
            </span>
            <span className="font-mono tabular-nums">
              {overall.breakdown.primaryRecords} + {overall.breakdown.probeRecords} ={' '}
              {overall.breakdown.N_total}
            </span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {SPECTRUM_ORDER.map((color) => {
              const meta = SPECTRUM_META[color];
              const count = overall.breakdown.byColor[color];
              return (
                <div
                  key={color}
                  className="rounded-xl border border-white/10 p-2 text-center bg-white/[0.03]"
                >
                  <div
                    className="w-full h-1.5 rounded-full mb-1.5"
                    style={{ backgroundColor: meta.hex }}
                  />
                  <div className="font-mono text-base font-bold text-white tabular-nums">
                    {count}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate">{meta.label}</div>
                </div>
              );
            })}
          </div>
        </div>

        {students.length > 1 && (
          <div className="border border-white/10 rounded-xl divide-y divide-white/10 bg-white/[0.02]">
            {students.map((student) => {
              const m = computeMetrics(
                attempts.filter((a) => a.studentId === student.id)
              );
              return (
                <div
                  key={student.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                >
                  <span className="font-medium text-white">{student.name}</span>
                  <div className="flex items-center gap-3 font-mono tabular-nums text-slate-300">
                    <span>{m.finalizedCount} done</span>
                    <span>N={m.breakdown.N_total}</span>
                    <span>RFC {formatNum(m.rfc, 2)}</span>
                    <span>
                      %c {m.percentC !== null ? `${m.percentC.toFixed(1)}%` : '—'}
                    </span>
                    <span>max n={m.nDepthMax ?? '—'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={isSaving || isDiscarding}
            onClick={handleDiscard}
            className="px-3.5 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-40 rounded-xl transition-colors"
          >
            {isDiscarding ? 'Discarding...' : 'Discard & Exit'}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isSaving || isDiscarding}
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 rounded-xl transition-colors"
            >
              {openProbes.length > 0 ? 'Go Back' : 'Resume'}
            </button>
            <button
              type="button"
              disabled={overall.finalizedCount === 0 || isSaving || isDiscarding}
              onClick={handleSave}
              className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-all whitespace-nowrap"
            >
              {isSaving ? 'Saving...' : 'Finish & Save'}
            </button>
          </div>
        </div>
      </div>
    </ModalBackdrop>
  );
};
