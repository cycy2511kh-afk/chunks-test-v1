import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  AudioLines,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  FastForward,
  Flag,
  Gauge,
  Hand,
  Hash,
  Keyboard,
  LayoutGrid,
  Loader2,
  Lock,
  Map as MapIcon,
  Monitor,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import {
  Attempt,
  NarrationTargetType,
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
import { stopAllAudio } from '../lib/audio-playback-controller';
import { playColorClick } from '../lib/color-audio';
import { playColorFeedbackCue } from '../lib/test-audio-runner';
import { dataStore } from '../lib/data-store';
import {
  buildPreviewPackageId,
  clampAudioRate,
  getDefaultPlaybackSpeed,
  isTestSetLocked,
  TEST_LEVELS_24,
} from '../lib/test-catalog-preview';
import {
  AudioIntroPartKey,
  DimensionIntroPlaybackMode,
  getDimensionIntroSpec,
  getPartIntroSpec,
  playDimensionIntroMockup,
  playPartIntroAudio,
  stopDimensionIntroMockup,
} from '../lib/dimension-intro-audio';
import { createRedScreenShareUrl } from '../lib/red-sync';
import { ConfettiBurst, ConfettiVariant } from './ConfettiBurst';
import {
  KeyboardShortcutsModal,
  ObserveHeatmapModal,
  QuestionMapModal,
  SessionSummaryModal,
} from './ObserveModals';
import {
  ManualNarrationTrigger,
  TestRunnerPanel,
  TestRunnerPhase,
} from './TestRunnerPanel';
import { RedTeacherSplitLayout } from './RedTeacherSplitLayout';
import {
  StudentCardTestBadge,
  TEST_MODULE_CARD_META,
} from './StudentCardTestBadge';
import { useObserveCanvasMetricsConfig } from '../lib/observe-metrics-config';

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

const TEST_SETS: TestSetId[] = ['Set 1', 'Set 2', 'Set 3'];

const MODULE_TITLE_LABELS: Record<TestModuleKey, string> = {
  green_test: 'Green Test',
  red_test: 'Red Test',
  blue_test: 'Blue Test',
};

const MODULE_DOT_META: Record<
  TestModuleKey,
  { dotClass: string; label: string }
> = {
  green_test: {
    dotClass: 'bg-emerald-400 ring-2 ring-emerald-400/30',
    label: 'Green Test',
  },
  red_test: {
    dotClass: 'bg-rose-500 ring-2 ring-rose-500/30',
    label: 'Red Test',
  },
  blue_test: {
    dotClass: 'bg-sky-400 ring-2 ring-sky-400/30',
    label: 'Blue Test',
  },
};

const TEST_LEVEL_GROUPS = Array.from({ length: 8 }, (_, idx) => {
  const mode = idx + 1;
  const levels = TEST_LEVELS_24.filter((spec) => spec.mode === mode);
  const first = levels[0];
  return {
    mode,
    dimension: first?.dimension ?? `${idx}D`,
    language: first?.language ?? (mode <= 4 ? 'en' : 'vi'),
    levels,
  };
});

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
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);
  const isMountedRef = useRef(true);

  const [showQuestionMap, setShowQuestionMap] = useState(false);
  const [heatmapStudentId, setHeatmapStudentId] = useState<string | null>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);

  // Left-rail test setup controls (Set/Dimension/Level switcher, Audio & Narration setup, Red companion link)
  const [railAudioOpen, setRailAudioOpen] = useState(true);
  const [isSwitchingLevel, setIsSwitchingLevel] = useState(false);
  const [switchLevelError, setSwitchLevelError] = useState<string | null>(null);
  const [manualCueTrigger, setManualCueTrigger] =
    useState<ManualNarrationTrigger | null>(null);
  const [manualCueStatus, setManualCueStatus] = useState<{
    playing: NarrationTargetType | null;
    text: string | null;
  }>({ playing: null, text: null });
  const [shareCopied, setShareCopied] = useState(false);

  // R2: 0D–7D dimension audio intro mockup mode & active speaker state
  const [dimensionIntroMode, setDimensionIntroMode] =
    useState<DimensionIntroPlaybackMode>('auto');
  const [playingDimIntro, setPlayingDimIntro] = useState<string | null>(null);
  const [playingPartIntro, setPlayingPartIntro] =
    useState<AudioIntroPartKey | null>(null);
  const [activeDimCaption, setActiveDimCaption] = useState<string | null>(null);
  const [externalAbortSeq, setExternalAbortSeq] = useState(0);

  // R3: Track TestRunnerPhase cleanly (reset only when session.id changes)
  const [testPhase, setTestPhase] = useState<TestRunnerPhase>('ready');
  const testPhaseRef = useRef<TestRunnerPhase>('ready');

  const handlePhaseChange = useCallback((nextPhase: TestRunnerPhase) => {
    testPhaseRef.current = nextPhase;
    setTestPhase(nextPhase);
  }, []);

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
      stopAllAudio();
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
    if (dimensionIntroMode === 'off' || audioMuted) {
      stopAllAudio();
      setPlayingDimIntro(null);
      setPlayingPartIntro(null);
      if (dimensionIntroMode === 'off') {
        setActiveDimCaption(null);
      }
    }
  }, [audioMuted, dimensionIntroMode]);

  useEffect(() => {
    sessionRef.current = session;
    if (prevSessionIdRef.current !== session.id) {
      prevSessionIdRef.current = session.id;
      stopDimensionIntroMockup();
      setPlayingDimIntro(null);
      setPlayingPartIntro(null);
      setActiveDimCaption(null);
      testPhaseRef.current = 'ready';
      setTestPhase('ready');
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

  // If a continuous 24-level test starts at a chosen level > 1, position the cursor at that level's first item
  const alignedInitialSessionIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!session.moduleKey || !session.testItems?.length) return;
    if (alignedInitialSessionIdRef.current === session.id) return;
    alignedInitialSessionIdRef.current = session.id;

    const targetLevel = session.testLevel ?? 1;
    if (targetLevel <= 1 || session.attempts.length > 0) return;

    const firstIdx = session.testItems.findIndex(
      (it) => it.level === targetLevel
    );
    if (firstIdx <= 0) return;

    const studentId = session.studentIds[0];
    if (!studentId) return;
    const currentQ = session.currentQuestionByStudent[studentId] ?? 1;
    if (currentQ !== 1) return;

    const nextQ = firstIdx + 1;
    const nextSession: ActiveLiveSession = {
      ...session,
      currentQuestionByStudent: {
        ...session.currentQuestionByStudent,
        [studentId]: nextQ,
      },
      maxQuestionByStudent: {
        ...session.maxQuestionByStudent,
        [studentId]: session.testItems.length,
      },
    };
    sessionRef.current = nextSession;
    onUpdateSession(() => nextSession);
  }, [onUpdateSession, session]);

  const selectedStudents = useMemo(
    () =>
      session.studentIds
        .map((id) => students.find((s) => s.id === id))
        .filter((s): s is Student => Boolean(s)),
    [session.studentIds, students]
  );

  const isTestMode = Boolean(session.moduleKey);
  const hasTestStarted = testPhase !== 'ready' || session.attempts.length > 0;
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

  const { config: observeMetricsConfig } = useObserveCanvasMetricsConfig();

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
      if (isResizingRef.current) {
        isResizingRef.current = false;
        setIsResizing(false);
      }
      document.body.style.cursor = '';
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      isResizingRef.current = false;
      document.body.style.cursor = '';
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
      const current = sessionRef.current;
      const fallback = getDefaultPlaybackSpeed(current.moduleKey);
      const clamped = clampAudioRate(speed, fallback);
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
      const current = sessionRef.current;
      const fallback = getDefaultPlaybackSpeed(current.moduleKey);
      const clamped = clampAudioRate(opts.playbackSpeed, fallback);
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

  const handleToggleRunnerOption = useCallback(
    (key: keyof Omit<TestRunnerOptions, 'playbackSpeed'>) => {
      const current = sessionRef.current;
      const fallback = getDefaultPlaybackSpeed(current.moduleKey);
      const base: TestRunnerOptions = {
        includeNumberPrefix: current.runnerOptions?.includeNumberPrefix ?? true,
        playColorFeedback: current.runnerOptions?.playColorFeedback ?? true,
        autoAdvance: current.runnerOptions?.autoAdvance ?? true,
        playbackSpeed: clampAudioRate(
          current.playbackSpeed ??
            current.runnerOptions?.playbackSpeed ??
            fallback,
          fallback
        ),
      };
      handleUpdateRunnerOptions({
        ...base,
        [key]: !base[key],
      });
    },
    [handleUpdateRunnerOptions]
  );

  const handleSwitchTestTarget = useCallback(
    async (nextSetId: TestSetId, nextLevel: number) => {
      const current = sessionRef.current;
      if (!current.moduleKey) return;

      const activeSetId = current.setId ?? 'Set 1';
      const sameSet = activeSetId === nextSetId;
      const running =
        testPhaseRef.current !== 'ready' || current.attempts.length > 0;
      if (
        !sameSet &&
        (running ||
          isTestSetLocked(nextSetId, {
            activeSetId,
            isTestRunning: running,
          }))
      ) {
        return;
      }
      const existingItems = current.testItems ?? [];

      // Fast-path: within the same Set, jump directly to nextLevel's first item in the continuous 24-level run (stays 'active', never resets to 'ready')
      if (sameSet && existingItems.length > 0) {
        const firstIdx = existingItems.findIndex((it) => it.level === nextLevel);
        if (firstIdx >= 0) {
          const nextQ = firstIdx + 1;
          const nextCurrentQ: Record<string, number> = {
            ...current.currentQuestionByStudent,
          };
          for (const sid of current.studentIds) {
            nextCurrentQ[sid] = nextQ;
          }
          const nextSession: ActiveLiveSession = {
            ...current,
            title: `${MODULE_TITLE_LABELS[current.moduleKey]} · ${nextSetId} · L${nextLevel}`,
            testLevel: nextLevel,
            currentQuestionByStudent: nextCurrentQ,
          };
          sessionRef.current = nextSession;
          onUpdateSession(() => nextSession);
          return;
        }
      }

      setIsSwitchingLevel(true);
      setSwitchLevelError(null);
      try {
        const moduleKey = current.moduleKey;
        const [packages, ...levelResults] = await Promise.all([
          dataStore.listTestPackages(moduleKey).catch(() => []),
          ...TEST_LEVELS_24.map((spec) =>
            dataStore.listTestItems(moduleKey, nextSetId, spec.level)
          ),
        ]);
        if (!isMountedRef.current) return;

        const allItems = levelResults.flatMap((res) => res.items);
        const matchedPackage = packages.find((p) => p.setId === nextSetId);
        const packageId =
          allItems[0]?.packageId ??
          matchedPackage?.id ??
          buildPreviewPackageId(moduleKey, nextSetId);
        const isPreviewFallback =
          levelResults.some((res) => res.isPreviewFallback) ||
          matchedPackage?.isPreviewFallback === true;

        const latest = sessionRef.current;
        const firstIdx = Math.max(
          0,
          allItems.findIndex((it) => it.level === nextLevel)
        );
        const nextQ = firstIdx + 1;
        const nextTotal = Math.max(1, allItems.length);
        const nextCurrentQ: Record<string, number> = {};
        const nextMaxQ: Record<string, number> = {};
        for (const sid of latest.studentIds) {
          nextCurrentQ[sid] = nextQ;
          nextMaxQ[sid] = nextTotal;
        }

        const nextSession: ActiveLiveSession = {
          ...latest,
          title: `${MODULE_TITLE_LABELS[moduleKey]} · ${nextSetId} · L${nextLevel}`,
          setId: nextSetId,
          packageId,
          testLevel: nextLevel,
          testItems: allItems,
          isPreviewFallback,
          currentQuestionByStudent: nextCurrentQ,
          maxQuestionByStudent: nextMaxQ,
        };
        sessionRef.current = nextSession;
        onUpdateSession(() => nextSession);
      } catch (err) {
        if (isMountedRef.current) {
          setSwitchLevelError(
            err instanceof Error ? err.message : 'Failed to switch test set.'
          );
        }
      } finally {
        if (isMountedRef.current) {
          setIsSwitchingLevel(false);
        }
      }
    },
    [onUpdateSession]
  );

  const handleTriggerManualCue = useCallback(
    (targetType: NarrationTargetType) => {
      stopDimensionIntroMockup();
      setPlayingDimIntro(null);
      setPlayingPartIntro(null);
      setManualCueTrigger((prev) => ({
        targetType,
        seq: (prev?.seq ?? 0) + 1,
      }));
    },
    []
  );

  const handleManualCueStatusChange = useCallback(
    (status: { playing: NarrationTargetType | null; text: string | null }) => {
      if (status.playing !== null) {
        setPlayingDimIntro(null);
        setPlayingPartIntro(null);
      }
      setManualCueStatus(status);
    },
    []
  );

  const handlePlayDimensionIntroAuto = useCallback(
    async (dimension: string, signal: AbortSignal) => {
      if (signal.aborted) return;
      const spec = getDimensionIntroSpec(dimension);
      if (isMountedRef.current) {
        setPlayingPartIntro(null);
        setPlayingDimIntro(dimension);
        setActiveDimCaption(spec.script);
      }
      await playDimensionIntroMockup(dimension, {
        audioMuted,
        signal,
        allowBrowserSpeechFallback: false,
      });
      if (isMountedRef.current) {
        setPlayingDimIntro((curr) => (curr === dimension ? null : curr));
      }
    },
    [audioMuted]
  );

  const handlePlayPartIntroAuto = useCallback(
    async (part: AudioIntroPartKey, signal: AbortSignal) => {
      if (signal.aborted) return;
      const spec = getPartIntroSpec(part);
      if (isMountedRef.current) {
        setPlayingDimIntro(null);
        setPlayingPartIntro(part);
        setActiveDimCaption(
          `${spec.title} (${spec.language.toUpperCase()} · ${spec.levelRange[0]}–${spec.levelRange[1]}) — ${spec.script}`
        );
      }
      await playPartIntroAudio(part, {
        audioMuted,
        signal,
        allowBrowserSpeechFallback: false,
      });
      if (isMountedRef.current) {
        setPlayingPartIntro((curr) => (curr === part ? null : curr));
      }
    },
    [audioMuted]
  );

  const handleManualDimSpeakerClick = useCallback(
    async (dimension: string) => {
      if (dimensionIntroMode === 'off') return;
      if (playingDimIntro === dimension) {
        stopDimensionIntroMockup();
        setPlayingDimIntro(null);
        setPlayingPartIntro(null);
        setActiveDimCaption(null);
        return;
      }

      // Abort any active TestRunner item/cue audio or Part Intro before playing manual dimension intro
      setExternalAbortSeq((seq) => seq + 1);
      setPlayingPartIntro(null);
      setManualCueStatus((prev) =>
        prev.playing ? { playing: null, text: prev.text } : prev
      );
      const spec = getDimensionIntroSpec(dimension);
      setPlayingDimIntro(dimension);
      setActiveDimCaption(spec.script);
      const outcome = await playDimensionIntroMockup(dimension, { audioMuted });
      if (isMountedRef.current && outcome) {
        setPlayingDimIntro((curr) => (curr === dimension ? null : curr));
      }
    },
    [audioMuted, dimensionIntroMode, playingDimIntro]
  );

  const handlePartIntroClick = useCallback(
    async (part: AudioIntroPartKey) => {
      if (dimensionIntroMode === 'off') return;
      if (playingPartIntro === part) {
        stopDimensionIntroMockup();
        setPlayingPartIntro(null);
        setActiveDimCaption(null);
        return;
      }

      stopDimensionIntroMockup();
      setPlayingDimIntro(null);
      setExternalAbortSeq((seq) => seq + 1);
      setManualCueStatus((prev) =>
        prev.playing ? { playing: null, text: prev.text } : prev
      );

      const spec = getPartIntroSpec(part);
      setPlayingPartIntro(part);
      setActiveDimCaption(
        `${spec.title} (${spec.language.toUpperCase()} · ${spec.levelRange[0]}–${spec.levelRange[1]}) — ${spec.script}`
      );
      const outcome = await playPartIntroAudio(part, { audioMuted });
      if (isMountedRef.current && outcome) {
        setPlayingPartIntro((curr) => (curr === part ? null : curr));
      }
    },
    [audioMuted, dimensionIntroMode, playingPartIntro]
  );

  const redShareUrl = useMemo(() => {
    if (session.moduleKey !== 'red_test' || !session.shareToken) return null;
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://app.local';
    return createRedScreenShareUrl(origin, session.id, session.shareToken);
  }, [session.id, session.moduleKey, session.shareToken]);

  const handleCopyRedShareUrl = useCallback(async () => {
    if (!redShareUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(redShareUrl);
      }
      setShareCopied(true);
      window.setTimeout(() => {
        if (isMountedRef.current) setShareCopied(false);
      }, 2000);
    } catch {
      setShareCopied(true);
    }
  }, [redShareUrl]);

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
          target.tagName === 'SELECT' ||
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
    <div className="flex-1 overflow-y-auto p-3 space-y-4 rail-scrollbar">
      {isDrawer && (
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <span className="font-display text-xs font-semibold text-white">
            {isTestMode ? 'Test Setup & Map' : 'Learner Map'}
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

      {/* 1-1 Test Setup Controls (Speed Slider, Audio & Narration Setup, Red Companion) */}
      {isTestMode && (() => {
        const includeNumberPrefix =
          session.runnerOptions?.includeNumberPrefix ?? true;
        const playColorFeedback =
          session.runnerOptions?.playColorFeedback ?? true;
        const autoAdvance = session.runnerOptions?.autoAdvance ?? true;
        const defaultSpeed = getDefaultPlaybackSpeed(session.moduleKey);
        const activeSpeed = clampAudioRate(
          session.playbackSpeed ??
            session.runnerOptions?.playbackSpeed ??
            defaultSpeed,
          defaultSpeed
        );

        return (
          <div
            data-testid="test-rail-setup"
            className="space-y-2 pb-2.5 border-b border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Blue Test Playback Speed Slider */}
            {session.moduleKey === 'blue_test' && (
              <div
                data-testid="rail-blue-speed"
                className="rounded-2xl border border-sky-400/30 bg-sky-500/10 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="rail-blue-speed-slider"
                    title="Playback Speed"
                    className="inline-flex items-center gap-1.5 text-sky-200"
                  >
                    <Gauge className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                    <span className="sr-only">Playback Speed</span>
                  </label>
                  <span
                    data-testid="blue-speed-value"
                    className="font-mono text-xs font-bold text-white tabular-nums"
                  >
                    {activeSpeed.toFixed(1)}x
                  </span>
                </div>
                <input
                  id="rail-blue-speed-slider"
                  type="range"
                  data-testid="blue-speed-slider"
                  aria-label="Playback Speed"
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  value={activeSpeed}
                  onChange={(e) =>
                    handlePlaybackSpeedChange(Number(e.target.value))
                  }
                  className="w-full accent-sky-400 cursor-pointer"
                />
                <div className="flex items-center justify-between font-mono text-[9px] text-sky-200/70">
                  <span>0.5x</span>
                  <span>1.5x</span>
                  <span>3.0x</span>
                </div>
              </div>
            )}

            {/* Green / Red Test Playback Speed Slider (default 1.0x) */}
            {(session.moduleKey === 'green_test' ||
              session.moduleKey === 'red_test') && (
              <div
                data-testid="rail-green-red-speed"
                className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="rail-green-red-speed-slider"
                    title="Playback Speed"
                    className="inline-flex items-center gap-1.5 text-emerald-200"
                  >
                    <Gauge className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                    <span className="sr-only">Playback Speed</span>
                  </label>
                  <span
                    data-testid="green-red-speed-value"
                    className="font-mono text-xs font-bold text-white tabular-nums"
                  >
                    {Number.isInteger(activeSpeed * 10)
                      ? `${activeSpeed.toFixed(1)}x`
                      : `${activeSpeed}x`}
                  </span>
                </div>
                <input
                  id="rail-green-red-speed-slider"
                  type="range"
                  data-testid="green-red-speed-slider"
                  aria-label="Playback Speed"
                  min={0.5}
                  max={2.0}
                  step={0.05}
                  value={Math.min(2.0, activeSpeed)}
                  onChange={(e) =>
                    handlePlaybackSpeedChange(Number(e.target.value))
                  }
                  className="w-full accent-emerald-400 cursor-pointer"
                />
                <div className="flex items-center justify-between font-mono text-[9px] text-emerald-200/70">
                  <span>0.5x</span>
                  <span>1.0x</span>
                  <span>2.0x</span>
                </div>
              </div>
            )}

            {/* Collapsible Audio & Narration Setup Panel (SVG-icon-first) */}
            <div
              data-testid="rail-audio-setup"
              className="rounded-2xl border border-white/10 bg-white/[0.03] overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={railAudioOpen}
                aria-label="Audio & Narration"
                title="Audio & Narration"
                onClick={() => setRailAudioOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-white/[0.04] transition-colors"
              >
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-300" aria-hidden="true" />
                  <Volume2 className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
                  <span className="sr-only">Audio &amp; Narration</span>
                </span>
                {railAudioOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                )}
              </button>

              {railAudioOpen && (
                <div className="px-2.5 pb-2.5 pt-1.5 space-y-2 border-t border-white/10">
                  {/* Manual Narration Cues (SVG-icon-first) */}
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { key: 'test_intro', label: 'Intro', shortLabel: 'I' },
                        { key: 'session_intro', label: 'Session', shortLabel: 'S' },
                        { key: 'test_endtro', label: 'Endtro', shortLabel: 'E' },
                      ] as const
                    ).map((cueBtn) => {
                      const isPlaying =
                        manualCueStatus.playing === cueBtn.key;
                      return (
                        <button
                          key={cueBtn.key}
                          type="button"
                          aria-label={cueBtn.label}
                          title={cueBtn.label}
                          onClick={() => handleTriggerManualCue(cueBtn.key)}
                          className={`inline-flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                            isPlaying
                              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                              : 'border-white/10 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {isPlaying ? (
                            <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                          ) : (
                            <Play className="w-3 h-3 shrink-0 fill-current" aria-hidden="true" />
                          )}
                          <span aria-hidden="true" className="font-mono text-[10px]">
                            {cueBtn.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  {manualCueStatus.text && (
                    <p className="text-[10px] text-slate-400 truncate">
                      {manualCueStatus.text}
                    </p>
                  )}

                  {/* Runner Option Toggles (SVG-icon-first) */}
                  <div className="grid grid-cols-3 gap-1">
                    <button
                      type="button"
                      aria-label="# Prefix"
                      title="# Prefix"
                      aria-pressed={includeNumberPrefix}
                      onClick={() =>
                        handleToggleRunnerOption('includeNumberPrefix')
                      }
                      className={`inline-flex items-center justify-center rounded-lg border p-1.5 transition-colors ${
                        includeNumberPrefix
                          ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Hash className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label="Color Sound"
                      title="Color Sound"
                      aria-pressed={playColorFeedback}
                      onClick={() =>
                        handleToggleRunnerOption('playColorFeedback')
                      }
                      className={`inline-flex items-center justify-center rounded-lg border p-1.5 transition-colors ${
                        playColorFeedback
                          ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Music className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label="Auto-Advance"
                      title="Auto-play audio on Next (Auto-Advance)"
                      aria-pressed={autoAdvance}
                      onClick={() => handleToggleRunnerOption('autoAdvance')}
                      className={`inline-flex items-center justify-center rounded-lg border p-1.5 transition-colors ${
                        autoAdvance
                          ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
                          : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Red Companion Link Setup (Red Test only, SVG-icon-first) */}
            {session.moduleKey === 'red_test' && redShareUrl && (
              <div
                data-testid="rail-red-companion"
                className="rounded-2xl border border-rose-400/30 bg-rose-500/10 p-2 flex items-center gap-1.5"
              >
                <span
                  title="Student Hint Screen"
                  className="inline-flex items-center justify-center p-1 text-rose-200 shrink-0"
                >
                  <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <button
                  type="button"
                  aria-label={
                    shareCopied ? 'Link Copied' : 'Share Student Hint Screen'
                  }
                  title={
                    shareCopied ? 'Link Copied' : 'Share Student Hint Screen'
                  }
                  onClick={() => void handleCopyRedShareUrl()}
                  className="flex-1 inline-flex items-center justify-center rounded-lg border border-rose-400/40 bg-rose-500/20 p-1.5 text-rose-100 hover:bg-rose-500/30 transition-colors"
                >
                  {shareCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
                <a
                  href={redShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open Student Hint Screen"
                  title="Open Student Hint Screen in new tab"
                  className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/10 p-1.5 text-slate-200 hover:text-white hover:bg-white/15 shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            )}
          </div>
        );
      })()}

      {/* R2 & R3: 0D–7D Dimension Intro Mode Selector + Part I (EN) & Part II (VI) Audio Intros */}
      {isTestMode && (
        <div
          data-testid="dimension-intro-mode-selector"
          onClick={(e) => e.stopPropagation()}
          className="rounded-2xl border border-white/10 bg-white/[0.03] p-2 space-y-1.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              title="0D–7D Intro Audio"
              className="inline-flex items-center gap-1 text-slate-300"
            >
              <AudioLines className="w-3.5 h-3.5 text-indigo-300" aria-hidden="true" />
              <span className="sr-only">0D–7D Intro Audio</span>
            </span>
            <span className="font-mono text-[9px] text-slate-400 uppercase">
              {dimensionIntroMode}
            </span>
          </div>
          <div
            role="group"
            aria-label="Dimension intro playback mode"
            className="grid grid-cols-3 gap-1"
          >
            {(
              [
                { value: 'auto', label: 'Auto', shortLabel: 'Auto', icon: 'auto' },
                { value: 'manual', label: 'Manual', shortLabel: 'Man', icon: 'manual' },
                { value: 'off', label: 'Off', shortLabel: 'Off', icon: 'off' },
              ] as const
            ).map((opt) => {
              const selected = dimensionIntroMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  data-testid={`dim-intro-mode-${opt.value}`}
                  aria-label={opt.label}
                  title={opt.label}
                  aria-pressed={selected}
                  onClick={() => setDimensionIntroMode(opt.value)}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    selected
                      ? 'border-indigo-400/60 bg-indigo-500/25 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.icon === 'auto' ? (
                    <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : opt.icon === 'manual' ? (
                    <Hand className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : (
                    <VolumeX className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  <span aria-hidden="true" className="text-[9px]">
                    {opt.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1 pt-0.5">
            {(
              [
                {
                  key: 'part_1' as const,
                  testId: 'audio-intro-part-1',
                  badge: 'I · EN',
                  ariaLabel: 'Part I Audio Intro (12 EN sentences)',
                  title: 'Part I: First 12 sentences (EN)',
                },
                {
                  key: 'part_2' as const,
                  testId: 'audio-intro-part-2',
                  badge: 'II · VI',
                  ariaLabel: 'Part II Audio Intro (12 VI sentences)',
                  title: 'Part II: Next 12 sentences (VI)',
                },
              ]
            ).map((partBtn) => {
              const isPlaying = playingPartIntro === partBtn.key;
              const isDisabled = dimensionIntroMode === 'off';
              return (
                <button
                  key={partBtn.key}
                  type="button"
                  data-testid={partBtn.testId}
                  aria-label={partBtn.ariaLabel}
                  title={isDisabled ? `${partBtn.title} (Off)` : partBtn.title}
                  aria-pressed={isPlaying}
                  disabled={isDisabled}
                  onClick={() => void handlePartIntroClick(partBtn.key)}
                  className={`inline-flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                    isDisabled
                      ? 'border-white/5 bg-white/[0.02] text-slate-600 cursor-not-allowed'
                      : isPlaying
                        ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-100'
                        : 'border-white/10 bg-white/[0.04] text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {isDisabled ? (
                    <VolumeX className="w-3 h-3 shrink-0" aria-hidden="true" />
                  ) : isPlaying ? (
                    <Square className="w-2.5 h-2.5 fill-current shrink-0" aria-hidden="true" />
                  ) : (
                    <Volume2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                  )}
                  <span aria-hidden="true" className="font-mono text-[9px] font-bold">
                    {partBtn.badge}
                  </span>
                </button>
              );
            })}
          </div>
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

        const currentTestItem =
          isTestMode && totalTestItems > 0
            ? session.testItems?.[Math.max(0, currentQ - 1)]
            : undefined;
        const activeTestLevel =
          currentTestItem?.level ?? session.testLevel ?? 1;

        return (
          <div
            key={student.id}
            onClick={() => focusStudent(student.id)}
            className={`rounded-2xl border p-2.5 space-y-2 transition-colors cursor-pointer ${
              isActive
                ? 'border-indigo-400/50 bg-indigo-500/10'
                : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.04]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`h-6 w-6 rounded-full font-display text-[10px] font-bold flex items-center justify-center shrink-0 ${
                    isActive
                      ? 'bg-indigo-500 text-white'
                      : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="font-display text-xs font-semibold text-white truncate leading-tight">
                    {student.name}
                  </div>
                  <div className="font-mono text-[10px] text-slate-400 tabular-nums leading-tight">
                    {isTestMode
                      ? `Q${currentQ}/${totalTestItems || 24} · ${metrics.finalizedCount} scored`
                      : `${metrics.finalizedCount}/${maxQ} done`}
                  </div>
                </div>
              </div>

              {observeMetricsConfig.liveN && (
                <div
                  data-testid="observe-metric-liveN"
                  className={`px-1.5 py-0.5 rounded-lg font-mono text-[10px] font-bold tabular-nums shrink-0 ${
                    isProbeOpen
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-white/5 text-slate-300 border border-white/10'
                  }`}
                >
                  {liveN !== null ? `n=${liveN}` : 'n=—'}
                </div>
              )}
            </div>

            {/* Standard Observe Mode: Dynamic Circular Dot Heatmap (hidden in Test Mode where 1..24 grid IS the question map) */}
            {!isTestMode && (
              <div
                data-testid="observe-dot-heatmap"
                className="flex flex-wrap gap-1.5"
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
                      className={`h-6 w-6 rounded-full font-mono text-[10px] font-bold flex items-center justify-center tabular-nums transition-transform hover:scale-110 ${
                        isCurrent
                          ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-950'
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
            )}

            {/* Test Mode: Unified Set 1/2/3 + Colored 1..24 Question Grid Grouped by Dimension (0D–7D) */}
            {isTestMode && idx === 0 && (() => {
              const activeSetId: TestSetId = session.setId ?? 'Set 1';
              return (
                <div
                  data-testid="rail-dimension-list"
                  className="pt-2 border-t border-white/10 space-y-1.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div
                      role="group"
                      aria-label="Switch test set"
                      className="grid grid-cols-3 gap-1 flex-1"
                    >
                      {TEST_SETS.map((setOption) => {
                        const selected = activeSetId === setOption;
                        const locked = isTestSetLocked(setOption, {
                          activeSetId,
                          isTestRunning: hasTestStarted,
                        });
                        return (
                          <button
                            key={setOption}
                            type="button"
                            disabled={isSwitchingLevel || locked}
                            aria-disabled={locked}
                            aria-pressed={selected}
                            data-set-locked={locked ? 'true' : 'false'}
                            onClick={() => {
                              if (locked) return;
                              void handleSwitchTestTarget(
                                setOption,
                                activeTestLevel
                              );
                            }}
                            className={`inline-flex items-center justify-center gap-1 rounded-md border px-1 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                              locked
                                ? 'border-white/10 bg-white/[0.02] text-slate-500 cursor-not-allowed opacity-60'
                                : selected
                                  ? 'border-indigo-400/60 bg-indigo-500/25 text-white'
                                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
                            }`}
                          >
                            {locked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                            <span>{setOption}</span>
                          </button>
                        );
                      })}
                    </div>
                    {isSwitchingLevel && (
                      <Loader2 className="w-3 h-3 animate-spin text-indigo-300 shrink-0" />
                    )}
                  </div>

                  {switchLevelError && (
                    <div
                      role="alert"
                      className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-[10px] text-rose-200"
                    >
                      {switchLevelError}
                    </div>
                  )}

                  {activeDimCaption && (
                    <div
                      data-testid="dim-intro-caption"
                      className="rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-2 py-1 text-[10px] text-indigo-100 leading-snug"
                    >
                      {activeDimCaption}
                    </div>
                  )}

                  <div className="space-y-1">
                    {TEST_LEVEL_GROUPS.map((group) => {
                      const isDimPlaying = playingDimIntro === group.dimension;
                      const speakerDisabled = dimensionIntroMode === 'off';
                      return (
                        <div
                          key={group.mode}
                          data-testid={`rail-dim-group-${group.dimension}`}
                          className="flex items-center gap-1"
                        >
                          <span className="w-7 font-mono text-[10px] font-semibold text-slate-400 shrink-0">
                            {group.dimension}
                          </span>
                          <button
                            type="button"
                            data-testid={`dim-intro-speaker-${group.dimension}`}
                            aria-label={`Play ${group.dimension} intro`}
                            aria-pressed={isDimPlaying}
                            disabled={speakerDisabled}
                            onClick={() =>
                              void handleManualDimSpeakerClick(group.dimension)
                            }
                            title={
                              speakerDisabled
                                ? `${group.dimension} intro off`
                                : getDimensionIntroSpec(group.dimension).script
                            }
                            className={`h-5 w-5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                              speakerDisabled
                                ? 'border-white/5 bg-white/[0.02] text-slate-600 cursor-not-allowed'
                                : isDimPlaying
                                  ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:text-white hover:bg-white/10'
                            }`}
                          >
                            {speakerDisabled ? (
                              <VolumeX className="w-2.5 h-2.5" />
                            ) : isDimPlaying ? (
                              <Square className="w-2.5 h-2.5 fill-current" />
                            ) : (
                              <Volume2 className="w-2.5 h-2.5" />
                            )}
                          </button>
                          <div className="grid grid-cols-3 gap-1 flex-1">
                          {group.levels.map((spec) => {
                            const matchedIdx =
                              session.testItems?.findIndex(
                                (it) => it.level === spec.level
                              ) ?? -1;
                            const qNum =
                              matchedIdx >= 0 ? matchedIdx + 1 : spec.level;
                            const att = getAttemptFor(student.id, qNum);
                            const isOpen = att?.status === 'probe_open';
                            const meta = att
                              ? SPECTRUM_META[att.effectiveColor]
                              : null;
                            const depth = att ? getAttemptChunkDepth(att) : null;
                            const isCurrent =
                              currentQ === qNum || activeTestLevel === spec.level;

                            return (
                              <button
                                key={spec.level}
                                type="button"
                                data-testid={`rail-level-btn-${spec.level}`}
                                data-attempt-color={
                                  att ? att.effectiveColor : ''
                                }
                                disabled={isSwitchingLevel}
                                aria-pressed={isCurrent}
                                title={`Q${spec.level} · M${spec.mode} ${spec.dimension} · ${spec.handFlowName} (${spec.flowType})${
                                  meta ? ` · ${meta.label}` : ''
                                }${depth ? ` (n=${depth})` : ''}`}
                                onClick={() => {
                                  void handleSwitchTestTarget(
                                    activeSetId,
                                    spec.level
                                  );
                                  if (isDrawer) setMobileRailOpen(false);
                                }}
                                className={`rounded-md py-0.5 text-center font-mono text-[10px] font-bold tabular-nums transition-all ${
                                  isCurrent
                                    ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-950'
                                    : 'hover:brightness-110'
                                } ${
                                  !att
                                    ? 'border border-white/10 bg-white/[0.05] text-slate-300 hover:bg-white/10 hover:text-white'
                                    : ''
                                }`}
                                style={
                                  att && meta
                                    ? {
                                        backgroundColor: isOpen
                                          ? 'rgba(34, 197, 94, 0.25)'
                                          : meta.hex,
                                        color: isOpen
                                          ? '#86efac'
                                          : meta.textOnColor,
                                        border: isOpen
                                          ? `1.5px solid ${SPECTRUM_META.green.hex}`
                                          : '1px solid transparent',
                                      }
                                    : undefined
                                }
                              >
                                {spec.level}
                              </button>
                            );
                          })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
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
          {/* Desktop Collapsible/Resizable Dark Rail (hidden on <640px; unmounted while mobile drawer is open to avoid duplicate controls in DOM) */}
          {!desktopRailCollapsed && !mobileRailOpen && (
            <aside
              data-testid="desktop-learner-rail"
              className="hidden sm:flex relative border-r border-white/10 bg-slate-950 flex-col shrink-0 select-none overflow-hidden"
              style={{ width: `${railWidth}px` }}
            >
              {renderRailContent(false)}
              <div
                role="separator"
                tabIndex={0}
                aria-orientation="vertical"
                aria-label="Resize left rail"
                aria-valuenow={railWidth}
                aria-valuemin={204}
                aria-valuemax={360}
                onPointerDown={() => {
                  isResizingRef.current = true;
                  setIsResizing(true);
                  document.body.style.cursor = 'col-resize';
                }}
                onDoubleClick={() => setRailWidth(248)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    setRailWidth((prev) => Math.max(204, prev - 12));
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    setRailWidth((prev) => Math.min(360, prev + 12));
                  }
                }}
                className={`group touch-none select-none flex items-center justify-center absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-indigo-400/50 transition-colors ${
                  isResizing ? 'bg-indigo-400/60' : ''
                }`}
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none w-0.5 h-8 rounded-full bg-white/10 group-hover:bg-indigo-300/80 transition-colors"
                />
              </div>
            </aside>
          )}

          {/* Mobile Slide-Over Overlay Drawer (<640px) */}
          {mobileRailOpen && (
            <div
              className="sm:hidden fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex"
              onClick={() => setMobileRailOpen(false)}
            >
              <aside
                data-testid="mobile-learner-drawer"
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
              - Red Test (1 student): widened container for 2-column split (Red content + Scoring Dock)
              - Other 1-student sessions: centered single column */}
          <main className="flex-1 min-h-0 overflow-hidden p-1.5 sm:p-4 bg-slate-950">
            {(() => {
              const isRedTeacherSplit =
                isTestMode && session.moduleKey === 'red_test' && !isSplit;
              return (
            <div
              className={`h-full min-h-0 grid gap-1.5 sm:gap-4 ${
                isSplit
                  ? 'grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1'
                  : isRedTeacherSplit
                    ? 'grid-cols-1 grid-rows-1 max-w-6xl mx-auto'
                    : isTestMode
                      ? 'grid-cols-1 grid-rows-1 max-w-2xl mx-auto'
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
                  : isRedTeacherSplit
                    ? 'h-[clamp(3.25rem,7.6dvh,4.25rem)] w-[clamp(3.25rem,7.6dvh,4.25rem)] md:h-[clamp(4.25rem,10.5dvh,5.5rem)] md:w-[clamp(4.25rem,10.5dvh,5.5rem)]'
                    : isTestMode
                      ? 'h-[clamp(3.6rem,9.2dvh,4.75rem)] w-[clamp(3.6rem,9.2dvh,4.75rem)] md:h-[clamp(4.25rem,10.2dvh,5.5rem)] md:w-[clamp(4.25rem,10.2dvh,5.5rem)]'
                      : 'h-[clamp(6.75rem,15.5dvh,9rem)] w-[clamp(6.75rem,15.5dvh,9rem)]';

                const primaryTextClass = isSplit
                  ? 'text-xs md:text-sm lg:text-base'
                  : isTestMode
                    ? 'text-xs md:text-sm lg:text-base'
                    : 'text-[clamp(1.1rem,2.2dvh,1.45rem)]';

                const probeLabelClass = isSplit
                  ? 'text-[11px] md:text-sm lg:text-base'
                  : isTestMode
                    ? 'text-xs md:text-sm lg:text-base'
                    : 'text-[clamp(1.05rem,2.1dvh,1.4rem)]';

                const probeSubClass = isSplit
                  ? 'text-[9px] md:text-[11px]'
                  : isTestMode
                    ? 'text-[10px] md:text-xs'
                    : 'text-xs sm:text-sm';

                const pillStyleClass =
                  feedback.phase === 'saved'
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                    : feedback.phase === 'not-saved'
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-100'
                    : feedback.phase === 'saving'
                    ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-400';

                const testModuleMeta =
                  isTestMode && session.moduleKey
                    ? TEST_MODULE_CARD_META[session.moduleKey]
                    : null;

                const cardBorderClass = isShaking
                  ? 'border-rose-400/80 bg-rose-950/20 ring-2 ring-rose-500/40'
                  : isActive
                  ? testModuleMeta
                    ? testModuleMeta.cardBorderClass
                    : 'border-indigo-300/70 bg-indigo-500/10 ring-2 ring-indigo-300/40'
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
                    data-test-module={
                      isTestMode && session.moduleKey
                        ? session.moduleKey
                        : 'observe'
                    }
                    data-dock-mode={isProbeOpen ? 'probe' : 'primary'}
                    data-hit-seq={lastHit?.hitSeq ?? 0}
                    data-last-hit-color={lastHit?.color ?? ''}
                    onClick={() => focusStudent(student.id)}
                    className={`relative min-h-0 rounded-3xl border shadow-2xl px-3 py-1.5 sm:px-5 sm:py-3.5 flex flex-col justify-between overflow-hidden transition-colors cursor-pointer ${cardBorderClass}`}
                  >
                    {testModuleMeta && (
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-x-0 top-0 h-1 ${testModuleMeta.topAccentClass}`}
                      />
                    )}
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

                    {/* 1. Compact Header: Chunks Logo (Left) + Student Name & Info (Center) + Save Pill / Test Badge / Heatmap (Right) */}
                    <div className="relative z-10 grid grid-cols-[auto_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 shrink-0">
                      {/* Left: Chunks Brand Logo */}
                      <div
                        data-testid="observe-chunks-logo"
                        className="order-1 flex items-center justify-start shrink-0"
                      >
                        <img
                          src="/logo.png"
                          alt="Chunks"
                          className="h-4 sm:h-5 md:h-6 lg:h-7 w-auto max-w-[6.5rem] md:max-w-[7.5rem] rounded object-contain shadow-sm ring-1 ring-white/15 opacity-95 select-none pointer-events-none"
                        />
                      </div>

                      {/* Center: Student Name & Compact Info */}
                      <div className="order-3 col-span-2 md:order-2 md:col-span-1 flex items-center justify-center gap-2 sm:gap-2.5 min-w-0">
                        <div
                          className={`h-7 w-7 sm:h-8 sm:w-8 rounded-full font-display text-[11px] sm:text-xs font-bold flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-indigo-500 text-white'
                              : 'bg-white/10 text-slate-200'
                          }`}
                        >
                          {initials}
                        </div>
                        <div className="min-w-0 text-left">
                          <div className="flex items-center justify-center md:justify-start gap-1.5 min-w-0">
                            {isTestMode && session.moduleKey && (
                              <span
                                data-testid="test-module-dot"
                                title={MODULE_DOT_META[session.moduleKey].label}
                                aria-label={MODULE_DOT_META[session.moduleKey].label}
                                className={`h-2.5 w-2.5 rounded-full shrink-0 ${MODULE_DOT_META[session.moduleKey].dotClass}`}
                              />
                            )}
                            <h2 className="font-display text-sm sm:text-base font-bold text-white truncate leading-tight">
                              {student.name}
                            </h2>
                            {!isTestMode && observeMetricsConfig.dayPill && (
                              <span
                                data-testid="observe-metric-dayPill"
                                className="rounded-full border border-white/15 bg-white/5 px-1.5 py-[1px] font-mono text-[10px] text-slate-300 whitespace-nowrap shrink-0"
                              >
                                {dayPillText}
                              </span>
                            )}
                          </div>
                          {(observeMetricsConfig.rfc ||
                            observeMetricsConfig.percentC) && (
                            <div className="flex items-center justify-center md:justify-start gap-1 sm:gap-1.5 mt-0.5 font-mono tabular-nums min-w-0">
                              {observeMetricsConfig.rfc && (
                                <span
                                  data-testid="observe-metric-rfc"
                                  className="rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] text-slate-200 whitespace-nowrap"
                                >
                                  {rfcLabel}
                                </span>
                              )}
                              {observeMetricsConfig.percentC && (
                                <span
                                  data-testid="observe-metric-percentC"
                                  className="inline-flex items-center gap-1 rounded-full bg-white/10 px-1.5 py-[1px] text-[10px] text-slate-200 whitespace-nowrap"
                                >
                                  {bandMeta && (
                                    <span
                                      className="w-1.5 h-1.5 rounded-full shrink-0"
                                      style={{ backgroundColor: bandMeta.hex }}
                                    />
                                  )}
                                  <span>{percentCLabel}</span>
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Save-State Feedback Pill + Distinct Colored Test-Mode Badge + Heatmap icon button */}
                      <div className="order-2 md:order-3 flex items-center justify-end gap-1 sm:gap-1.5 shrink-0">
                        <div
                          data-testid={`save-status-${student.id}`}
                          data-save-state={feedback.phase}
                          role={feedback.phase === 'not-saved' ? 'alert' : 'status'}
                          aria-live={
                            feedback.phase === 'not-saved' ? 'assertive' : 'polite'
                          }
                          title={feedback.errorDetail || feedback.message}
                          className={`inline-flex items-center gap-1 min-w-0 ${
                            isTestMode
                              ? 'max-w-[96px] sm:max-w-[180px]'
                              : 'max-w-[140px] sm:max-w-[210px]'
                          } rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-medium transition-colors ${pillStyleClass} ${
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

                        {isTestMode && session.moduleKey && (
                          <StudentCardTestBadge moduleKey={session.moduleKey} />
                        )}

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

                    {/* 2 & 4. Center Stage: Red Test uses 2-Column Split (Content + Scoring Dock); others keep Centered Vertical Stack */}
                    {(() => {
                      const scoringDockNode = (
                        <div className="flex flex-col items-center justify-center gap-1 sm:gap-2 shrink-0">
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
                      );

                      const testRunnerNode =
                        isTestMode && idx === 0 ? (
                          <TestRunnerPanel
                            session={session}
                            currentQuestion={rawCurrentQ}
                            audioMuted={audioMuted}
                            onToggleAudioMuted={onToggleAudioMuted}
                            onPlaybackSpeedChange={handlePlaybackSpeedChange}
                            onFinishAndSave={() => setShowSummary(true)}
                            onUpdateRunnerOptions={handleUpdateRunnerOptions}
                            onPhaseChange={handlePhaseChange}
                            dimensionIntroMode={dimensionIntroMode}
                            onPlayDimensionIntro={handlePlayDimensionIntroAuto}
                            onPlayPartIntro={handlePlayPartIntroAuto}
                            externalAbortSeq={externalAbortSeq}
                            manualCueTrigger={manualCueTrigger}
                            onManualCueStatusChange={handleManualCueStatusChange}
                            layoutMode={isRedTeacherSplit ? 'split' : 'stacked'}
                            studentName={student.name}
                          />
                        ) : null;

                      if (isRedTeacherSplit && idx === 0 && testRunnerNode) {
                        return (
                          <RedTeacherSplitLayout
                            dock={scoringDockNode}
                            content={testRunnerNode}
                          />
                        );
                      }

                      return (
                        <div
                          className={`relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center ${
                            isTestMode && idx === 0
                              ? 'gap-3 sm:gap-4 w-full max-w-2xl mx-auto'
                              : 'gap-1 sm:gap-2'
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {scoringDockNode}

                          {testRunnerNode && (
                            <div className="w-full max-w-xl shrink-0">
                              {testRunnerNode}
                            </div>
                          )}
                        </div>
                      );
                    })()}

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
              );
            })()}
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
