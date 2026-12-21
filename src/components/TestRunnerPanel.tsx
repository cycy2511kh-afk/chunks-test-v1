import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FastForward,
  Gauge,
  Loader2,
  Play,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  NarrationConfigRecord,
  NarrationTargetType,
  RedHintRevealMode,
  TestItem,
  TestModuleKey,
  TestRunnerOptions,
} from '../types/scoring';
import { stopAllAudio } from '../lib/audio-playback-controller';
import { dataStore } from '../lib/data-store';
import {
  AudioIntroPartKey,
  DimensionIntroPlaybackMode,
  getDimensionIntroSpec,
  getPartIntroForLevel,
  getPartIntroSpec,
  playPartIntroAudio,
  stopDimensionIntroMockup,
} from '../lib/dimension-intro-audio';
import { resolveNarrationCue } from '../lib/narration-resolver';
import {
  buildPreviewPackageId,
  clampAudioRate,
  getDefaultPlaybackSpeed,
  getTestLevelSpec,
  GREEN_RED_SPEED_DEFAULT,
  GREEN_RED_SPEED_PRESETS,
} from '../lib/test-catalog-preview';
import {
  playAudioUrl,
  playTestItemSequence,
  unlockBrowserAudio,
} from '../lib/test-audio-runner';
import {
  buildRedSecondaryPayload,
  createRedScreenShareUrl,
  redScreenSyncBridge,
} from '../lib/red-sync';
import type { ActiveLiveSession } from './LiveObserveBoard';
import { PromptFontSizeScale, RedSentenceLine } from './RedSentenceLine';

export type TestRunnerPhase = 'ready' | 'intro' | 'active' | 'endtro';

export interface ManualNarrationTrigger {
  targetType: NarrationTargetType;
  seq: number;
}

export interface TestRunnerPanelProps {
  session: ActiveLiveSession;
  currentQuestion: number;
  audioMuted: boolean;
  onToggleAudioMuted?: () => void;
  onPlaybackSpeedChange?: (speed: number) => void;
  onFinishAndSave: () => void;
  onUpdateRunnerOptions?: (opts: TestRunnerOptions) => void;
  onPhaseChange?: (phase: TestRunnerPhase) => void;
  dimensionIntroMode?: DimensionIntroPlaybackMode;
  onPlayDimensionIntro?: (
    dimension: string,
    signal: AbortSignal
  ) => Promise<void>;
  onPlayPartIntro?: (
    part: AudioIntroPartKey,
    signal: AbortSignal
  ) => Promise<void>;
  externalAbortSeq?: number;
  manualCueTrigger?: ManualNarrationTrigger | null;
  onManualCueStatusChange?: (status: {
    playing: NarrationTargetType | null;
    text: string | null;
  }) => void;
  layoutMode?: 'stacked' | 'split';
  studentName?: string;
}

const DEFAULT_RUNNER_OPTIONS: TestRunnerOptions = {
  includeNumberPrefix: true,
  playColorFeedback: true,
  autoAdvance: true,
  playbackSpeed: GREEN_RED_SPEED_DEFAULT,
};

function formatSpeedLabel(rate: number): string {
  return Number.isInteger(rate * 10) ? `${rate.toFixed(1)}x` : `${rate}x`;
}

const PRIMARY_PROMPT_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-xs sm:text-sm md:text-base',
  md: 'text-sm sm:text-base md:text-lg',
  lg: 'text-base sm:text-lg md:text-xl',
};

const SECONDARY_PROMPT_SIZE_CLASS: Record<PromptFontSizeScale, string> = {
  sm: 'text-[11px] sm:text-xs',
  md: 'text-xs sm:text-sm',
  lg: 'text-sm sm:text-base',
};

