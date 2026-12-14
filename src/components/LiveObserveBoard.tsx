import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flag,
  Keyboard,
  LayoutGrid,
  Loader2,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import {
  Attempt,
  ObserveSession,
  PrimaryColor,
  SpectrumColor,
  Student,
  TestItem,
  TestModuleKey,
  TestRunnerOptions,
  TestSetId,
} from '../types/scoring';
import {
  computeMetrics,
  getAttemptChunkDepth,
  getExpandedStepsForAttempt,
  SPECTRUM_META,
} from '../lib/metrics';
import {
  applyPrimaryScoreTransition,
  applyProbeActionTransition,
  createInitialSaveFeedback,
  getUnsavedAttemptsSorted,
  SaveFeedbackAction,
  saveFeedbackReducer,
  StudentSaveFeedback,
} from '../lib/live-save';
import { playColorClick } from '../lib/color-audio';
import { playColorFeedbackCue } from '../lib/test-audio-runner';
import { clampAudioRate } from '../lib/test-catalog-preview';
import { ConfettiBurst, ConfettiVariant } from './ConfettiBurst';
import {
  KeyboardShortcutsModal,
  ObserveHeatmapModal,
  QuestionMapModal,
  SessionSummaryModal,
} from './ObserveModals';
import { TestRunnerPanel } from './TestRunnerPanel';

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
  moduleKey?: TestModuleKey;
  setId?: TestSetId;
  packageId?: string;
  testLevel?: number;
  playbackSpeed?: number;
  isPreviewFallback?: boolean;
  testItems?: TestItem[];
  runnerOptions?: TestRunnerOptions;
  shareToken?: string;
}

interface LiveObserveBoardProps {
  session: ActiveLiveSession;
  students: Student[];
  audioMuted: boolean;
  onToggleAudioMuted: () => void;
  onUpdateSession: (updater: (prev: ActiveLiveSession) => ActiveLiveSession) => void;
  onSaveLiveAttempt?: (
    sessionMeta: Omit<ObserveSession, 'attempts'>,
    attempt: Attempt
  ) => Promise<void>;
  onDeleteLiveAttempt?: (
    sessionId: string,
    studentId: string,
    questionNumber: number
  ) => Promise<void>;
  onFinishAndSave: () => Promise<void> | void;
  onDiscardSession: () => Promise<void> | void;
}

interface LastHitState {
  color: SpectrumColor;
  hitSeq: number;
  outcome: 'hit' | 'error';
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
  spectrumColor: SpectrumColor;
  shortcut: string;
  label: string;
  subtext: string;
  buttonClass: string;
}> = [
  {
    action: 'fail',
    spectrumColor: 'yellow',
    shortcut: 'F',
    label: 'Yellow',
    subtext: 'Fail',
    buttonClass:
      'rounded-full border-2 border-yellow-300/60 bg-yellow-950/80 text-yellow-100 hover:bg-yellow-900',
  },
  {
    action: 'continue',
    spectrumColor: 'blue',
    shortcut: 'C',
    label: 'Blue',
    subtext: 'Continue',
    buttonClass:
      'rounded-full border-2 border-blue-400/60 bg-blue-950/80 text-sky-300 hover:bg-blue-900',
  },
  {
    action: 'done',
    spectrumColor: 'indigo',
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

function isOfflineError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return true;
  }
  return err instanceof Error && /offline/i.test(err.message);
}

