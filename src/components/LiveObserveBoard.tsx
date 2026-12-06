import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Flag,
  Keyboard,
  LayoutGrid,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Attempt, PrimaryColor, Student } from '../types/scoring';
import {
  computeMetrics,
  getAttemptChunkDepth,
  SPECTRUM_META,
} from '../lib/metrics';
import { playColorClick } from '../lib/color-audio';
import { ConfettiBurst } from './ConfettiBurst';
import {
  KeyboardShortcutsModal,
  ObserveHeatmapModal,
  QuestionMapModal,
  SessionSummaryModal,
} from './ObserveModals';

export interface ActiveLiveSession {
  id: string;
  teacherId: string;
  title: string;
  studentIds: string[];
  startedAt: string;
  attempts: Attempt[];
  activeStudentIndex: number;
  currentQuestionByStudent: Record<string, number>;
  maxQuestionByStudent: Record<string, number>;
}

interface LiveObserveBoardProps {
  session: ActiveLiveSession;
  students: Student[];
  audioMuted: boolean;
  onToggleAudioMuted: () => void;
  onUpdateSession: (updater: (prev: ActiveLiveSession) => ActiveLiveSession) => void;
  onFinishAndSave: () => Promise<void> | void;
  onDiscardSession: () => void;
}

const PRIMARY_LIGHTS: Array<{
  color: PrimaryColor;
  shortcut: string;
  label: string;
  gradientClass: string;
  shadowClass: string;
}> = [
  {
    color: 'red',
    shortcut: '0',
    label: 'Red',
    gradientClass: 'bg-gradient-to-b from-red-400 via-red-500 to-red-700',
    shadowClass: 'observe-dock-color--red',
  },
  {
    color: 'orange',
    shortcut: '1',
    label: 'Orange',
    gradientClass: 'bg-gradient-to-b from-orange-300 via-orange-500 to-orange-700',
    shadowClass: 'observe-dock-color--orange',
  },
  {
    color: 'green',
    shortcut: '2',
    label: 'Green',
    gradientClass: 'bg-gradient-to-b from-emerald-300 via-emerald-500 to-emerald-700',
    shadowClass: 'observe-dock-color--green',
  },
  {
    color: 'purple',
    shortcut: '3',
    label: 'Purple',
    gradientClass: 'bg-gradient-to-b from-fuchsia-300 via-purple-500 to-violet-700',
    shadowClass: 'observe-dock-color--purple',
  },
];

const PROBE_LIGHTS: Array<{
  action: 'fail' | 'continue' | 'done';
  shortcut: string;
  label: string;
  subtext: string;
  buttonClass: string;
}> = [
  {
    action: 'fail',
    shortcut: 'F',
    label: 'Yellow',
    subtext: 'Fail',
    buttonClass:
      'rounded-full border-2 border-yellow-300/60 bg-yellow-950/80 text-yellow-100 hover:bg-yellow-900',
  },
  {
    action: 'continue',
    shortcut: 'C',
    label: 'Blue',
    subtext: 'Continue',
    buttonClass:
      'rounded-full border-2 border-blue-400/60 bg-blue-950/80 text-sky-300 hover:bg-blue-900',
  },
  {
    action: 'done',
    shortcut: 'D',
    label: 'Indigo',
    subtext: 'Done',
    buttonClass:
      'rounded-full border-2 border-indigo-300/60 bg-indigo-950/80 text-indigo-100 hover:bg-indigo-900',
  },
];

function extractDayLabel(title: string): string {
  const match = title.match(/Day\s+\d+/i);
  if (match) return match[0];
  return title.length > 14 ? `${title.slice(0, 14)}…` : title;
}