export const TestRunnerPanel: React.FC<TestRunnerPanelProps> = ({
  session,
  currentQuestion,
  audioMuted,
  onToggleAudioMuted,
  onPlaybackSpeedChange,
  onFinishAndSave,
  onUpdateRunnerOptions,
  onPhaseChange,
  dimensionIntroMode = 'auto',
  onPlayDimensionIntro,
  onPlayPartIntro,
  externalAbortSeq = 0,
  manualCueTrigger = null,
  onManualCueStatusChange,
  layoutMode = 'stacked',
  studentName,
}) => {
  const isSplitLayout = layoutMode === 'split';
  const moduleKey: TestModuleKey = session.moduleKey ?? 'green_test';
  const items: TestItem[] = session.testItems ?? [];
  const totalItems = items.length;
  const currentItem: TestItem | undefined =
    currentQuestion >= 1 && currentQuestion <= totalItems
      ? items[currentQuestion - 1]
      : undefined;
  const level = currentItem?.level ?? session.testLevel ?? items[0]?.level ?? 1;
  const levelSpec = useMemo(() => getTestLevelSpec(level), [level]);
  const levelItems = useMemo(
    () => items.filter((it) => it.level === level),
    [items, level]
  );
  const totalInLevel = levelItems.length || totalItems;
  const itemOrderInLevel = useMemo(() => {
    if (!currentItem) return Math.min(totalInLevel, Math.max(1, currentQuestion));
    const idx = levelItems.findIndex((it) => it.id === currentItem.id);
    return idx >= 0 ? idx + 1 : 1;
  }, [currentItem, currentQuestion, levelItems, totalInLevel]);

  const defaultSpeed = getDefaultPlaybackSpeed(moduleKey);

  const runnerOptions: TestRunnerOptions = useMemo(
    () => ({
      ...DEFAULT_RUNNER_OPTIONS,
      ...(session.runnerOptions ?? {}),
      playbackSpeed: clampAudioRate(
        session.playbackSpeed ??
          session.runnerOptions?.playbackSpeed ??
          defaultSpeed,
        defaultSpeed
      ),
    }),
    [defaultSpeed, session.playbackSpeed, session.runnerOptions]
  );

  const [phase, setPhase] = useState<TestRunnerPhase>('ready');
  const [introStepLabel, setIntroStepLabel] = useState<string | null>(null);
  const [introCueLabel, setIntroCueLabel] = useState<string | null>(null);
  const [audioStatus, setAudioStatus] = useState<
    'idle' | 'session-intro' | 'prefix' | 'item' | 'manual-read-direct'
  >('idle');
  const [shareCopied, setShareCopied] = useState(false);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [fontSizeScale, setFontSizeScale] = useState<PromptFontSizeScale>('md');
  const [redRevealMode, setRedRevealMode] = useState<RedHintRevealMode>('step');
  const [redRevealedCount, setRedRevealedCount] = useState<number>(1);
  const redRevealModeRef = useRef<RedHintRevealMode>(redRevealMode);
  redRevealModeRef.current = redRevealMode;
  const [narrationLoaded, setNarrationLoaded] = useState(false);
  const [packageConfigs, setPackageConfigs] = useState<NarrationConfigRecord[]>(
    []
  );
  const [sessionOverrides, setSessionOverrides] = useState<
    NarrationConfigRecord[]
  >([]);

  const isMountedRef = useRef(true);
  const hasStartedRef = useRef(false);
  const introPlayedRef = useRef(false);
  const playedPartsRef = useRef<Set<AudioIntroPartKey>>(new Set());
  const endtroPlayedRef = useRef(false);
  const prevQuestionRef = useRef<number>(currentQuestion);
  const prevLevelRef = useRef<number>(level);
  const lastManualCueSeqRef = useRef<number>(0);
  const lastExternalAbortSeqRef = useRef<number>(externalAbortSeq);
  const abortRef = useRef<AbortController | null>(null);
  const narrationLoadPromiseRef = useRef<
    Promise<{
      pkg: NarrationConfigRecord[];
      sess: NarrationConfigRecord[];
    }> | null
  >(null);

  const abortActiveAudio = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    stopAllAudio();
  }, []);

  const createAbortSignal = useCallback((): AbortSignal => {
    abortActiveAudio();
    const controller = new AbortController();
    abortRef.current = controller;
    return controller.signal;
  }, [abortActiveAudio]);

  // Reset ONLY on session.id change — NEVER reset to 'ready' on level jump/advance!
  useEffect(() => {
    isMountedRef.current = true;
    hasStartedRef.current = false;
    introPlayedRef.current = false;
    playedPartsRef.current = new Set();
    endtroPlayedRef.current = false;
    prevQuestionRef.current = currentQuestion;
    prevLevelRef.current = level;
    setPhase('ready');
    setIntroStepLabel(null);
    setIntroCueLabel(null);
    setAudioStatus('idle');
    setSpeedMenuOpen(false);
    onManualCueStatusChange?.({ playing: null, text: null });

    return () => {
      isMountedRef.current = false;
      abortActiveAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  // Abort active TestRunner audio when external speaker preview is triggered
  useEffect(() => {
    if (externalAbortSeq === lastExternalAbortSeqRef.current) return;
    lastExternalAbortSeqRef.current = externalAbortSeq;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setAudioStatus('idle');
    setIntroStepLabel(null);
    if (phase === 'intro') {
      setIntroCueLabel(null);
      setPhase('active');
    }
  }, [externalAbortSeq, phase]);

  // Notify parent on phase changes
  useEffect(() => {
    onPhaseChange?.(phase);
  }, [onPhaseChange, phase]);

  // Load package configs & session narration overrides
  useEffect(() => {
    let active = true;
    setNarrationLoaded(false);

    const pkgId =
      session.packageId ||
      (session.setId
        ? buildPreviewPackageId(moduleKey, session.setId)
        : undefined);

    const loader = Promise.all([
      pkgId
        ? dataStore.listNarrationConfigs(pkgId).catch(() => [])
        : Promise.resolve([]),
      dataStore.listSessionNarrationOverrides(session.id).catch(() => []),
    ]).then(([pkg, sess]) => {
      if (active) {
        setPackageConfigs(pkg);
        setSessionOverrides(sess);
        setNarrationLoaded(true);
      }
      return { pkg, sess };
    });

    narrationLoadPromiseRef.current = loader;

    return () => {
      active = false;
    };
  }, [moduleKey, session.id, session.packageId, session.setId]);

  // Abort active playback when muted
  useEffect(() => {
    if (audioMuted) {
      abortActiveAudio();
      setIntroStepLabel(null);
      if (
        audioStatus === 'session-intro' ||
        audioStatus === 'prefix' ||
        audioStatus === 'item'
      ) {
        setAudioStatus('idle');
      }
    }
  }, [abortActiveAudio, audioMuted, audioStatus]);

  const isMissingAudioUrl = Boolean(currentItem && !currentItem.audioUrl?.trim());

  // Manual narration cue trigger from Left Rail / Drawer (Test Intro, Session Intro, Endtro)
  useEffect(() => {
    if (!manualCueTrigger || manualCueTrigger.seq <= 0) return;
    if (manualCueTrigger.seq === lastManualCueSeqRef.current) return;
    lastManualCueSeqRef.current = manualCueTrigger.seq;

    const runManualCue = async () => {
      stopDimensionIntroMockup();
      await unlockBrowserAudio();
      const signal = createAbortSignal();

      let pkg = packageConfigs;
      let sess = sessionOverrides;
      if (!narrationLoaded && narrationLoadPromiseRef.current) {
        const loaded = await narrationLoadPromiseRef.current;
        if (signal.aborted || !isMountedRef.current) return;
        pkg = loaded.pkg;
        sess = loaded.sess;
      }

      const cue = resolveNarrationCue({
        targetType: manualCueTrigger.targetType,
        mode: levelSpec.mode,
        level,
        packageConfigs: pkg,
        sessionOverrides: sess,
      });

      const cueLabel = cue.shouldPlay
        ? cue.text || `${manualCueTrigger.targetType} cue`
        : `${manualCueTrigger.targetType.replace('_', ' ')} is disabled`;

      onManualCueStatusChange?.({
        playing: cue.shouldPlay ? manualCueTrigger.targetType : null,
        text: cueLabel,
      });

      if (cue.shouldPlay && cue.audioUrl) {
        await playAudioUrl(cue.audioUrl, {
          playbackRate: 1.0,
          audioMuted,
          signal,
          channel: 'manual_cue',
        });
      }

      if (!isMountedRef.current || signal.aborted) return;
      onManualCueStatusChange?.({
        playing: null,
        text: cueLabel,
      });
    };

    void runManualCue();
  }, [
    audioMuted,
    createAbortSignal,
    level,
    levelSpec.mode,
    manualCueTrigger,
    narrationLoaded,
    onManualCueStatusChange,
    packageConfigs,
    sessionOverrides,
  ]);

  const playItemByIndex = useCallback(
    async (item: TestItem, itemOrder: number) => {
      stopDimensionIntroMockup();
      const signal = createAbortSignal();
      if (moduleKey === 'red_test' && redRevealModeRef.current === 'after_audio') {
        setRedRevealedCount(0);
      }
      if (!item.audioUrl?.trim()) {
        setAudioStatus('manual-read-direct');
        return;
      }

      const result = await playTestItemSequence({
        item,
        itemOrder,
        options: runnerOptions,
        audioMuted,
        onPhase: (audioPhase) => {
          if (!isMountedRef.current || signal.aborted) return;
          setAudioStatus(audioPhase);
        },
        signal,
      });

      if (!isMountedRef.current || signal.aborted) return;
      if (result.mode === 'manual-read-direct') {
        setAudioStatus('manual-read-direct');
      } else if (result.mode === 'audio') {
        setAudioStatus('idle');
        if (
          moduleKey === 'red_test' &&
          redRevealModeRef.current === 'after_audio'
        ) {
          const maxHints = Math.max(
            1,
            Math.min(4, item.hintCount ?? item.hints?.length ?? 1)
          );
          setRedRevealedCount(maxHints);
        }
      }
    },
    [audioMuted, createAbortSignal, moduleKey, runnerOptions]
  );

  const handleStartTest = useCallback(async () => {
    if (phase !== 'ready') return;
    await unlockBrowserAudio();

    const signal = createAbortSignal();
    hasStartedRef.current = true;
    prevQuestionRef.current = currentQuestion;
    prevLevelRef.current = level;

    let pkg = packageConfigs;
    let sess = sessionOverrides;
    if (!narrationLoaded && narrationLoadPromiseRef.current) {
      const loaded = await narrationLoadPromiseRef.current;
      if (signal.aborted || !isMountedRef.current) return;
      pkg = loaded.pkg;
      sess = loaded.sess;
    }

    const introEnabled = !audioMuted && dimensionIntroMode !== 'off';

    if (introEnabled && !introPlayedRef.current) {
      introPlayedRef.current = true;
      setPhase('intro');

      // Step 1: Test Intro
      const testIntroCue = resolveNarrationCue({
        targetType: 'test_intro',
        mode: levelSpec.mode,
        level,
        packageConfigs: pkg,
        sessionOverrides: sess,
      });

      if (testIntroCue.shouldPlay && testIntroCue.audioUrl) {
        setIntroStepLabel('Test Intro');
        setIntroCueLabel(testIntroCue.text);
        const res = await playAudioUrl(testIntroCue.audioUrl, {
          playbackRate: 1.0,
          audioMuted,
          signal,
          channel: 'test_intro',
        });
        if (res === 'aborted' || signal.aborted || !isMountedRef.current) return;
      }

      // Step 2: Part I (levels 1–12) or Part II (levels 13–24)
      const partKey = getPartIntroForLevel(level);
      if (dimensionIntroMode === 'auto' && !playedPartsRef.current.has(partKey)) {
        playedPartsRef.current.add(partKey);
        const partSpec = getPartIntroSpec(partKey);
        setIntroStepLabel(partKey === 'part_1' ? 'Part I (EN)' : 'Part II (VI)');
        setIntroCueLabel(partSpec.script);
        if (onPlayPartIntro) {
          await onPlayPartIntro(partKey, signal);
        } else {
          await playPartIntroAudio(partKey, {
            audioMuted,
            signal,
            allowBrowserSpeechFallback: false,
          });
        }
        if (signal.aborted || !isMountedRef.current) return;
      }

      // Step 3: Session Intro (or Dimension Intro mockup only if no generated session TTS exists)
      const sessionIntroCue = resolveNarrationCue({
        targetType: 'session_intro',
        mode: levelSpec.mode,
        level,
        packageConfigs: pkg,
        sessionOverrides: sess,
      });

      if (sessionIntroCue.shouldPlay && sessionIntroCue.audioUrl) {
        setIntroStepLabel(`Session ${level}`);
        setIntroCueLabel(sessionIntroCue.text);
        const res = await playAudioUrl(sessionIntroCue.audioUrl, {
          playbackRate: 1.0,
          audioMuted,
          signal,
          channel: 'session_intro',
        });
        if (res === 'aborted' || signal.aborted || !isMountedRef.current) return;
      } else if (dimensionIntroMode === 'auto' && onPlayDimensionIntro) {
        setIntroStepLabel(`${levelSpec.dimension} Intro`);
        setIntroCueLabel(getDimensionIntroSpec(levelSpec.dimension).script);
        await onPlayDimensionIntro(levelSpec.dimension, signal);
        if (signal.aborted || !isMountedRef.current) return;
      }
    } else {
      introPlayedRef.current = true;
    }

    // Step 4: ONLY AFTER all intro/part/session audio finishes, proceed to the question item audio
    if (signal.aborted || !isMountedRef.current) return;
    setIntroStepLabel(null);
    setIntroCueLabel(null);
    setPhase('active');

    const activeIdx = Math.max(1, Math.min(totalItems, currentQuestion));
    const firstItem = items[activeIdx - 1];
    if (firstItem) {
      const spokenOrder = totalInLevel <= 1 ? activeIdx : itemOrderInLevel;
      await playItemByIndex(firstItem, spokenOrder);
    }
  }, [
    audioMuted,
    createAbortSignal,
    currentQuestion,
    dimensionIntroMode,
    itemOrderInLevel,
    items,
    level,
    levelSpec.dimension,
    levelSpec.mode,
    narrationLoaded,
    onPlayDimensionIntro,
    onPlayPartIntro,
    packageConfigs,
    phase,
    playItemByIndex,
    sessionOverrides,
    totalInLevel,
    totalItems,
  ]);

  const handleSkipIntroToQuestion = useCallback(() => {
    abortActiveAudio();
    setIntroStepLabel(null);
    setIntroCueLabel(null);
    setAudioStatus('idle');
    setPhase('active');
    if (currentItem && !audioMuted && runnerOptions.autoAdvance) {
      const spokenOrder = totalInLevel <= 1 ? currentQuestion : itemOrderInLevel;
      void playItemByIndex(currentItem, spokenOrder);
    }
  }, [
    abortActiveAudio,
    audioMuted,
    currentItem,
    currentQuestion,
    itemOrderInLevel,
    playItemByIndex,
    runnerOptions.autoAdvance,
    totalInLevel,
  ]);

  // Handle transitions between active items, seamless level transitions, & endtro (never replays test_intro on back-nav or level jump)
  useEffect(() => {
    const prevQ = prevQuestionRef.current;
    const prevLvl = prevLevelRef.current;
    prevQuestionRef.current = currentQuestion;
    prevLevelRef.current = level;

    if (totalItems === 0) return;

    // Entering endtro only when all items across all 24 levels have been scored
    if (currentQuestion > totalItems) {
      hasStartedRef.current = true;
      setPhase('endtro');
      setAudioStatus('idle');

      if (!endtroPlayedRef.current) {
        endtroPlayedRef.current = true;
        const signal = createAbortSignal();
        const runEndtro = async () => {
          let pkg = packageConfigs;
          let sess = sessionOverrides;
          if (!narrationLoaded && narrationLoadPromiseRef.current) {
            const loaded = await narrationLoadPromiseRef.current;
            if (signal.aborted || !isMountedRef.current) return;
            pkg = loaded.pkg;
            sess = loaded.sess;
          }
          const endtroCue = resolveNarrationCue({
            targetType: 'test_endtro',
            mode: levelSpec.mode,
            level,
            packageConfigs: pkg,
            sessionOverrides: sess,
          });
          if (endtroCue.shouldPlay) {
            setIntroCueLabel(endtroCue.text);
            if (endtroCue.audioUrl) {
              await playAudioUrl(endtroCue.audioUrl, {
                playbackRate: 1.0,
                audioMuted,
                signal,
                channel: 'test_endtro',
              });
            }
          }
        };
        void runEndtro();
      }
      return;
    }

    // Returning from endtro, jumping to any level L1..L24, or advancing seamlessly -> stay 'active', NEVER reset to 'ready' or replay test_intro
    if (hasStartedRef.current) {
      const wasIntro = phase === 'intro';
      if (wasIntro && currentQuestion === prevQ) {
        return;
      }

      if (phase !== 'active') {
        endtroPlayedRef.current = false;
        setIntroCueLabel(null);
        setPhase('active');
      }

      if (currentQuestion !== prevQ) {
        abortActiveAudio();
        setIntroStepLabel(null);
        setIntroCueLabel(null);
        const nextItem = items[currentQuestion - 1];
        if (!nextItem) return;

        if (!nextItem.audioUrl?.trim()) {
          setAudioStatus('manual-read-direct');
        } else {
          setAudioStatus('idle');
        }

        const crossedIntoNewLevel = nextItem.level !== prevLvl;
        const prevDim = getTestLevelSpec(prevLvl).dimension;
        const prevPart = getPartIntroForLevel(prevLvl);

        // Auto-play on Next when moving forward (or seamlessly crossing Q_k -> Q_{k+1}) and autoAdvance === true
        if (currentQuestion > prevQ && runnerOptions.autoAdvance) {
          const nextLevelSpec = getTestLevelSpec(nextItem.level);
          const crossedIntoNewDimension = nextLevelSpec.dimension !== prevDim;
          const nextPart = getPartIntroForLevel(nextItem.level);
          const crossedIntoNewPart = nextPart !== prevPart;
          const nextLevelItems = items.filter((it) => it.level === nextItem.level);
          const nextOrderInLevel =
            nextLevelItems.length <= 1
              ? currentQuestion
              : Math.max(
                  1,
                  nextLevelItems.findIndex((it) => it.id === nextItem.id) + 1
                );
          const timer = window.setTimeout(() => {
            if (!isMountedRef.current) return;
            const runNext = async () => {
              if (
                crossedIntoNewLevel &&
                !audioMuted &&
                dimensionIntroMode !== 'off'
              ) {
                const signal = createAbortSignal();

                // Step A: Play Part II (or Part I) when crossing into a new Part (e.g. Level 12 -> 13)
                if (
                  crossedIntoNewPart &&
                  dimensionIntroMode === 'auto' &&
                  !playedPartsRef.current.has(nextPart)
                ) {
                  playedPartsRef.current.add(nextPart);
                  const partSpec = getPartIntroSpec(nextPart);
                  setAudioStatus('session-intro');
                  setIntroStepLabel(
                    nextPart === 'part_1' ? 'Part I (EN)' : 'Part II (VI)'
                  );
                  setIntroCueLabel(partSpec.script);
                  if (onPlayPartIntro) {
                    await onPlayPartIntro(nextPart, signal);
                  } else {
                    await playPartIntroAudio(nextPart, {
                      audioMuted,
                      signal,
                      allowBrowserSpeechFallback: false,
                    });
                  }
                  if (signal.aborted || !isMountedRef.current) {
                    return;
                  }
                }

                // Step B: Play Session Intro (or Dimension Intro mockup only if no generated session TTS exists)
                const sessionIntroCue = resolveNarrationCue({
                  targetType: 'session_intro',
                  mode: nextLevelSpec.mode,
                  level: nextItem.level,
                  packageConfigs,
                  sessionOverrides,
                });
                if (sessionIntroCue.shouldPlay && sessionIntroCue.audioUrl) {
                  setAudioStatus('session-intro');
                  setIntroStepLabel(`Session ${nextItem.level}`);
                  setIntroCueLabel(sessionIntroCue.text);
                  const res = await playAudioUrl(sessionIntroCue.audioUrl, {
                    playbackRate: 1.0,
                    audioMuted,
                    signal,
                    channel: 'session_intro',
                  });
                  if (res === 'aborted' || signal.aborted || !isMountedRef.current) {
                    return;
                  }
                } else if (
                  crossedIntoNewDimension &&
                  dimensionIntroMode === 'auto' &&
                  onPlayDimensionIntro
                ) {
                  setAudioStatus('session-intro');
                  setIntroStepLabel(`${nextLevelSpec.dimension} Intro`);
                  setIntroCueLabel(
                    getDimensionIntroSpec(nextLevelSpec.dimension).script
                  );
                  await onPlayDimensionIntro(nextLevelSpec.dimension, signal);
                  if (signal.aborted || !isMountedRef.current) {
                    return;
                  }
                }

                setIntroStepLabel(null);
                setIntroCueLabel(null);
              }
              await playItemByIndex(nextItem, nextOrderInLevel);
            };
            void runNext();
          }, 180);
          return () => window.clearTimeout(timer);
        }
      }
    }
  }, [
    abortActiveAudio,
    audioMuted,
    createAbortSignal,
    currentQuestion,
    dimensionIntroMode,
    items,
    level,
    levelSpec.mode,
    narrationLoaded,
    onPlayDimensionIntro,
    onPlayPartIntro,
    packageConfigs,
    phase,
    playItemByIndex,
    runnerOptions.autoAdvance,
    sessionOverrides,
    totalItems,
  ]);

  // Reset Red sequential reveal count when switching question or session
  useEffect(() => {
    if (moduleKey !== 'red_test') return;
    const item = items[currentQuestion - 1];
    const maxHints = Math.max(
      1,
      Math.min(4, item?.hintCount ?? item?.hints?.length ?? 1)
    );
    setRedRevealedCount(
      redRevealMode === 'after_audio'
        ? 0
        : redRevealMode === 'step'
          ? 1
          : maxHints
    );
  }, [currentQuestion, items, moduleKey, redRevealMode, session.id]);

  // Red Secondary Screen sync: publish on start, item change, reveal step change, and completion
  useEffect(() => {
    if (moduleKey !== 'red_test' || !session.shareToken || totalItems === 0) {
      return;
    }

    if (phase === 'ready') return;

    if (currentQuestion > totalItems || phase === 'endtro') {
      const lastItem = items[totalItems - 1];
      if (!lastItem) return;
      const payload = buildRedSecondaryPayload({
        runId: session.id,
        studentName,
        item: lastItem,
        currentItemIndex: totalItems - 1,
        status: 'completed',
        hintRevealMode: 'all',
      });
      void redScreenSyncBridge.publishState(payload, session.shareToken);
      return;
    }

    const activeItem = items[currentQuestion - 1];
    if (!activeItem) return;
    const payload = buildRedSecondaryPayload({
      runId: session.id,
      studentName,
      item: activeItem,
      currentItemIndex: currentQuestion - 1,
      status: 'active',
      revealedHintCount: redRevealedCount,
      hintRevealMode: redRevealMode,
    });
    void redScreenSyncBridge.publishState(payload, session.shareToken);
  }, [
    currentQuestion,
    items,
    moduleKey,
    phase,
    redRevealMode,
    redRevealedCount,
    session.id,
    session.shareToken,
    studentName,
    totalItems,
  ]);

  const finalizedCount = session.attempts.filter(
    (a) => a.status === 'finalized'
  ).length;
  const visibleHints = useMemo(() => {
    if (!currentItem || moduleKey !== 'red_test') return [];
    const maxHints = Math.max(
      1,
      Math.min(4, currentItem.hintCount ?? currentItem.hints?.length ?? 1)
    );
    return (currentItem.hints ?? []).slice(0, maxHints);
  }, [currentItem, moduleKey]);

  const showManualReadDirect =
    phase === 'active' &&
    (isMissingAudioUrl || audioStatus === 'manual-read-direct');

  const redShareUrl = useMemo(() => {
    if (moduleKey !== 'red_test' || !session.shareToken) return null;
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://app.local';
    return createRedScreenShareUrl(origin, session.id, session.shareToken);
  }, [moduleKey, session.id, session.shareToken]);

  const handleCopyRedShare = async () => {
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
  };

  const isViFirst = currentItem?.promptLanguage === 'vi';
  const primaryLang = isViFirst ? 'VI' : 'EN';
  const secondaryLang = isViFirst ? 'EN' : 'VI';
  const primaryText = isViFirst
    ? currentItem?.sentenceVi
    : currentItem?.sentenceEn;
  const secondaryText = isViFirst
    ? currentItem?.sentenceEn
    : currentItem?.sentenceVi;

  return (
    <div
      data-testid="test-runner-panel"
      data-test-phase={phase}
      data-module-key={moduleKey}
      data-font-scale={fontSizeScale}
      data-layout-mode={layoutMode}
      onClick={(e) => e.stopPropagation()}
      className={
        isSplitLayout
          ? 'relative z-10 w-full h-full max-h-full rounded-2xl border border-white/10 bg-slate-900/80 px-2.5 py-2 sm:px-3.5 sm:py-3 md:px-4 md:py-3.5 flex flex-col justify-between gap-2 min-h-0 overflow-hidden'
          : 'relative z-10 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-2.5 py-2 sm:px-3.5 sm:py-2.5 flex flex-col justify-between gap-1.5 min-h-0 max-h-[34dvh] md:max-h-[32dvh] overflow-y-auto shrink-0 rail-scrollbar'
      }
    >
      {/* Main Centered Prompt Body (no cluttered top header badges) */}
      <div
        className={
          isSplitLayout
            ? 'flex-1 min-h-0 flex flex-col justify-center overflow-y-auto rail-scrollbar pr-0.5'
            : 'flex-1 min-h-0 flex flex-col justify-center'
        }
      >
        {/* Phase: READY */}
        {phase === 'ready' && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="font-display text-sm sm:text-base font-semibold text-white">
                {totalInLevel <= 1
                  ? `Ready · Q${currentQuestion}/${totalItems}`
                  : `Ready · Level ${level} (${totalInLevel} Items)`}
              </div>
              <p className="text-xs text-slate-400">
                {levelSpec.handFlowName} ({levelSpec.flowType}) · Press Start Test once to run all {totalItems} questions continuously.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleStartTest()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 px-4 py-2 text-xs font-semibold text-white transition-all whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Start Test</span>
            </button>
          </div>
        )}

        {/* Phase: INTRO */}
        {phase === 'intro' && (
          <div
            data-testid="test-intro-banner"
            className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-indigo-100">
                  {introStepLabel
                    ? `Playing ${introStepLabel}...`
                    : 'Playing Intro Narration...'}
                </div>
                {introCueLabel && (
                  <p className="text-[11px] text-slate-300 truncate">{introCueLabel}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="skip-intro-btn"
                onClick={handleSkipIntroToQuestion}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/15 whitespace-nowrap shrink-0"
              >
                <SkipForward className="w-3 h-3 shrink-0" />
                <span>Skip Intro</span>
              </button>
            </div>
          </div>
        )}

        {/* Phase: ACTIVE */}
        {phase === 'active' && currentItem && (
          <div className="space-y-1.5">
            {/* Green / Blue EN-VI Sentence Card (promptLanguage-first ordering) */}
            {(moduleKey === 'green_test' || moduleKey === 'blue_test') && (
              <div
                data-testid="prompt-sentence-card"
                data-prompt-order={isViFirst ? 'vi-first' : 'en-first'}
                className="rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 sm:px-4 sm:py-2.5 space-y-1.5"
              >
                {primaryText && (
                  <div
                    data-testid="prompt-primary-line"
                    className="flex items-baseline gap-2"
                  >
                    <span className="rounded bg-indigo-500/25 border border-indigo-400/30 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-200 shrink-0">
                      {primaryLang}
                    </span>
                    <p
                      className={`${PRIMARY_PROMPT_SIZE_CLASS[fontSizeScale]} font-semibold leading-snug text-white`}
                    >
                      {primaryText}
                    </p>
                  </div>
                )}
                {secondaryText && (
                  <div
                    data-testid="prompt-secondary-line"
                    className="flex items-baseline gap-2"
                  >
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 shrink-0">
                      {secondaryLang}
                    </span>
                    <p
                      className={`${SECONDARY_PROMPT_SIZE_CLASS[fontSizeScale]} leading-snug text-slate-400`}
                    >
                      {secondaryText}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Red Test 1..4 Hints Display (synchronized Keyword Timeline Journey) */}
            {moduleKey === 'red_test' && (() => {
              const totalVisibleHints = Math.max(1, visibleHints.length);
              const effectiveRevealed =
                redRevealMode === 'all'
                  ? totalVisibleHints
                  : redRevealMode === 'after_audio'
                    ? Math.max(0, Math.min(totalVisibleHints, redRevealedCount))
                    : Math.max(1, Math.min(totalVisibleHints, redRevealedCount));

              return (
                <RedSentenceLine
                  variant="teacher"
                  hints={visibleHints}
                  level={currentItem.level}
                  setId={currentItem.setId}
                  lang={currentItem.promptLanguage}
                  hintCount={currentItem.hintCount}
                  fontSizeScale={fontSizeScale}
                  splitLayout={isSplitLayout}
                  revealedCount={effectiveRevealed}
                  revealMode={redRevealMode}
                  onSelectStep={(stepNumber) => {
                    setRedRevealMode('step');
                    setRedRevealedCount(
                      Math.max(1, Math.min(totalVisibleHints, stepNumber))
                    );
                  }}
                  headerSlot={
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono text-slate-400">
                      <span className="truncate">
                        Active Hints ({effectiveRevealed}/
                        {currentItem.hintCount ?? visibleHints.length})
                      </span>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <div
                          role="group"
                          aria-label="Hint reveal mode"
                          className="inline-flex items-center rounded-lg border border-white/15 bg-slate-900/90 p-0.5"
                        >
                          {visibleHints.length >= 2 && (
                            <button
                              type="button"
                              data-testid="red-reveal-mode-step"
                              aria-pressed={redRevealMode === 'step'}
                              onClick={() => {
                                setRedRevealMode('step');
                                setRedRevealedCount(1);
                              }}
                              className={`rounded px-1.5 py-0.5 text-[9px] font-semibold transition-colors ${
                                redRevealMode === 'step'
                                  ? 'bg-rose-500/30 text-rose-100 border border-rose-400/50'
                                  : 'text-slate-400 hover:text-white'
                              }`}
                            >
                              Step
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid="red-reveal-mode-after-audio"
                            aria-pressed={redRevealMode === 'after_audio'}
                            title="Hide all hints until item audio finishes, then auto-reveal"
                            onClick={() => {
                              setRedRevealMode('after_audio');
                              setRedRevealedCount(0);
                            }}
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold transition-colors whitespace-nowrap ${
                              redRevealMode === 'after_audio'
                                ? 'bg-indigo-500/30 text-indigo-100 border border-indigo-400/50'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            After Audio
                          </button>
                          <button
                            type="button"
                            data-testid="red-reveal-mode-all"
                            aria-pressed={redRevealMode === 'all'}
                            onClick={() => {
                              setRedRevealMode('all');
                              setRedRevealedCount(totalVisibleHints);
                            }}
                            className={`rounded px-1.5 py-0.5 text-[9px] font-semibold transition-colors ${
                              redRevealMode === 'all'
                                ? 'bg-emerald-500/25 text-emerald-100 border border-emerald-400/40'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            All
                          </button>
                        </div>

                        {visibleHints.length >= 2 &&
                          redRevealMode === 'step' &&
                          effectiveRevealed < totalVisibleHints && (
                            <button
                              type="button"
                              data-testid="red-next-hint-btn"
                              onClick={() =>
                                setRedRevealedCount((prev) =>
                                  Math.min(totalVisibleHints, prev + 1)
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/30 transition-colors whitespace-nowrap"
                            >
                              <SkipForward className="w-2.5 h-2.5 shrink-0" />
                              <span>Next Hint</span>
                            </button>
                          )}

                        {redRevealMode === 'after_audio' &&
                          effectiveRevealed < totalVisibleHints && (
                            <button
                              type="button"
                              data-testid="red-reveal-now-btn"
                              onClick={() =>
                                setRedRevealedCount(totalVisibleHints)
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/50 bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/30 transition-colors whitespace-nowrap"
                            >
                              <span>Reveal Now</span>
                            </button>
                          )}

                        {visibleHints.length >= 2 && (
                          <span
                            data-testid="red-pause-indicator"
                            className="rounded border border-rose-400/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-200 whitespace-nowrap shrink-0"
                          >
                            1.0s (1000ms) pause between hints
                          </span>
                        )}
                      </div>
                    </div>
                  }
                />
              );
            })()}
          </div>
        )}

        {/* Phase: ENDTRO */}
        {phase === 'endtro' && (
          <div
            data-testid="test-endtro-card"
            className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-start gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-display text-xs sm:text-sm font-bold text-white">
                  Test Complete ({finalizedCount}/{totalItems} scored)
                </div>
                <p className="text-[11px] text-emerald-100/80">
                  {introCueLabel ??
                    'All items in this level are completed. Save to view Analysis or go back to review.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onFinishAndSave}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 px-3.5 py-1.5 text-xs font-semibold text-white transition-all whitespace-nowrap shrink-0"
            >
              <span>Finish &amp; Save</span>
            </button>
          </div>
        )}
      </div>

      {/* Bottom Footer Bar: Level/Dimension pill + Item progress + Font Size + Audio Play/Stop + Red Share (Blue Speed lives in Left Rail slider) */}
      <div
        data-testid="test-runner-footer"
        className="border-t border-white/10 pt-1.5 flex flex-wrap items-center justify-between gap-1.5 shrink-0"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            data-testid="footer-level-pill"
            className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300 whitespace-nowrap"
          >
            {totalInLevel <= 1
              ? `M${levelSpec.mode} · ${levelSpec.dimension}`
              : `M${levelSpec.mode} L${level} · ${levelSpec.dimension}`}
          </span>
          {phase === 'active' && currentItem && (
            <span
              data-testid="footer-question-counter"
              className="font-mono text-[11px] font-semibold text-white whitespace-nowrap"
            >
              {totalInLevel <= 1
                ? `Q${currentQuestion}/${totalItems}`
                : `Item ${itemOrderInLevel}/${totalInLevel}`}
            </span>
          )}
          {audioStatus === 'session-intro' && (
            <span
              data-testid="session-intro-status"
              className="font-mono text-[10px] text-indigo-300 whitespace-nowrap"
            >
              Playing {introStepLabel ?? 'Session Intro'}...
            </span>
          )}
          {audioStatus === 'prefix' && (
            <span className="font-mono text-[10px] text-sky-300 whitespace-nowrap">
              Playing #{totalInLevel <= 1 ? currentQuestion : itemOrderInLevel}...
            </span>
          )}
          {audioStatus === 'item' && (
            <span className="font-mono text-[10px] text-emerald-300 whitespace-nowrap">
              Playing prompt...
            </span>
          )}
          {showManualReadDirect && (
            <span className="font-mono text-[10px] text-orange-300/90 whitespace-nowrap">
              Read aloud
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="prompt-font-size-toggle"
            aria-label="Adjust prompt font size"
            title={`Prompt font size: ${fontSizeScale.toUpperCase()}`}
            onClick={() =>
              setFontSizeScale((prev) =>
                prev === 'sm' ? 'md' : prev === 'md' ? 'lg' : 'sm'
              )
            }
            className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/5 p-1 text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0"
          >
            <ALargeSmall className="w-3.5 h-3.5" />
          </button>

          {(moduleKey === 'green_test' || moduleKey === 'red_test') && (
            <div className="inline-flex flex-wrap items-center gap-1">
              <button
                type="button"
                data-testid="test-speed-button"
                aria-label="Audio playback speed"
                aria-expanded={speedMenuOpen}
                onClick={() => setSpeedMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1 font-mono text-[10px] font-semibold text-slate-100 hover:bg-white/15 transition-colors whitespace-nowrap"
              >
                <Gauge className="w-3 h-3 text-emerald-300 shrink-0" />
                <span>{formatSpeedLabel(runnerOptions.playbackSpeed)}</span>
              </button>
              {speedMenuOpen && (
                <div
                  data-testid="test-speed-presets"
                  role="group"
                  aria-label="Select audio playback speed"
                  className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-white/15 bg-slate-950/90 p-0.5"
                >
                  {GREEN_RED_SPEED_PRESETS.map((rate) => {
                    const selected =
                      Math.abs(runnerOptions.playbackSpeed - rate) < 0.01;
                    return (
                      <button
                        key={rate}
                        type="button"
                        data-testid={`test-speed-preset-${rate}`}
                        aria-pressed={selected}
                        onClick={() => {
                          onPlaybackSpeedChange?.(rate);
                          setSpeedMenuOpen(false);
                        }}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                          selected
                            ? 'bg-emerald-500/30 text-emerald-100 border border-emerald-400/50'
                            : 'text-slate-300 hover:text-white hover:bg-white/10'
                        }`}
                      >
                        {formatSpeedLabel(rate)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {moduleKey === 'red_test' && redShareUrl && (
            <div data-testid="footer-red-share" className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyRedShare()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/25 transition-colors whitespace-nowrap"
              >
                {shareCopied ? (
                  <Check className="w-3 h-3 text-emerald-300" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{shareCopied ? 'Copied' : 'Share Hints'}</span>
              </button>
              <a
                href={redShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open Student Hint Screen"
                title="Open Student Hint Screen in new tab"
                className="inline-flex items-center justify-center rounded-lg border border-white/15 bg-white/5 p-1 text-slate-300 hover:text-white hover:bg-white/10"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}

          {onUpdateRunnerOptions && (
            <button
              type="button"
              role="switch"
              data-testid="auto-play-next-toggle"
              aria-checked={runnerOptions.autoAdvance}
              aria-label="Auto-play audio on Next"
              title={
                runnerOptions.autoAdvance
                  ? 'Auto-play audio on Next: ON (click to switch to manual)'
                  : 'Auto-play audio on Next: OFF (click to enable auto-play)'
              }
              onClick={() =>
                onUpdateRunnerOptions({
                  ...runnerOptions,
                  autoAdvance: !runnerOptions.autoAdvance,
                })
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                runnerOptions.autoAdvance
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100 hover:bg-emerald-500/30'
                  : 'border-white/15 bg-white/5 text-slate-400 hover:text-white hover:bg-white/10'
              }`}
            >
              <FastForward className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Auto-Play</span>
              <span className="font-mono text-[9px] uppercase opacity-80">
                {runnerOptions.autoAdvance ? 'ON' : 'OFF'}
              </span>
            </button>
          )}

          {onToggleAudioMuted && (
            <button
              type="button"
              data-testid="runner-audio-mute-toggle"
              aria-pressed={!audioMuted}
              aria-label={audioMuted ? 'Turn audio on' : 'Mute audio'}
              title={audioMuted ? 'Audio is Off — click to turn On' : 'Audio is On — click to Mute'}
              onClick={() => {
                if (!audioMuted) {
                  abortActiveAudio();
                  setAudioStatus('idle');
                  setIntroStepLabel(null);
                }
                onToggleAudioMuted();
              }}
              className={`inline-flex items-center justify-center rounded-lg border p-1 transition-colors shrink-0 ${
                audioMuted
                  ? 'border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                  : 'border-white/15 bg-white/5 text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              {audioMuted ? (
                <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}

          {phase === 'active' && currentItem && (
            audioStatus === 'session-intro' ? (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  data-testid="skip-session-audio-btn"
                  aria-label="Skip session intro to question"
                  title="Skip intro and play question now"
                  onClick={() => {
                    abortActiveAudio();
                    setIntroStepLabel(null);
                    setIntroCueLabel(null);
                    void playItemByIndex(
                      currentItem,
                      totalInLevel <= 1 ? currentQuestion : itemOrderInLevel
                    );
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-2 py-1 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/30 whitespace-nowrap"
                >
                  <SkipForward className="w-3 h-3 shrink-0" />
                  <span>Skip</span>
                </button>
                <button
                  type="button"
                  data-testid="stop-item-audio-btn"
                  onClick={() => {
                    abortActiveAudio();
                    setIntroStepLabel(null);
                    setIntroCueLabel(null);
                    setAudioStatus('idle');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[10px] font-semibold text-white hover:bg-white/15 whitespace-nowrap"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            ) : audioStatus === 'prefix' || audioStatus === 'item' ? (
              <button
                type="button"
                data-testid="stop-item-audio-btn"
                onClick={() => {
                  abortActiveAudio();
                  setAudioStatus('idle');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/15 whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="play-item-audio-btn"
                onClick={() =>
                  void playItemByIndex(
                    currentItem,
                    totalInLevel <= 1 ? currentQuestion : itemOrderInLevel
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-2.5 py-1 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/30 whitespace-nowrap"
              >
                {audioMuted ? (
                  <VolumeX className="w-3 h-3" />
                ) : (
                  <Volume2 className="w-3 h-3" />
                )}
                <span>Play Item</span>
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
};