export const LiveObserveBoard: React.FC<LiveObserveBoardProps> = ({
  session,
  students,
  audioMuted,
  onToggleAudioMuted,
  onUpdateSession,
  onSaveLiveAttempt,
  onDeleteLiveAttempt,
  onFinishAndSave,
  onDiscardSession,
}) => {
  // Desktop rail collapsed state + mobile overlay drawer state
  const [desktopRailCollapsed, setDesktopRailCollapsed] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [railWidth, setRailWidth] = useState(248);
  const isResizingRef = useRef(false);
  const isMountedRef = useRef(true);

  const [showQuestionMap, setShowQuestionMap] = useState(false);
  const [heatmapStudentId, setHeatmapStudentId] = useState<string | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);

  // Synchronous session & feedback refs so rapid clicks/keystrokes never read stale closures
  const sessionRef = useRef<ActiveLiveSession>(session);
  const prevSessionIdRef = useRef<string>(session.id);

  const [saveFeedbackByStudent, setSaveFeedbackByStudent] = useState<
    Record<string, StudentSaveFeedback>
  >(() => {
    const initial: Record<string, StudentSaveFeedback> = {};
    for (const id of session.studentIds) {
      initial[id] = createInitialSaveFeedback();
    }
    return initial;
  });
  const saveFeedbackRef = useRef<Record<string, StudentSaveFeedback>>(
    saveFeedbackByStudent
  );

  // Tap flash / ripple glow / card aura / error shake / confetti tracking
  const [flashByStudent, setFlashByStudent] = useState<
    Record<string, string | undefined>
  >({});
  const flashTimersRef = useRef<Record<string, number>>({});

  const [lastHitByStudent, setLastHitByStudent] = useState<
    Record<string, LastHitState>
  >({});

  const [auraByStudent, setAuraByStudent] = useState<
    Record<string, { color: SpectrumColor; seq: number } | undefined>
  >({});
  const auraTimersRef = useRef<Record<string, number>>({});

  const [errorShakeByStudent, setErrorShakeByStudent] = useState<
    Record<string, number>
  >({});
  const errorShakeTimersRef = useRef<Record<string, number>>({});

  const [confettiByStudent, setConfettiByStudent] = useState<
    Record<string, { key: number; variant: ConfettiVariant }>
  >({});

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      for (const timer of Object.values(flashTimersRef.current)) {
        window.clearTimeout(timer);
      }
      for (const timer of Object.values(auraTimersRef.current)) {
        window.clearTimeout(timer);
      }
      for (const timer of Object.values(errorShakeTimersRef.current)) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    sessionRef.current = session;
    if (prevSessionIdRef.current !== session.id) {
      prevSessionIdRef.current = session.id;
      const freshFeedback: Record<string, StudentSaveFeedback> = {};
      for (const id of session.studentIds) {
        freshFeedback[id] = createInitialSaveFeedback();
      }
      saveFeedbackRef.current = freshFeedback;
      setSaveFeedbackByStudent(freshFeedback);
      setFlashByStudent({});
      setLastHitByStudent({});
      setAuraByStudent({});
      setErrorShakeByStudent({});
      setConfettiByStudent({});
      setIsDiscarding(false);
    }
  }, [session]);

  const selectedStudents = useMemo(
    () =>
      session.studentIds
        .map((id) => students.find((s) => s.id === id))
        .filter((s): s is Student => Boolean(s)),
    [session.studentIds, students]
  );

  const isTestMode = Boolean(session.moduleKey);
  const totalTestItems = session.testItems?.length ?? 0;
  const isSplit = selectedStudents.length === 2;
  const activeStudent =
    selectedStudents[session.activeStudentIndex] ?? selectedStudents[0];
  const dayPillText = useMemo(() => extractDayLabel(session.title), [session.title]);

  const modalCurrentQuestionByStudent = useMemo(() => {
    if (!isTestMode || totalTestItems <= 0) {
      return session.currentQuestionByStudent;
    }
    const clamped: Record<string, number> = {};
    for (const [sid, q] of Object.entries(session.currentQuestionByStudent)) {
      clamped[sid] = Math.min(totalTestItems, Math.max(1, q));
    }
    return clamped;
  }, [isTestMode, session.currentQuestionByStudent, totalTestItems]);

  const modalMaxQuestionByStudent = useMemo(() => {
    if (!isTestMode || totalTestItems <= 0) {
      return session.maxQuestionByStudent;
    }
    const clamped: Record<string, number> = {};
    for (const sid of session.studentIds) {
      clamped[sid] = totalTestItems;
    }
    return clamped;
  }, [isTestMode, session.maxQuestionByStudent, session.studentIds, totalTestItems]);

  const triggerFlash = useCallback(
    (studentId: string, target: string, hitSeq: number) => {
      const value = `${target}:${hitSeq}`;
      setFlashByStudent((prev) => ({
        ...prev,
        [studentId]: value,
      }));
      if (flashTimersRef.current[studentId]) {
        window.clearTimeout(flashTimersRef.current[studentId]);
      }
      flashTimersRef.current[studentId] = window.setTimeout(() => {
        if (!isMountedRef.current) return;
        setFlashByStudent((prev) =>
          prev[studentId] === value ? { ...prev, [studentId]: undefined } : prev
        );
      }, 360);
    },
    []
  );

  const triggerAura = useCallback(
    (studentId: string, color: SpectrumColor, seq: number) => {
      setAuraByStudent((prev) => ({
        ...prev,
        [studentId]: { color, seq },
      }));
      if (auraTimersRef.current[studentId]) {
        window.clearTimeout(auraTimersRef.current[studentId]);
      }
      auraTimersRef.current[studentId] = window.setTimeout(() => {
        if (!isMountedRef.current) return;
        setAuraByStudent((prev) => ({
          ...prev,
          [studentId]: undefined,
        }));
      }, 650);
    },
    []
  );

  const triggerErrorShake = useCallback((studentId: string, seq: number) => {
    setErrorShakeByStudent((prev) => ({
      ...prev,
      [studentId]: seq,
    }));
    if (errorShakeTimersRef.current[studentId]) {
      window.clearTimeout(errorShakeTimersRef.current[studentId]);
    }
    errorShakeTimersRef.current[studentId] = window.setTimeout(() => {
      if (!isMountedRef.current) return;
      setErrorShakeByStudent((prev) => {
        const next = { ...prev };
        delete next[studentId];
        return next;
      });
    }, 440);
  }, []);

  const triggerConfetti = useCallback(
    (studentId: string, variant: ConfettiVariant) => {
      setConfettiByStudent((prev) => ({
        ...prev,
        [studentId]: {
          key: (prev[studentId]?.key ?? 0) + 1,
          variant,
        },
      }));
    },
    []
  );

  const dispatchSaveFeedback = useCallback(
    (studentId: string, action: SaveFeedbackAction): StudentSaveFeedback => {
      const current =
        saveFeedbackRef.current[studentId] ?? createInitialSaveFeedback();
      const next = saveFeedbackReducer(current, action);
      saveFeedbackRef.current = {
        ...saveFeedbackRef.current,
        [studentId]: next,
      };
      setSaveFeedbackByStudent((prev) => ({
        ...prev,
        [studentId]: next,
      }));
      return next;
    },
    []
  );

  const buildSessionMeta = useCallback(
    (s: ActiveLiveSession): Omit<ObserveSession, 'attempts'> => ({
      id: s.id,
      teacherId: s.teacherId,
      title: s.title,
      studentIds: s.studentIds,
      startedAt: s.startedAt,
      finishedAt: new Date().toISOString(),
      ...(s.moduleKey ? { moduleKey: s.moduleKey } : {}),
      ...(s.setId ? { setId: s.setId } : {}),
      ...(s.packageId ? { packageId: s.packageId } : {}),
      ...(typeof s.testLevel === 'number' ? { testLevel: s.testLevel } : {}),
      ...(typeof s.playbackSpeed === 'number'
        ? { playbackSpeed: s.playbackSpeed }
        : {}),
      ...(s.isPreviewFallback !== undefined
        ? { isPreviewFallback: s.isPreviewFallback }
        : {}),
    }),
    []
  );

  const persistLiveAttempt = useCallback(
    (
      studentId: string,
      sessionSnapshot: ActiveLiveSession,
      attempt: Attempt,
      color: SpectrumColor
    ) => {
      const startedFeedback = dispatchSaveFeedback(studentId, {
        type: 'HIT_STARTED',
        questionNumber: attempt.questionNumber,
        color,
        attemptStatus: attempt.status,
      });
      const hitSeq = startedFeedback.hitSeq;

      setLastHitByStudent((prev) => ({
        ...prev,
        [studentId]: { color, hitSeq, outcome: 'hit' },
      }));
      triggerAura(studentId, color, hitSeq);

      if (!onSaveLiveAttempt) {
        dispatchSaveFeedback(studentId, {
          type: 'HIT_SUCCEEDED',
          hitSeq,
          attempt,
        });
        return hitSeq;
      }

      void onSaveLiveAttempt(buildSessionMeta(sessionSnapshot), attempt)
        .then(() => {
          if (!isMountedRef.current) return;
          dispatchSaveFeedback(studentId, {
            type: 'HIT_SUCCEEDED',
            hitSeq,
            attempt,
          });
        })
        .catch((err: unknown) => {
          if (!isMountedRef.current) return;
          const offline = isOfflineError(err);
          const errorDetail =
            err instanceof Error ? err.message : 'Unable to save result.';
          dispatchSaveFeedback(studentId, {
            type: 'HIT_FAILED',
            hitSeq,
            attempt,
            isOffline: offline,
            errorDetail,
          });
          setLastHitByStudent((prev) => ({
            ...prev,
            [studentId]: { color, hitSeq, outcome: 'error' },
          }));
          triggerErrorShake(studentId, hitSeq);
        });

      return hitSeq;
    },
    [
      buildSessionMeta,
      dispatchSaveFeedback,
      onSaveLiveAttempt,
      triggerAura,
      triggerErrorShake,
    ]
  );

  const handleRetryUnsaved = useCallback(
    (studentId: string) => {
      const current =
        saveFeedbackRef.current[studentId] ?? createInitialSaveFeedback();
      const unsaved = getUnsavedAttemptsSorted(current);
      if (unsaved.length === 0) return;

      const runRetry = async () => {
        const meta = buildSessionMeta(sessionRef.current);
        for (const attempt of unsaved) {
          if (!isMountedRef.current) return;
          const started = dispatchSaveFeedback(studentId, {
            type: 'HIT_STARTED',
            questionNumber: attempt.questionNumber,
            color: attempt.effectiveColor,
            attemptStatus: attempt.status,
          });
          const hitSeq = started.hitSeq;

          if (!onSaveLiveAttempt) {
            dispatchSaveFeedback(studentId, {
              type: 'HIT_SUCCEEDED',
              hitSeq,
              attempt,
            });
            continue;
          }

          try {
            await onSaveLiveAttempt(meta, attempt);
            if (!isMountedRef.current) return;
            dispatchSaveFeedback(studentId, {
              type: 'HIT_SUCCEEDED',
              hitSeq,
              attempt,
            });
            setLastHitByStudent((prev) => ({
              ...prev,
              [studentId]: {
                color: attempt.effectiveColor,
                hitSeq,
                outcome: 'hit',
              },
            }));
          } catch (err: unknown) {
            if (!isMountedRef.current) return;
            const offline = isOfflineError(err);
            const errorDetail =
              err instanceof Error ? err.message : 'Unable to save result.';
            dispatchSaveFeedback(studentId, {
              type: 'HIT_FAILED',
              hitSeq,
              attempt,
              isOffline: offline,
              errorDetail,
            });
            setLastHitByStudent((prev) => ({
              ...prev,
              [studentId]: {
                color: attempt.effectiveColor,
                hitSeq,
                outcome: 'error',
              },
            }));
            triggerErrorShake(studentId, hitSeq);
          }
        }
      };

      void runRetry();
    },
    [
      buildSessionMeta,
      dispatchSaveFeedback,
      onSaveLiveAttempt,
      triggerErrorShake,
    ]
  );

  const getAttemptFor = useCallback(
    (studentId: string, qNum: number): Attempt | undefined =>
      session.attempts.find(
        (a) => a.studentId === studentId && a.questionNumber === qNum
      ),
    [session.attempts]
  );

  const getMaxQuestionFor = useCallback(
    (studentId: string): number => {
      if (session.moduleKey && (session.testItems?.length ?? 0) > 0) {
        return session.testItems!.length;
      }
      const currentQ = session.currentQuestionByStudent[studentId] ?? 1;
      const storedMax = session.maxQuestionByStudent[studentId] ?? 1;
      const attemptMax = session.attempts
        .filter((a) => a.studentId === studentId)
        .reduce((acc, a) => Math.max(acc, a.questionNumber), 1);
      return Math.max(1, currentQ, storedMax, attemptMax);
    },
    [
      session.attempts,
      session.currentQuestionByStudent,
      session.maxQuestionByStudent,
      session.moduleKey,
      session.testItems,
    ]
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
      const current = sessionRef.current;
      const idx = current.studentIds.indexOf(studentId);
      if (idx === -1 || current.activeStudentIndex === idx) return;
      const nextSession: ActiveLiveSession = {
        ...current,
        activeStudentIndex: idx,
      };
      sessionRef.current = nextSession;
      onUpdateSession(() => nextSession);
    },
    [onUpdateSession]
  );

  const jumpToQuestion = useCallback(
    (studentId: string, questionNumber: number) => {
      const current = sessionRef.current;
      const fixedTotal = current.moduleKey ? current.testItems?.length ?? 0 : 0;
      const safeQ =
        fixedTotal > 0
          ? Math.min(fixedTotal, Math.max(1, questionNumber))
          : Math.max(1, questionNumber);
      const idx = current.studentIds.indexOf(studentId);
      const nextSession: ActiveLiveSession = {
        ...current,
        activeStudentIndex: idx >= 0 ? idx : current.activeStudentIndex,
        currentQuestionByStudent: {
          ...current.currentQuestionByStudent,
          [studentId]: safeQ,
        },
        maxQuestionByStudent: {
          ...current.maxQuestionByStudent,
          [studentId]:
            fixedTotal > 0
              ? fixedTotal
              : Math.max(current.maxQuestionByStudent[studentId] ?? 1, safeQ),
        },
      };
      sessionRef.current = nextSession;
      onUpdateSession(() => nextSession);
    },
    [onUpdateSession]
  );

  const handlePlaybackSpeedChange = useCallback(
    (speed: number) => {
      const clamped = clampAudioRate(speed);
      const current = sessionRef.current;
      const nextSession: ActiveLiveSession = {
        ...current,
        playbackSpeed: clamped,
        runnerOptions: {
          includeNumberPrefix: current.runnerOptions?.includeNumberPrefix ?? true,
          playColorFeedback: current.runnerOptions?.playColorFeedback ?? true,
          autoAdvance: current.runnerOptions?.autoAdvance ?? true,
          playbackSpeed: clamped,
        },
      };
      sessionRef.current = nextSession;
      onUpdateSession(() => nextSession);
    },
    [onUpdateSession]
  );

  const handleUpdateRunnerOptions = useCallback(
    (opts: TestRunnerOptions) => {
      const clamped = clampAudioRate(opts.playbackSpeed);
      const current = sessionRef.current;
      const nextSession: ActiveLiveSession = {
        ...current,
        playbackSpeed: clamped,
        runnerOptions: {
          ...opts,
          playbackSpeed: clamped,
        },
      };
      sessionRef.current = nextSession;
      onUpdateSession(() => nextSession);
    },
    [onUpdateSession]
  );

  const handlePrimaryScore = useCallback(
    (studentId: string, color: PrimaryColor) => {
      const current = sessionRef.current;
      const currentQ = current.currentQuestionByStudent[studentId] ?? 1;
      const fixedTotal = current.moduleKey ? current.testItems?.length ?? 0 : 0;
      if (fixedTotal > 0 && currentQ > fixedTotal) {
        return;
      }

      const activeTestItem = current.moduleKey
        ? current.testItems?.[currentQ - 1]
        : undefined;

      const transition = applyPrimaryScoreTransition(
        current,
        studentId,
        color,
        activeTestItem?.id ? { testItemId: activeTestItem.id } : undefined
      );
      sessionRef.current = transition.session;
      onUpdateSession(() => transition.session);

      if (current.moduleKey) {
        const playColorSound =
          current.runnerOptions?.playColorFeedback !== false;
        void playColorFeedbackCue(color, playColorSound, audioMuted);
      } else if (!audioMuted) {
        playColorClick(color);
      }

      if (color === 'purple') {
        triggerConfetti(studentId, 'purple');
      }

      const hitSeq = persistLiveAttempt(
        studentId,
        transition.session,
        transition.attempt,
        color
      );
      triggerFlash(studentId, color, hitSeq);
    },
    [
      audioMuted,
      onUpdateSession,
      persistLiveAttempt,
      triggerConfetti,
      triggerFlash,
    ]
  );

  const handleProbeAction = useCallback(
    (studentId: string, action: 'fail' | 'continue' | 'done' | 'cancel') => {
      const current = sessionRef.current;
      const currentQ = current.currentQuestionByStudent[studentId] ?? 1;
      const fixedTotal = current.moduleKey ? current.testItems?.length ?? 0 : 0;
      if (fixedTotal > 0 && currentQ > fixedTotal) {
        return;
      }

      const transition = applyProbeActionTransition(
        current,
        studentId,
        action
      );
      if (!transition) return;

      sessionRef.current = transition.session;
      onUpdateSession(() => transition.session);

      if (action === 'cancel') {
        dispatchSaveFeedback(studentId, {
          type: 'PROBE_CANCELLED',
          questionNumber: transition.questionNumber,
        });
        if (onDeleteLiveAttempt) {
          void onDeleteLiveAttempt(
            transition.session.id,
            studentId,
            transition.questionNumber
          ).catch(() => undefined);
        }
        return;
      }

      const soundColor: SpectrumColor =
        action === 'fail' ? 'yellow' : action === 'continue' ? 'blue' : 'indigo';
      if (current.moduleKey) {
        const playColorSound =
          current.runnerOptions?.playColorFeedback !== false;
        void playColorFeedbackCue(soundColor, playColorSound, audioMuted);
      } else if (!audioMuted) {
        playColorClick(soundColor);
      }

      if (action === 'done') {
        triggerConfetti(studentId, 'indigo');
      }

      if (transition.attempt && transition.color) {
        const hitSeq = persistLiveAttempt(
          studentId,
          transition.session,
          transition.attempt,
          transition.color
        );
        triggerFlash(studentId, action, hitSeq);
      }
    },
    [
      audioMuted,
      dispatchSaveFeedback,
      onDeleteLiveAttempt,
      onUpdateSession,
      persistLiveAttempt,
      triggerConfetti,
      triggerFlash,
    ]
  );

  const handleExitClick = useCallback(async () => {
    if (isDiscarding) return;
    if (sessionRef.current.attempts.length === 0) {
      setIsDiscarding(true);
      try {
        await onDiscardSession();
      } catch {
        if (isMountedRef.current) setIsDiscarding(false);
      }
    } else {
      setShowSummary(true);
    }
  }, [isDiscarding, onDiscardSession]);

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
        const liveSession = sessionRef.current;
        const currentActiveId =
          liveSession.studentIds[liveSession.activeStudentIndex] ??
          liveSession.studentIds[0];
        if (currentActiveId) {
          const qNum = liveSession.currentQuestionByStudent[currentActiveId] ?? 1;
          const att = liveSession.attempts.find(
            (a) => a.studentId === currentActiveId && a.questionNumber === qNum
          );
          if (att?.status === 'probe_open') {
            e.preventDefault();
            handleProbeAction(currentActiveId, 'cancel');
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
        const current = sessionRef.current;
        const nextSession: ActiveLiveSession = {
          ...current,
          activeStudentIndex:
            (current.activeStudentIndex + 1) % selectedStudents.length,
        };
        sessionRef.current = nextSession;
        onUpdateSession(() => nextSession);
        return;
      }

      const liveSession = sessionRef.current;
      const currentActiveId =
        liveSession.studentIds[liveSession.activeStudentIndex] ??
        liveSession.studentIds[0];
      if (!currentActiveId) return;

      const currentQ = liveSession.currentQuestionByStudent[currentActiveId] ?? 1;
      const fixedTotal = liveSession.moduleKey
        ? liveSession.testItems?.length ?? 0
        : 0;
      const storedMax = liveSession.maxQuestionByStudent[currentActiveId] ?? 1;
      const attemptMax = liveSession.attempts
        .filter((a) => a.studentId === currentActiveId)
        .reduce((acc, a) => Math.max(acc, a.questionNumber), 1);
      const maxQ =
        fixedTotal > 0 ? fixedTotal : Math.max(1, currentQ, storedMax, attemptMax);

      const currentAttempt = liveSession.attempts.find(
        (a) => a.studentId === currentActiveId && a.questionNumber === currentQ
      );

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (currentQ > 1) {
          jumpToQuestion(
            currentActiveId,
            fixedTotal > 0 ? Math.min(fixedTotal, currentQ - 1) : currentQ - 1
          );
        }
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (currentQ < maxQ) {
          jumpToQuestion(currentActiveId, currentQ + 1);
        }
        return;
      }

      if (currentAttempt?.status === 'probe_open') {
        if (e.key === 'f' || e.key === 'F' || e.key === '1') {
          e.preventDefault();
          handleProbeAction(currentActiveId, 'fail');
        } else if (e.key === 'c' || e.key === 'C' || e.key === '2') {
          e.preventDefault();
          handleProbeAction(currentActiveId, 'continue');
        } else if (
          e.key === 'd' ||
          e.key === 'D' ||
          e.key === '3' ||
          e.key === 'Enter'
        ) {
          e.preventDefault();
          handleProbeAction(currentActiveId, 'done');
        }
      } else {
        if (e.key === '0') {
          e.preventDefault();
          handlePrimaryScore(currentActiveId, 'red');
        } else if (e.key === '1') {
          e.preventDefault();
          handlePrimaryScore(currentActiveId, 'orange');
        } else if (e.key === '2') {
          e.preventDefault();
          handlePrimaryScore(currentActiveId, 'green');
        } else if (e.key === '3') {
          e.preventDefault();
          handlePrimaryScore(currentActiveId, 'purple');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeStudent,
    handlePrimaryScore,
    handleProbeAction,
    jumpToQuestion,
    mobileRailOpen,
    onToggleAudioMuted,
    onUpdateSession,
    selectedStudents.length,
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
        const rawCurrentQ = session.currentQuestionByStudent[student.id] ?? 1;
        const maxQ = getMaxQuestionFor(student.id);
        const currentQ =
          isTestMode && totalTestItems > 0
            ? Math.min(totalTestItems, rawCurrentQ)
            : rawCurrentQ;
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
    <MotionConfig reducedMotion="user">
      <div className="observe-root fixed inset-0 z-50 h-[100dvh] max-h-[100dvh] w-screen bg-slate-950 text-slate-100 flex flex-col overflow-hidden">
        {/* Ultra-Slim Dark Top Bar (zero overlap on 390px) */}
        <header className="border-b border-white/10 px-2.5 sm:px-3 py-1.5 flex items-center justify-between gap-2 shrink-0 bg-slate-950">
          {/* Left: Exit + Rail Toggle + Day Badge */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              disabled={isDiscarding}
              aria-busy={isDiscarding}
              onClick={() => void handleExitClick()}
              aria-label="Exit live session"
              title="Exit"
              className="h-8 w-8 rounded-xl border border-white/10 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-40 flex items-center justify-center transition-colors shrink-0"
            >
              {isDiscarding ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowLeft className="w-4 h-4" />
              )}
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
                const rawCurrentQ = session.currentQuestionByStudent[student.id] ?? 1;
                const maxQ = getMaxQuestionFor(student.id);
                const currentQ =
                  isTestMode && totalTestItems > 0
                    ? Math.min(totalTestItems, rawCurrentQ)
                    : rawCurrentQ;
                const isTestCompleted =
                  isTestMode && totalTestItems > 0 && rawCurrentQ > totalTestItems;
                const currentAttempt = getAttemptFor(student.id, currentQ);
                const isProbeOpen = currentAttempt?.status === 'probe_open';

                const studentAttempts = session.attempts.filter(
                  (a) => a.studentId === student.id
                );
                const metrics = computeMetrics(studentAttempts);
                const bandMeta = metrics.percentCBand
                  ? SPECTRUM_META[metrics.percentCBand]
                  : null;

                const feedback =
                  saveFeedbackByStudent[student.id] ?? createInitialSaveFeedback();
                const unsavedAttempts = getUnsavedAttemptsSorted(feedback);
                const lastHit = lastHitByStudent[student.id];
                const activeAura = auraByStudent[student.id];
                const isShaking = Boolean(errorShakeByStudent[student.id]);
                const confettiState = confettiByStudent[student.id];
                const probeSteps = currentAttempt
                  ? getExpandedStepsForAttempt(currentAttempt)
                  : [];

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
                  : isTestMode
                    ? 'h-[clamp(2.85rem,6.5dvh,4.25rem)] w-[clamp(2.85rem,6.5dvh,4.25rem)] sm:h-[clamp(3.25rem,7.6dvh,4.75rem)] sm:w-[clamp(3.25rem,7.6dvh,4.75rem)]'
                    : 'h-[clamp(6.75rem,15.5dvh,9rem)] w-[clamp(6.75rem,15.5dvh,9rem)]';

                const primaryTextClass = isSplit
                  ? 'text-xs md:text-sm lg:text-base'
                  : isTestMode
                    ? 'text-xs sm:text-sm'
                    : 'text-[clamp(1.1rem,2.2dvh,1.45rem)]';

                const probeLabelClass = isSplit
                  ? 'text-[11px] md:text-sm lg:text-base'
                  : isTestMode
                    ? 'text-xs sm:text-sm'
                    : 'text-[clamp(1.05rem,2.1dvh,1.4rem)]';

                const probeSubClass = isSplit
                  ? 'text-[9px] md:text-[11px]'
                  : isTestMode
                    ? 'text-[10px] sm:text-xs'
                    : 'text-xs sm:text-sm';

                const pillStyleClass =
                  feedback.phase === 'saved'
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : feedback.phase === 'not-saved'
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                    : feedback.phase === 'saving'
                    ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-400';

                const cardBorderClass = isShaking
                  ? 'border-rose-400/80 bg-rose-950/20 ring-2 ring-rose-500/40'
                  : isActive
                  ? 'border-indigo-300/70 bg-indigo-500/10 ring-2 ring-indigo-300/40'
                  : 'border-white/10 bg-white/[0.03] hover:border-white/20';

                const chosenDockColor = lastHit
                  ? SPECTRUM_META[lastHit.color].hex
                  : undefined;
                const dockBorderClass = chosenDockColor
                  ? 'observe-dock-chosen'
                  : 'border-black';
                const dockStyle = chosenDockColor
                  ? ({
                      '--dock-border-color': chosenDockColor,
                      borderColor: chosenDockColor,
                    } as React.CSSProperties)
                  : undefined;

                return (
                  <section
                    key={student.id}
                    data-testid={`student-card-${student.id}`}
                    data-dock-mode={isProbeOpen ? 'probe' : 'primary'}
                    data-hit-seq={lastHit?.hitSeq ?? 0}
                    data-last-hit-color={lastHit?.color ?? ''}
                    onClick={() => focusStudent(student.id)}
                    className={`relative min-h-0 rounded-3xl border shadow-2xl px-3 py-1.5 sm:px-5 sm:py-3.5 flex flex-col justify-between overflow-hidden transition-colors cursor-pointer ${cardBorderClass}`}
                  >
                    {activeAura && (
                      <div
                        key={activeAura.seq}
                        aria-hidden="true"
                        className="card-aura-wash pointer-events-none absolute inset-x-0 top-0 h-24 rounded-t-3xl"
                        style={{
                          background: `radial-gradient(ellipse at top, ${SPECTRUM_META[activeAura.color].hex}38 0%, transparent 72%)`,
                        }}
                      />
                    )}

                    <ConfettiBurst
                      triggerKey={confettiState?.key ?? 0}
                      variant={confettiState?.variant ?? 'purple'}
                    />

                    {/* 1. Compact Header + Inline Save-State Pill + Top-Right Heatmap Button */}
                    <div className="relative z-10 flex items-start justify-between gap-1.5 sm:gap-2 shrink-0">
                      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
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
                          <div className="flex items-center gap-1 sm:gap-1.5 mt-0.5 font-mono tabular-nums min-w-0">
                            <span className="rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] text-slate-200 whitespace-nowrap">
                              {rfcLabel}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] text-slate-200 whitespace-nowrap">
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

                      {/* Right: Save-State Feedback Pill + Heatmap icon button */}
                      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                        <div
                          data-testid={`save-status-${student.id}`}
                          data-save-state={feedback.phase}
                          role={feedback.phase === 'not-saved' ? 'alert' : 'status'}
                          aria-live={
                            feedback.phase === 'not-saved' ? 'assertive' : 'polite'
                          }
                          title={feedback.errorDetail || feedback.message}
                          className={`inline-flex items-center gap-1 min-w-0 max-w-[140px] sm:max-w-[210px] rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-medium transition-colors ${pillStyleClass} ${
                            isShaking ? 'dock-error-shake' : ''
                          }`}
                        >
                          {feedback.phase === 'saving' ? (
                            <Loader2 className="w-3 h-3 animate-spin shrink-0 text-sky-300" />
                          ) : feedback.phase === 'saved' ? (
                            <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-300" />
                          ) : feedback.phase === 'not-saved' ? (
                            <AlertCircle className="w-3 h-3 shrink-0 text-rose-300" />
                          ) : (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-slate-400/70 shrink-0"
                            />
                          )}
                          <span className="truncate">{feedback.message}</span>
                          {feedback.phase === 'not-saved' &&
                            unsavedAttempts.length > 0 && (
                              <button
                                type="button"
                                data-testid={`retry-save-${student.id}`}
                                aria-label={`Retry saving ${student.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRetryUnsaved(student.id);
                                }}
                                className="rounded-full bg-rose-500/35 hover:bg-rose-500/55 border border-rose-300/40 px-1.5 py-0.5 text-[10px] font-semibold text-white shrink-0 transition-colors"
                              >
                                Retry
                              </button>
                            )}
                        </div>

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
                    </div>

                    {/* Test Runner Prompt Panel (Test Mode only) */}
                    {isTestMode && idx === 0 && (
                      <div className="relative z-10 mt-1.5 shrink-0">
                        <TestRunnerPanel
                          session={session}
                          currentQuestion={rawCurrentQ}
                          audioMuted={audioMuted}
                          onPlaybackSpeedChange={handlePlaybackSpeedChange}
                          onFinishAndSave={() => setShowSummary(true)}
                          onUpdateRunnerOptions={handleUpdateRunnerOptions}
                        />
                      </div>
                    )}

                    {/* 2 & 4. Center: Inline Probe Counter + Step Trail + Vertical Dock */}
                    <div
                      className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center gap-1 sm:gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {isProbeOpen && currentAttempt && (
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-widest text-slate-400">
                              CHUNKS NUMBER
                            </span>
                            <motion.span
                              key={currentAttempt.probeEventCount + 1}
                              initial={{ y: 6, opacity: 0.4, scale: 1.2 }}
                              animate={{ y: 0, opacity: 1, scale: 1 }}
                              transition={{
                                type: 'spring',
                                stiffness: 520,
                                damping: 26,
                              }}
                              className="inline-block font-mono text-base sm:text-lg font-bold text-white tabular-nums"
                            >
                              {currentAttempt.probeEventCount + 1}
                            </motion.span>
                          </div>

                          <div
                            aria-hidden="true"
                            data-testid={`probe-trail-${student.id}`}
                            data-step-count={probeSteps.length}
                            title={probeSteps
                              .map((s) => SPECTRUM_META[s].label)
                              .join(' → ')}
                            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-1.5 py-0.5 max-w-[110px] overflow-hidden"
                          >
                            {probeSteps.slice(-8).map((stepColor, stepIdx) => (
                              <span
                                key={`${stepIdx}-${stepColor}`}
                                data-step-color={stepColor}
                                className="h-2 w-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor: SPECTRUM_META[stepColor].hex,
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Vertical Pill Housing (no AnimatePresence mode="wait" so swap is synchronous) */}
                      {isProbeOpen && currentAttempt ? (
                        <motion.div
                          key="probe"
                          initial={{ opacity: 0, scale: 0.94, y: 4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ duration: 0.14 }}
                          aria-label={`${student.name} probe scoring dock`}
                          data-dock-lit={activeAura?.color ?? ''}
                          data-dock-color={lastHit?.color ?? ''}
                          data-dock-save-state={feedback.phase}
                          style={dockStyle}
                          className={`observe-dock-probe relative flex flex-col items-center rounded-[3.2rem] border-4 ${dockBorderClass} bg-gradient-to-b from-slate-950 via-slate-800 to-slate-950 p-1.5 md:p-2 gap-1 md:gap-2 shadow-2xl ring-1 ring-black transition-[border-color,box-shadow] duration-300 ${
                            isShaking ? 'dock-error-shake' : ''
                          }`}
                        >
                          {activeAura && (
                            <span
                              key={activeAura.seq}
                              aria-hidden="true"
                              className="dock-housing-glow pointer-events-none absolute -inset-[4px] rounded-[3.2rem]"
                              style={
                                {
                                  '--dock-glow-color':
                                    SPECTRUM_META[activeAura.color].hex,
                                } as React.CSSProperties
                              }
                            />
                          )}
                          {PROBE_LIGHTS.map((light) => {
                            const isFlashing = flashByStudent[student.id]?.startsWith(
                              `${light.action}:`
                            );
                            return (
                              <motion.button
                                key={light.action}
                                type="button"
                                whileHover={{ scale: 1.04, y: -1 }}
                                whileTap={{ scale: 0.91 }}
                                animate={
                                  isFlashing
                                    ? {
                                        scale: [1, 1.09, 1],
                                        filter: [
                                          'brightness(1)',
                                          'brightness(1.22)',
                                          'brightness(1)',
                                        ],
                                      }
                                    : { scale: 1, filter: 'brightness(1)' }
                                }
                                transition={
                                  isFlashing
                                    ? { duration: 0.28, ease: 'easeOut' }
                                    : {
                                        type: 'spring',
                                        stiffness: 520,
                                        damping: 24,
                                      }
                                }
                                onClick={() =>
                                  handleProbeAction(student.id, light.action)
                                }
                                aria-label={`${light.label} ${light.subtext} (${light.shortcut})`}
                                title={`${light.label} — ${light.subtext} (${light.shortcut})`}
                                className={`relative ${circleSizeClass} ${light.buttonClass} flex flex-col items-center justify-center leading-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white`}
                              >
                                {isFlashing && (
                                  <span
                                    aria-hidden="true"
                                    className="dock-ripple-ring pointer-events-none absolute inset-0 rounded-full border-2"
                                    style={
                                      {
                                        '--ripple-color':
                                          SPECTRUM_META[light.spectrumColor].hex,
                                      } as React.CSSProperties
                                    }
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
                              </motion.button>
                            );
                          })}
                        </motion.div>
                      ) : (
                        <motion.div
                          key="primary"
                          initial={{ opacity: 0, scale: 0.94, y: 4 }}
                          animate={{ opacity: 1, scale: 1, y: 0 }}
                          transition={{ duration: 0.14 }}
                          aria-label={`${student.name} primary scoring dock`}
                          data-dock-lit={activeAura?.color ?? ''}
                          data-dock-color={lastHit?.color ?? ''}
                          data-dock-save-state={feedback.phase}
                          style={dockStyle}
                          className={`observe-dock-colors relative flex flex-col items-center rounded-[3.2rem] border-4 ${dockBorderClass} bg-gradient-to-b from-slate-950 via-slate-800 to-slate-950 p-1.5 md:p-2 gap-1 md:gap-2 shadow-2xl ring-1 ring-black transition-[border-color,box-shadow] duration-300 ${
                            isShaking ? 'dock-error-shake' : ''
                          }`}
                        >
                          {activeAura && (
                            <span
                              key={activeAura.seq}
                              aria-hidden="true"
                              className="dock-housing-glow pointer-events-none absolute -inset-[4px] rounded-[3.2rem]"
                              style={
                                {
                                  '--dock-glow-color':
                                    SPECTRUM_META[activeAura.color].hex,
                                } as React.CSSProperties
                              }
                            />
                          )}
                          {PRIMARY_LIGHTS.map((light) => {
                            const isFlashing = flashByStudent[student.id]?.startsWith(
                              `${light.color}:`
                            );
                            return (
                              <motion.button
                                key={light.color}
                                type="button"
                                whileHover={{ scale: 1.04, y: -1 }}
                                whileTap={{ scale: 0.91 }}
                                animate={
                                  isFlashing
                                    ? {
                                        scale: [1, 1.09, 1],
                                        filter: [
                                          'brightness(1)',
                                          'brightness(1.22)',
                                          'brightness(1)',
                                        ],
                                      }
                                    : { scale: 1, filter: 'brightness(1)' }
                                }
                                transition={
                                  isFlashing
                                    ? { duration: 0.28, ease: 'easeOut' }
                                    : {
                                        type: 'spring',
                                        stiffness: 520,
                                        damping: 24,
                                      }
                                }
                                onClick={() =>
                                  handlePrimaryScore(student.id, light.color)
                                }
                                aria-label={`${light.label} (${light.shortcut})`}
                                title={`${light.label} (${light.shortcut})`}
                                className={`observe-dock-color ${light.shadowClass} relative ${circleSizeClass} rounded-full border-4 border-slate-950 ${light.gradientClass} text-white flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white`}
                              >
                                {isFlashing && (
                                  <span
                                    aria-hidden="true"
                                    className="dock-ripple-ring pointer-events-none absolute inset-0 rounded-full border-2"
                                    style={
                                      {
                                        '--ripple-color':
                                          SPECTRUM_META[light.color].hex,
                                      } as React.CSSProperties
                                    }
                                  />
                                )}
                                <span
                                  className={`font-display font-bold tracking-tight drop-shadow-xs ${primaryTextClass}`}
                                >
                                  {light.label}
                                </span>
                              </motion.button>
                            );
                          })}
                        </motion.div>
                      )}
                    </div>

                    {/* 5. Bottom of Dock: Tiny Q1/1 Counter (+ subtle < > in single-student mode) */}
                    <div
                      className="relative z-10 flex items-center justify-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {!isSplit && (
                        <button
                          type="button"
                          disabled={rawCurrentQ <= 1}
                          onClick={() =>
                            jumpToQuestion(
                              student.id,
                              isTestMode && totalTestItems > 0
                                ? Math.min(totalTestItems, rawCurrentQ - 1)
                                : rawCurrentQ - 1
                            )
                          }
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
                          disabled={isTestCompleted || currentQ >= maxQ}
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
            currentQuestionByStudent={modalCurrentQuestionByStudent}
            maxQuestionByStudent={modalMaxQuestionByStudent}
            onJumpToQuestion={jumpToQuestion}
            onClose={() => setShowQuestionMap(false)}
          />
        )}

        {showHeatmap && (
          <ObserveHeatmapModal
            students={selectedStudents}
            focusStudentId={heatmapStudentId}
            attempts={session.attempts}
            currentQuestionByStudent={modalCurrentQuestionByStudent}
            maxQuestionByStudent={modalMaxQuestionByStudent}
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
              if (isMountedRef.current) setShowSummary(false);
            }}
            onDiscardSession={async () => {
              await onDiscardSession();
              if (isMountedRef.current) setShowSummary(false);
            }}
            onClose={() => setShowSummary(false)}
          />
        )}
      </div>
    </MotionConfig>
  );
};