export const LiveObserveBoard: React.FC<LiveObserveBoardProps> = ({
  session,
  students,
  audioMuted,
  onToggleAudioMuted,
  onUpdateSession,
  onFinishAndSave,
  onDiscardSession,
}) => {
  // Desktop rail collapsed state + mobile overlay drawer state
  const [desktopRailCollapsed, setDesktopRailCollapsed] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [railWidth, setRailWidth] = useState(248);
  const isResizingRef = useRef(false);

  const [showQuestionMap, setShowQuestionMap] = useState(false);
  const [heatmapStudentId, setHeatmapStudentId] = useState<string | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSummary, setShowSummary] = useState(false);

  // Tap flash / ripple glow tracking
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const [confettiTriggerByStudent, setConfettiTriggerByStudent] = useState<
    Record<string, number>
  >({});

  const selectedStudents = useMemo(
    () =>
      session.studentIds
        .map((id) => students.find((s) => s.id === id))
        .filter((s): s is Student => Boolean(s)),
    [session.studentIds, students]
  );

  const isSplit = selectedStudents.length === 2;
  const activeStudent =
    selectedStudents[session.activeStudentIndex] ?? selectedStudents[0];
  const dayPillText = useMemo(() => extractDayLabel(session.title), [session.title]);

  const triggerFlash = useCallback((key: string) => {
    setFlashKey(key);
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlashKey(null);
    }, 300);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const getAttemptFor = useCallback(
    (studentId: string, qNum: number): Attempt | undefined =>
      session.attempts.find(
        (a) => a.studentId === studentId && a.questionNumber === qNum
      ),
    [session.attempts]
  );

  const getMaxQuestionFor = useCallback(
    (studentId: string): number => {
      const currentQ = session.currentQuestionByStudent[studentId] ?? 1;
      const storedMax = session.maxQuestionByStudent[studentId] ?? 1;
      const attemptMax = session.attempts
        .filter((a) => a.studentId === studentId)
        .reduce((acc, a) => Math.max(acc, a.questionNumber), 1);
      return Math.max(1, currentQ, storedMax, attemptMax);
    },
    [session.attempts, session.currentQuestionByStudent, session.maxQuestionByStudent]
  );

  // Desktop rail resize pointer handlers
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isResizingRef.current) return;
      const nextWidth = Math.min(360, Math.max(204, e.clientX));
      setRailWidth(nextWidth);
    };
    const handlePointerUp = () => {
      isResizingRef.current = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, []);

  const focusStudent = useCallback(
    (studentId: string) => {
      const idx = session.studentIds.indexOf(studentId);
      if (idx === -1) return;
      onUpdateSession((prev) =>
        prev.activeStudentIndex === idx
          ? prev
          : { ...prev, activeStudentIndex: idx }
      );
    },
    [session.studentIds, onUpdateSession]
  );

  const jumpToQuestion = useCallback(
    (studentId: string, questionNumber: number) => {
      const safeQ = Math.max(1, questionNumber);
      const idx = session.studentIds.indexOf(studentId);
      onUpdateSession((prev) => ({
        ...prev,
        activeStudentIndex: idx >= 0 ? idx : prev.activeStudentIndex,
        currentQuestionByStudent: {
          ...prev.currentQuestionByStudent,
          [studentId]: safeQ,
        },
        maxQuestionByStudent: {
          ...prev.maxQuestionByStudent,
          [studentId]: Math.max(prev.maxQuestionByStudent[studentId] ?? 1, safeQ),
        },
      }));
    },
    [onUpdateSession, session.studentIds]
  );

  const handlePrimaryScore = useCallback(
    (studentId: string, color: PrimaryColor) => {
      const idx = session.studentIds.indexOf(studentId);
      const nowIso = new Date().toISOString();
      triggerFlash(`${studentId}:${color}:${Date.now()}`);

      if (!audioMuted) {
        playColorClick(color);
      }

      if (color === 'purple') {
        setConfettiTriggerByStudent((prev) => ({
          ...prev,
          [studentId]: (prev[studentId] ?? 0) + 1,
        }));
      }

      onUpdateSession((prev) => {
        const qNum = prev.currentQuestionByStudent[studentId] ?? 1;
        const existingIdx = prev.attempts.findIndex(
          (a) => a.studentId === studentId && a.questionNumber === qNum
        );

        const nextAttempt: Attempt =
          color === 'green'
            ? {
                id:
                  existingIdx >= 0
                    ? prev.attempts[existingIdx].id
                    : crypto.randomUUID(),
                sessionId: prev.id,
                studentId,
                questionNumber: qNum,
                status: 'probe_open',
                enteredProbeFlow: true,
                probeEventCount: 0,
                effectiveColor: 'green',
                timestamp: nowIso,
              }
            : {
                id:
                  existingIdx >= 0
                    ? prev.attempts[existingIdx].id
                    : crypto.randomUUID(),
                sessionId: prev.id,
                studentId,
                questionNumber: qNum,
                status: 'finalized',
                enteredProbeFlow: false,
                probeEventCount: 0,
                effectiveColor: color,
                timestamp: nowIso,
              };

        const nextAttempts = [...prev.attempts];
        if (existingIdx >= 0) {
          nextAttempts[existingIdx] = nextAttempt;
        } else {
          nextAttempts.push(nextAttempt);
        }

        const nextQ = color === 'green' ? qNum : qNum + 1;
        const nextMax = Math.max(prev.maxQuestionByStudent[studentId] ?? 1, nextQ);

        return {
          ...prev,
          activeStudentIndex: idx >= 0 ? idx : prev.activeStudentIndex,
          attempts: nextAttempts,
          currentQuestionByStudent: {
            ...prev.currentQuestionByStudent,
            [studentId]: nextQ,
          },
          maxQuestionByStudent: {
            ...prev.maxQuestionByStudent,
            [studentId]: nextMax,
          },
        };
      });
    },
    [audioMuted, onUpdateSession, session.studentIds, triggerFlash]
  );

  const handleProbeAction = useCallback(
    (studentId: string, action: 'fail' | 'continue' | 'done' | 'cancel') => {
      const idx = session.studentIds.indexOf(studentId);
      const nowIso = new Date().toISOString();
      if (action !== 'cancel') {
        triggerFlash(`${studentId}:${action}:${Date.now()}`);
      }

      onUpdateSession((prev) => {
        const qNum = prev.currentQuestionByStudent[studentId] ?? 1;
        const existingIdx = prev.attempts.findIndex(
          (a) => a.studentId === studentId && a.questionNumber === qNum
        );
        if (existingIdx < 0) return prev;
        const current = prev.attempts[existingIdx];
        if (current.status !== 'probe_open') return prev;

        if (action === 'cancel') {
          const nextAttempts = prev.attempts.filter((_, i) => i !== existingIdx);
          return {
            ...prev,
            activeStudentIndex: idx >= 0 ? idx : prev.activeStudentIndex,
            attempts: nextAttempts,
          };
        }

        const nextAttempts = [...prev.attempts];

        if (action === 'fail') {
          if (!audioMuted) playColorClick('yellow');
          nextAttempts[existingIdx] = {
            ...current,
            status: 'finalized',
            effectiveColor: 'yellow',
            timestamp: nowIso,
          };
          const nextQ = qNum + 1;
          return {
            ...prev,
            activeStudentIndex: idx >= 0 ? idx : prev.activeStudentIndex,
            attempts: nextAttempts,
            currentQuestionByStudent: {
              ...prev.currentQuestionByStudent,
              [studentId]: nextQ,
            },
            maxQuestionByStudent: {
              ...prev.maxQuestionByStudent,
              [studentId]: Math.max(prev.maxQuestionByStudent[studentId] ?? 1, nextQ),
            },
          };
        }

        if (action === 'continue') {
          const nextCount = current.probeEventCount + 1;
          if (!audioMuted) playColorClick('blue');
          nextAttempts[existingIdx] = {
            ...current,
            probeEventCount: nextCount,
            timestamp: nowIso,
          };
          return {
            ...prev,
            activeStudentIndex: idx >= 0 ? idx : prev.activeStudentIndex,
            attempts: nextAttempts,
          };
        }

        // action === 'done'
        if (!audioMuted) playColorClick('indigo');
        nextAttempts[existingIdx] = {
          ...current,
          status: 'finalized',
          probeEventCount: current.probeEventCount + 1,
          effectiveColor: 'indigo',
          timestamp: nowIso,
        };
        const nextQ = qNum + 1;
        return {
          ...prev,
          activeStudentIndex: idx >= 0 ? idx : prev.activeStudentIndex,
          attempts: nextAttempts,
          currentQuestionByStudent: {
            ...prev.currentQuestionByStudent,
            [studentId]: nextQ,
          },
          maxQuestionByStudent: {
            ...prev.maxQuestionByStudent,
            [studentId]: Math.max(prev.maxQuestionByStudent[studentId] ?? 1, nextQ),
          },
        };
      });
    },
    [audioMuted, onUpdateSession, session.studentIds, triggerFlash]
  );

  const handleExitClick = () => {
    if (session.attempts.length === 0) {
      onDiscardSession();
    } else {
      setShowSummary(true);
    }
  };

  // Global keyboard shortcut engine
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTyping) return;

      const anyModalOpen =
        showQuestionMap || showHeatmap || showShortcuts || showSummary || mobileRailOpen;

      if (e.key === 'Escape') {
        if (anyModalOpen) {
          e.preventDefault();
          setShowQuestionMap(false);
          setShowHeatmap(false);
          setShowShortcuts(false);
          setShowSummary(false);
          setMobileRailOpen(false);
          return;
        }
        if (activeStudent) {
          const qNum = session.currentQuestionByStudent[activeStudent.id] ?? 1;
          const att = getAttemptFor(activeStudent.id, qNum);
          if (att?.status === 'probe_open') {
            e.preventDefault();
            handleProbeAction(activeStudent.id, 'cancel');
          }
        }
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }

      if (anyModalOpen) return;

      if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setShowQuestionMap((v) => !v);
        return;
      }

      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        onToggleAudioMuted();
        return;
      }

      if (e.key === 'Tab' && selectedStudents.length > 1) {
        e.preventDefault();
        onUpdateSession((prev) => ({
          ...prev,
          activeStudentIndex:
            (prev.activeStudentIndex + 1) % selectedStudents.length,
        }));
        return;
      }

      if (!activeStudent) return;
      const currentQ = session.currentQuestionByStudent[activeStudent.id] ?? 1;
      const maxQ = getMaxQuestionFor(activeStudent.id);
      const currentAttempt = getAttemptFor(activeStudent.id, currentQ);

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentQ > 1) jumpToQuestion(activeStudent.id, currentQ - 1);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentQ < maxQ) {
          jumpToQuestion(activeStudent.id, currentQ + 1);
        }
        return;
      }

      if (currentAttempt?.status === 'probe_open') {
        if (e.key === 'f' || e.key === 'F' || e.key === '1') {
          e.preventDefault();
          handleProbeAction(activeStudent.id, 'fail');
        } else if (e.key === 'c' || e.key === 'C' || e.key === '2') {
          e.preventDefault();
          handleProbeAction(activeStudent.id, 'continue');
        } else if (
          e.key === 'd' ||
          e.key === 'D' ||
          e.key === '3' ||
          e.key === 'Enter'
        ) {
          e.preventDefault();
          handleProbeAction(activeStudent.id, 'done');
        }
      } else {
        if (e.key === '0') {
          e.preventDefault();
          handlePrimaryScore(activeStudent.id, 'red');
        } else if (e.key === '1') {
          e.preventDefault();
          handlePrimaryScore(activeStudent.id, 'orange');
        } else if (e.key === '2') {
          e.preventDefault();
          handlePrimaryScore(activeStudent.id, 'green');
        } else if (e.key === '3') {
          e.preventDefault();
          handlePrimaryScore(activeStudent.id, 'purple');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeStudent,
    audioMuted,
    getAttemptFor,
    getMaxQuestionFor,
    handlePrimaryScore,
    handleProbeAction,
    jumpToQuestion,
    mobileRailOpen,
    onToggleAudioMuted,
    onUpdateSession,
    selectedStudents.length,
    session.currentQuestionByStudent,
    showHeatmap,
    showQuestionMap,
    showShortcuts,
    showSummary,
  ]);

  const renderRailContent = (isDrawer: boolean) => (
    <div className="flex-1 overflow-y-auto p-3 space-y-4">
      {isDrawer && (
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="font-display text-xs font-semibold text-white">
            Learner Map
          </span>
          <button
            type="button"
            onClick={() => setMobileRailOpen(false)}
            aria-label="Close learner rail"
            className="p-1.5 rounded-lg border border-white/10 bg-white/5 text-slate-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {selectedStudents.map((student, idx) => {
        const isActive = idx === session.activeStudentIndex;
        const currentQ = session.currentQuestionByStudent[student.id] ?? 1;
        const maxQ = getMaxQuestionFor(student.id);
        const dotNumbers = Array.from({ length: maxQ }, (_, i) => i + 1);
        const currentAtt = getAttemptFor(student.id, currentQ);
        const isProbeOpen = currentAtt?.status === 'probe_open';
        const studentAttempts = session.attempts.filter(
          (a) => a.studentId === student.id
        );
        const metrics = computeMetrics(studentAttempts);
        const initials = student.name
          .split(' ')
          .map((p) => p[0])
          .join('')
          .slice(0, 2)
          .toUpperCase();
        const liveN = isProbeOpen
          ? currentAtt.probeEventCount + 1
          : metrics.nDepthMax;

        return (
          <div
            key={student.id}
            onClick={() => focusStudent(student.id)}
            className={`rounded-2xl border p-3 space-y-3 transition-colors cursor-pointer ${
              isActive
                ? 'border-indigo-400/50 bg-indigo-500/10'
                : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`h-7 w-7 rounded-full font-display text-[11px] font-bold flex items-center justify-center shrink-0 ${
                    isActive
                      ? 'bg-indigo-500 text-white'
                      : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="font-display text-xs font-semibold text-white truncate">
                    {student.name}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                    {metrics.finalizedCount}/{maxQ} done
                  </div>
                </div>
              </div>

              <div
                className={`px-2 py-0.5 rounded-lg font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                  isProbeOpen
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : 'bg-white/5 text-slate-300 border border-white/10'
                }`}
              >
                {liveN !== null ? `n=${liveN}` : 'n=—'}
              </div>
            </div>

            {/* Dynamic Circular Dot Heatmap (Starts with ONLY [1]) */}
            <div
              className="flex flex-wrap gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              {dotNumbers.map((qNum) => {
                const att = getAttemptFor(student.id, qNum);
                const isCurrent = currentQ === qNum;
                const isOpen = att?.status === 'probe_open';
                const meta = att ? SPECTRUM_META[att.effectiveColor] : null;
                const depth = att ? getAttemptChunkDepth(att) : null;

                return (
                  <button
                    key={qNum}
                    type="button"
                    onClick={() => {
                      jumpToQuestion(student.id, qNum);
                      if (isDrawer) setMobileRailOpen(false);
                    }}
                    title={`${student.name} Q${qNum}${
                      meta ? ` · ${meta.label}` : ''
                    }${depth ? ` (n=${depth})` : ''}`}
                    className={`h-7 w-7 rounded-full font-mono text-[10px] font-bold flex items-center justify-center tabular-nums transition-transform hover:scale-110 ${
                      isCurrent
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-950'
                        : ''
                    }`}
                    style={
                      att && meta
                        ? {
                            backgroundColor: isOpen
                              ? 'rgba(34, 197, 94, 0.25)'
                              : meta.hex,
                            color: isOpen ? '#86efac' : meta.textOnColor,
                            border: isOpen
                              ? `1.5px solid ${SPECTRUM_META.green.hex}`
                              : 'none',
                          }
                        : {
                            backgroundColor: 'rgba(255, 255, 255, 0.08)',
                            color: '#94a3b8',
                          }
                    }
                  >
                    {qNum}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="observe-root fixed inset-0 z-50 h-[100dvh] max-h-[100dvh] w-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
      {/* Ultra-Slim Dark Top Bar (zero overlap on 390px) */}
      <header className="border-b border-white/10 px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 bg-slate-950">
        {/* Left: Exit + Rail Toggle + Day Badge */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={handleExitClick}
            aria-label="Exit live session"
            title="Exit"
            className="h-8 w-8 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {/* Mobile Drawer Trigger (<640px) */}
          <button
            type="button"
            onClick={() => setMobileRailOpen((o) => !o)}
            aria-label="Toggle learner map drawer"
            className="sm:hidden h-8 w-8 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white flex items-center justify-center transition-colors shrink-0"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>

          {/* Desktop Rail Collapse Toggle (>=640px) */}
          <button
            type="button"
            onClick={() => setDesktopRailCollapsed((c) => !c)}
            aria-label={desktopRailCollapsed ? 'Expand rail' : 'Collapse rail'}
            className="hidden sm:flex h-8 w-8 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 items-center justify-center transition-colors shrink-0"
          >
            {desktopRailCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>

          <span className="rounded-lg border border-white/10 bg-white/5 px-2 py-1 font-display text-xs font-semibold text-white whitespace-nowrap truncate max-w-[96px] sm:max-w-[180px]">
            {dayPillText}
          </span>
        </div>

        {/* Center: Compact Glass Toolbar */}
        <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-1 backdrop-blur-md flex items-center gap-0.5 sm:gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowQuestionMap((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-xl px-2 sm:px-2.5 py-1 text-xs font-medium transition-all whitespace-nowrap ${
              showQuestionMap
                ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5" />
            <span>Map</span>
            <kbd className="hidden sm:inline font-mono text-[10px] opacity-75">H</kbd>
          </button>

          <button
            type="button"
            onClick={() => setShowShortcuts((v) => !v)}
            aria-label="Keyboard shortcuts"
            className={`hidden sm:inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition-all whitespace-nowrap ${
              showShortcuts
                ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>Keys</span>
            <kbd className="font-mono text-[10px] opacity-75">?</kbd>
          </button>

          <button
            type="button"
            onClick={onToggleAudioMuted}
            aria-label={audioMuted ? 'Unmute audio' : 'Mute audio'}
            title={audioMuted ? 'Unmute (M)' : 'Mute (M)'}
            className={`inline-flex items-center justify-center rounded-xl p-1.5 sm:px-2 sm:py-1 text-xs font-medium transition-all ${
              !audioMuted
                ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white'
                : 'text-slate-400 hover:text-white hover:bg-white/5'
            }`}
          >
            {audioMuted ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {/* Right: Finish & Save */}
        <button
          type="button"
          onClick={() => setShowSummary(true)}
          className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 px-2.5 sm:px-3.5 py-1.5 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0"
        >
          <Flag className="w-3.5 h-3.5 hidden sm:inline" />
          <span>Finish &amp; Save</span>
        </button>
      </header>

      {/* Main Dark Stage */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Desktop Collapsible/Resizable Dark Rail (hidden on <640px) */}
        {!desktopRailCollapsed && (
          <aside
            className="hidden sm:flex relative border-r border-white/10 bg-slate-950 flex-col shrink-0 select-none overflow-hidden"
            style={{ width: `${railWidth}px` }}
          >
            {renderRailContent(false)}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize left rail"
              onPointerDown={() => {
                isResizingRef.current = true;
                document.body.style.cursor = 'col-resize';
              }}
              className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-indigo-400/50 transition-colors"
            />
          </aside>
        )}

        {/* Mobile Slide-Over Overlay Drawer (<640px) */}
        {mobileRailOpen && (
          <div
            className="sm:hidden fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex"
            onClick={() => setMobileRailOpen(false)}
          >
            <aside
              className="w-72 max-w-[82vw] h-full bg-slate-950 border-r border-white/15 flex flex-col shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {renderRailContent(true)}
            </aside>
          </div>
        )}

        {/* Primary Scoring Grid:
            - 2 students on mobile portrait (<768px): grid-cols-1 grid-rows-2 fitting 100dvh with ZERO scroll
            - 2 students on landscape/desktop (>=768px): ALWAYS grid-cols-2 grid-rows-1
            - 1 student: centered single column */}
        <main className="flex-1 min-h-0 overflow-hidden p-1.5 sm:p-4 bg-slate-950">
          <div
            className={`h-full min-h-0 grid gap-1.5 sm:gap-4 ${
              isSplit
                ? 'grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1'
                : 'grid-cols-1 grid-rows-1 max-w-xl mx-auto'
            }`}
          >
            {selectedStudents.map((student, idx) => {
              const isActive = idx === session.activeStudentIndex;
              const currentQ = session.currentQuestionByStudent[student.id] ?? 1;
              const maxQ = getMaxQuestionFor(student.id);
              const currentAttempt = getAttemptFor(student.id, currentQ);
              const isProbeOpen = currentAttempt?.status === 'probe_open';

              const studentAttempts = session.attempts.filter(
                (a) => a.studentId === student.id
              );
              const metrics = computeMetrics(studentAttempts);
              const bandMeta = metrics.percentCBand
                ? SPECTRUM_META[metrics.percentCBand]
                : null;

              const initials = student.name
                .split(' ')
                .map((p) => p[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();

              const rfcLabel =
                metrics.rfc !== null ? `RFC ${Math.round(metrics.rfc * 100)}%` : 'RFC —';
              const percentCLabel =
                metrics.percentC !== null
                  ? `%c ${Math.round(metrics.percentC)}%`
                  : '%c —';

              const circleSizeClass = isSplit
                ? 'h-[clamp(3.75rem,7.6dvh,4.35rem)] w-[clamp(3.75rem,7.6dvh,4.35rem)] md:h-[clamp(5.25rem,13.5dvh,7.5rem)] md:w-[clamp(5.25rem,13.5dvh,7.5rem)]'
                : 'h-[clamp(6.75rem,15.5dvh,9rem)] w-[clamp(6.75rem,15.5dvh,9rem)]';

              const primaryTextClass = isSplit
                ? 'text-xs md:text-sm lg:text-base'
                : 'text-[clamp(1.1rem,2.2dvh,1.45rem)]';

              const probeLabelClass = isSplit
                ? 'text-[11px] md:text-sm lg:text-base'
                : 'text-[clamp(1.05rem,2.1dvh,1.4rem)]';

              const probeSubClass = isSplit
                ? 'text-[9px] md:text-[11px]'
                : 'text-xs sm:text-sm';

              return (
                <section
                  key={student.id}
                  onClick={() => focusStudent(student.id)}
                  className={`relative min-h-0 rounded-3xl border shadow-2xl px-3 py-1.5 sm:px-5 sm:py-3.5 flex flex-col justify-between overflow-hidden transition-all cursor-pointer ${
                    isActive
                      ? 'border-indigo-300/70 bg-indigo-500/10 ring-2 ring-indigo-300/40'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/20'
                  }`}
                >
                  <ConfettiBurst
                    triggerKey={confettiTriggerByStudent[student.id] ?? 0}
                  />

                  {/* 1. Compact Header + Top-Right Heatmap Icon Button */}
                  <div className="flex items-start justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                      <div
                        className={`h-7 w-7 sm:h-9 sm:w-9 rounded-full font-display text-[11px] sm:text-xs font-bold flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-indigo-500 text-white'
                            : 'bg-white/10 text-slate-200'
                        }`}
                      >
                        {initials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <h2 className="font-display text-sm sm:text-base font-bold text-white truncate leading-tight">
                            {student.name}
                          </h2>
                          <span className="rounded-full border border-white/15 bg-white/5 px-1.5 py-[1px] font-mono text-[10px] text-slate-300 whitespace-nowrap shrink-0">
                            {dayPillText}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 font-mono tabular-nums">
                          <span className="rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] text-slate-200">
                            {rfcLabel}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] text-slate-200">
                            {bandMeta && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: bandMeta.hex }}
                              />
                            )}
                            <span>{percentCLabel}</span>
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Top-right subtle Heatmap icon button */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setHeatmapStudentId(student.id);
                        setShowHeatmap(true);
                      }}
                      aria-label={`Open ${student.name} heatmap`}
                      title={`${student.name} Heatmap`}
                      className="h-7 w-7 sm:h-8 sm:w-8 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors shrink-0"
                    >
                      <LayoutGrid className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                    </button>
                  </div>

                  {/* 2 & 4. Center: Inline Probe Counter (only if probe open) + Exact Chunks-LMS Vertical Dock */}
                  <div
                    className="flex-1 min-h-0 flex flex-col items-center justify-center gap-1 sm:gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {isProbeOpen && currentAttempt && (
                      <div className="flex items-baseline gap-2 shrink-0">
                        <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                          CHUNKS NUMBER
                        </span>
                        <span className="font-mono text-base sm:text-lg font-bold text-white tabular-nums">
                          {currentAttempt.probeEventCount + 1}
                        </span>
                      </div>
                    )}

                    {/* Vertical Pill Housing */}
                    {isProbeOpen && currentAttempt ? (
                      <div
                        aria-label={`${student.name} probe scoring dock`}
                        className="observe-dock-probe flex flex-col items-center rounded-[3.2rem] border-4 border-slate-600 bg-gradient-to-b from-slate-950 via-slate-800 to-slate-950 p-1.5 md:p-2 gap-1 md:gap-2 shadow-2xl ring-1 ring-black"
                      >
                        {PROBE_LIGHTS.map((light) => {
                          const isFlashing = flashKey?.startsWith(
                            `${student.id}:${light.action}:`
                          );
                          return (
                            <button
                              key={light.action}
                              type="button"
                              onClick={() =>
                                handleProbeAction(student.id, light.action)
                              }
                              aria-label={`${light.label} ${light.subtext} (${light.shortcut})`}
                              title={`${light.label} — ${light.subtext} (${light.shortcut})`}
                              className={`relative ${circleSizeClass} ${light.buttonClass} flex flex-col items-center justify-center leading-tight transition-transform duration-150 active:scale-95 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                                isFlashing ? 'scale-105 brightness-125' : ''
                              }`}
                            >
                              {isFlashing && (
                                <span
                                  aria-hidden="true"
                                  className="dock-ripple-ring pointer-events-none absolute inset-0 rounded-full border-2 border-white/80"
                                />
                              )}
                              <span
                                className={`font-display font-bold ${probeLabelClass}`}
                              >
                                {light.label}
                              </span>
                              <span
                                className={`font-medium opacity-80 ${probeSubClass}`}
                              >
                                {light.subtext}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div
                        aria-label={`${student.name} primary scoring dock`}
                        className="observe-dock-colors flex flex-col items-center rounded-[3.2rem] border-4 border-slate-600 bg-gradient-to-b from-slate-950 via-slate-800 to-slate-950 p-1.5 md:p-2 gap-1 md:gap-2 shadow-2xl ring-1 ring-black"
                      >
                        {PRIMARY_LIGHTS.map((light) => {
                          const isFlashing = flashKey?.startsWith(
                            `${student.id}:${light.color}:`
                          );
                          return (
                            <button
                              key={light.color}
                              type="button"
                              onClick={() =>
                                handlePrimaryScore(student.id, light.color)
                              }
                              aria-label={`${light.label} (${light.shortcut})`}
                              title={`${light.label} (${light.shortcut})`}
                              className={`observe-dock-color ${light.shadowClass} relative ${circleSizeClass} rounded-full border-4 border-slate-950 ${light.gradientClass} text-white flex items-center justify-center transition-transform duration-150 active:scale-95 hover:scale-[1.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                                isFlashing ? 'scale-105 brightness-125' : ''
                              }`}
                            >
                              {isFlashing && (
                                <span
                                  aria-hidden="true"
                                  className="dock-ripple-ring pointer-events-none absolute inset-0 rounded-full border-2 border-white/80"
                                />
                              )}
                              <span
                                className={`font-display font-bold tracking-tight drop-shadow-xs ${primaryTextClass}`}
                              >
                                {light.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 5. Bottom of Dock: Tiny Q1/1 Counter (+ subtle < > in single-student mode) */}
                  <div
                    className="flex items-center justify-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {!isSplit && (
                      <button
                        type="button"
                        disabled={currentQ <= 1}
                        onClick={() => jumpToQuestion(student.id, currentQ - 1)}
                        aria-label="Previous question"
                        className="h-6 w-6 rounded-lg border border-white/10 bg-white/5 text-slate-400 hover:text-white disabled:opacity-25 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowQuestionMap(true)}
                      className="font-mono text-[11px] font-semibold text-slate-400 hover:text-white tabular-nums transition-colors"
                    >
                      Q{currentQ}/{maxQ}
                    </button>

                    {!isSplit && (
                      <button
                        type="button"
                        disabled={currentQ >= maxQ}
                        onClick={() => jumpToQuestion(student.id, currentQ + 1)}
                        aria-label="Next question"
                        className="h-6 w-6 rounded-lg border border-white/10 bg-white/5 text-slate-400 hover:text-white disabled:opacity-25 disabled:cursor-not-allowed flex items-center justify-center transition-colors"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </main>
      </div>

      {/* Modals */}
      {showQuestionMap && (
        <QuestionMapModal
          students={selectedStudents}
          attempts={session.attempts}
          currentQuestionByStudent={session.currentQuestionByStudent}
          maxQuestionByStudent={session.maxQuestionByStudent}
          onJumpToQuestion={jumpToQuestion}
          onClose={() => setShowQuestionMap(false)}
        />
      )}

      {showHeatmap && (
        <ObserveHeatmapModal
          students={selectedStudents}
          focusStudentId={heatmapStudentId}
          attempts={session.attempts}
          currentQuestionByStudent={session.currentQuestionByStudent}
          maxQuestionByStudent={session.maxQuestionByStudent}
          onJumpToQuestion={jumpToQuestion}
          onClose={() => {
            setShowHeatmap(false);
            setHeatmapStudentId(null);
          }}
        />
      )}

      {showShortcuts && (
        <KeyboardShortcutsModal onClose={() => setShowShortcuts(false)} />
      )}

      {showSummary && (
        <SessionSummaryModal
          title={session.title}
          students={selectedStudents}
          attempts={session.attempts}
          onSaveAndViewAnalysis={async () => {
            await onFinishAndSave();
            setShowSummary(false);
          }}
          onDiscardSession={() => {
            setShowSummary(false);
            onDiscardSession();
          }}
          onClose={() => setShowSummary(false)}
        />
      )}
    </div>
  );
};
