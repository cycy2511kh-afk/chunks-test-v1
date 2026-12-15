import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gauge,
  Loader2,
  Play,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  NarrationConfigRecord,
  NarrationTargetType,
  RedHintPlacement,
  TestItem,
  TestModuleKey,
  TestRunnerOptions,
} from '../types/scoring';
import { dataStore } from '../lib/data-store';
import {
  DimensionIntroPlaybackMode,
  stopDimensionIntroMockup,
} from '../lib/dimension-intro-audio';
import { resolveNarrationCue } from '../lib/narration-resolver';
import {
  formatPlacementLabel,
  getRedHintPlacements,
} from '../lib/red-placement-matrix';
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

export type TestRunnerPhase = 'ready' | 'intro' | 'active' | 'endtro';

export interface ManualNarrationTrigger {
  targetType: NarrationTargetType;
  seq: number;
}

export interface TestRunnerPanelProps {
  session: ActiveLiveSession;
  currentQuestion: number;
  audioMuted: boolean;
  onPlaybackSpeedChange?: (speed: number) => void;
  onFinishAndSave: () => void;
  onUpdateRunnerOptions?: (opts: TestRunnerOptions) => void;
  onPhaseChange?: (phase: TestRunnerPhase) => void;
  dimensionIntroMode?: DimensionIntroPlaybackMode;
  onPlayDimensionIntro?: (
    dimension: string,
    signal: AbortSignal
  ) => Promise<void>;
  externalAbortSeq?: number;
  manualCueTrigger?: ManualNarrationTrigger | null;
  onManualCueStatusChange?: (status: {
    playing: NarrationTargetType | null;
    text: string | null;
  }) => void;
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

export const TestRunnerPanel: React.FC<TestRunnerPanelProps> = ({
  session,
  currentQuestion,
  audioMuted,
  onPlaybackSpeedChange,
  onFinishAndSave,
  onPhaseChange,
  dimensionIntroMode = 'auto',
  onPlayDimensionIntro,
  externalAbortSeq = 0,
  manualCueTrigger = null,
  onManualCueStatusChange,
}) => {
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
  const [introCueLabel, setIntroCueLabel] = useState<string | null>(null);
  const [audioStatus, setAudioStatus] = useState<
    'idle' | 'prefix' | 'item' | 'manual-read-direct'
  >('idle');
  const [shareCopied, setShareCopied] = useState(false);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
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
    endtroPlayedRef.current = false;
    prevQuestionRef.current = currentQuestion;
    prevLevelRef.current = level;
    setPhase('ready');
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
    abortActiveAudio();
    setAudioStatus('idle');
    if (phase === 'intro') {
      setIntroCueLabel(null);
      setPhase('active');
    }
  }, [abortActiveAudio, externalAbortSeq, phase]);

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
      if (audioStatus === 'prefix' || audioStatus === 'item') {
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
      }
    },
    [audioMuted, createAbortSignal, runnerOptions]
  );

  const handleStartTest = useCallback(async () => {
    if (phase !== 'ready') return;
    await unlockBrowserAudio();

    const signal = createAbortSignal();
    hasStartedRef.current = true;
    prevQuestionRef.current = currentQuestion;
    setPhase('intro');

    let pkg = packageConfigs;
    let sess = sessionOverrides;
    if (!narrationLoaded && narrationLoadPromiseRef.current) {
      const loaded = await narrationLoadPromiseRef.current;
      if (signal.aborted || !isMountedRef.current) return;
      pkg = loaded.pkg;
      sess = loaded.sess;
    }

    if (!introPlayedRef.current) {
      introPlayedRef.current = true;

      const testIntroCue = resolveNarrationCue({
        targetType: 'test_intro',
        mode: levelSpec.mode,
        level,
        packageConfigs: pkg,
        sessionOverrides: sess,
      });

      if (testIntroCue.shouldPlay) {
        setIntroCueLabel(testIntroCue.text);
        if (testIntroCue.audioUrl) {
          const res = await playAudioUrl(testIntroCue.audioUrl, {
            playbackRate: 1.0,
            audioMuted,
            signal,
          });
          if (res === 'aborted' || signal.aborted || !isMountedRef.current) return;
        }
      }

      if (dimensionIntroMode === 'auto' && onPlayDimensionIntro) {
        await onPlayDimensionIntro(levelSpec.dimension, signal);
        if (signal.aborted || !isMountedRef.current) return;
      }

      const sessionIntroCue = resolveNarrationCue({
        targetType: 'session_intro',
        mode: levelSpec.mode,
        level,
        packageConfigs: pkg,
        sessionOverrides: sess,
      });

      if (sessionIntroCue.shouldPlay) {
        setIntroCueLabel(sessionIntroCue.text);
        if (sessionIntroCue.audioUrl) {
          const res = await playAudioUrl(sessionIntroCue.audioUrl, {
            playbackRate: 1.0,
            audioMuted,
            signal,
          });
          if (res === 'aborted' || signal.aborted || !isMountedRef.current) return;
        }
      }
    }

    if (signal.aborted || !isMountedRef.current) return;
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
    packageConfigs,
    phase,
    playItemByIndex,
    sessionOverrides,
    totalInLevel,
    totalItems,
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
        const nextItem = items[currentQuestion - 1];
        if (!nextItem) return;

        if (!nextItem.audioUrl?.trim()) {
          setAudioStatus('manual-read-direct');
        } else {
          setAudioStatus('idle');
        }

        const crossedIntoNewLevel = nextItem.level !== prevLvl;
        const prevDim = getTestLevelSpec(prevLvl).dimension;

        // Auto-advance when moving forward (or seamlessly crossing Q_k -> Q_{k+1}) and autoAdvance === true
        if (currentQuestion > prevQ && runnerOptions.autoAdvance) {
          const nextLevelSpec = getTestLevelSpec(nextItem.level);
          const crossedIntoNewDimension = nextLevelSpec.dimension !== prevDim;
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
              if (crossedIntoNewLevel) {
                const signal = createAbortSignal();
                if (
                  crossedIntoNewDimension &&
                  dimensionIntroMode === 'auto' &&
                  onPlayDimensionIntro
                ) {
                  await onPlayDimensionIntro(nextLevelSpec.dimension, signal);
                  if (signal.aborted || !isMountedRef.current) {
                    return;
                  }
                }
                const sessionIntroCue = resolveNarrationCue({
                  targetType: 'session_intro',
                  mode: nextLevelSpec.mode,
                  level: nextItem.level,
                  packageConfigs,
                  sessionOverrides,
                });
                if (sessionIntroCue.shouldPlay && sessionIntroCue.audioUrl) {
                  const res = await playAudioUrl(sessionIntroCue.audioUrl, {
                    playbackRate: 1.0,
                    audioMuted,
                    signal,
                  });
                  if (res === 'aborted' || signal.aborted || !isMountedRef.current) {
                    return;
                  }
                }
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
    packageConfigs,
    phase,
    playItemByIndex,
    runnerOptions.autoAdvance,
    sessionOverrides,
    totalItems,
  ]);

  // Red Secondary Screen sync: publish on start, item change, and completion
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
        item: lastItem,
        currentItemIndex: totalItems - 1,
        status: 'completed',
      });
      void redScreenSyncBridge.publishState(payload, session.shareToken);
      return;
    }

    const activeItem = items[currentQuestion - 1];
    if (!activeItem) return;
    const payload = buildRedSecondaryPayload({
      runId: session.id,
      item: activeItem,
      currentItemIndex: currentQuestion - 1,
      status: 'active',
    });
    void redScreenSyncBridge.publishState(payload, session.shareToken);
  }, [
    currentQuestion,
    items,
    moduleKey,
    phase,
    session.id,
    session.shareToken,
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
      onClick={(e) => e.stopPropagation()}
      className="relative z-10 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-3 py-2.5 sm:px-4 sm:py-3 flex flex-col justify-between gap-2 min-h-0 max-h-[34dvh] md:max-h-[32dvh] overflow-y-auto shrink-0"
    >
      {/* Main Centered Prompt Body (no cluttered top header badges) */}
      <div className="flex-1 min-h-0 flex flex-col justify-center">
        {/* Phase: READY */}
        {phase === 'ready' && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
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
          <div className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3.5 py-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-300 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-indigo-100">
                  Playing Intro Narration...
                </div>
                {introCueLabel && (
                  <p className="text-[11px] text-slate-300 truncate">{introCueLabel}</p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                abortActiveAudio();
                setIntroCueLabel(null);
                setPhase('active');
              }}
              className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/15 whitespace-nowrap shrink-0"
            >
              Skip Intro
            </button>
          </div>
        )}

        {/* Phase: ACTIVE */}
        {phase === 'active' && currentItem && (
          <div className="space-y-2">
            {/* Green / Blue EN-VI Sentence Card (promptLanguage-first ordering) */}
            {(moduleKey === 'green_test' || moduleKey === 'blue_test') && (
              <div
                data-testid="prompt-sentence-card"
                data-prompt-order={isViFirst ? 'vi-first' : 'en-first'}
                className="rounded-xl border border-white/10 bg-slate-950/75 px-3.5 py-3 sm:px-5 sm:py-4 space-y-2"
              >
                {primaryText && (
                  <div
                    data-testid="prompt-primary-line"
                    className="flex items-baseline gap-2.5"
                  >
                    <span className="rounded bg-indigo-500/25 border border-indigo-400/30 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-200 shrink-0">
                      {primaryLang}
                    </span>
                    <p className="text-sm sm:text-base md:text-lg font-semibold leading-snug text-white">
                      {primaryText}
                    </p>
                  </div>
                )}
                {secondaryText && (
                  <div
                    data-testid="prompt-secondary-line"
                    className="flex items-baseline gap-2.5"
                  >
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 shrink-0">
                      {secondaryLang}
                    </span>
                    <p className="text-xs sm:text-sm leading-snug text-slate-400">
                      {secondaryText}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Red Test 1..4 Hints Display */}
            {moduleKey === 'red_test' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>
                    Active Hints ({visibleHints.length}/{currentItem.hintCount ?? visibleHints.length})
                  </span>
                  {visibleHints.length >= 2 && (
                    <span
                      data-testid="red-pause-indicator"
                      className="rounded border border-rose-400/30 bg-rose-500/10 px-1.5 py-0.5 text-rose-200"
                    >
                      1.0s (1000ms) pause between hints
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {visibleHints.map((hint, idx) => {
                    const maxHints = Math.min(
                      4,
                      Math.max(
                        1,
                        currentItem.hintCount ?? visibleHints.length
                      )
                    ) as 1 | 2 | 3 | 4;
                    const fallbackPlacements = getRedHintPlacements(
                      currentItem.level,
                      maxHints,
                      currentItem.setId
                    );
                    const placement: RedHintPlacement =
                      hint.placement ?? fallbackPlacements[idx] ?? 'start';
                    const placementLabel = formatPlacementLabel(
                      placement,
                      currentItem.promptLanguage
                    );

                    return (
                      <div
                        key={hint.slot}
                        data-testid={`red-hint-${hint.slot}`}
                        data-placement={placement}
                        className="rounded-xl border border-white/10 bg-slate-950/75 px-2.5 py-1.5 space-y-0.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-mono text-[10px] font-semibold text-rose-300">
                            Hint {hint.slot} · {hint.category}
                          </span>
                          <div className="flex items-center gap-1 flex-wrap">
                            {hint.detail && (
                              <span
                                data-testid={`red-hint-detail-${hint.slot}`}
                                className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-[1px] font-mono text-[9px] font-semibold text-indigo-200"
                              >
                                {hint.detail}
                              </span>
                            )}
                            <span
                              data-testid={`red-hint-placement-${hint.slot}`}
                              data-placement={placement}
                              className="rounded-full border border-amber-400/40 bg-amber-500/15 px-1.5 py-[1px] font-mono text-[9px] font-semibold text-amber-200"
                            >
                              {placementLabel}
                            </span>
                          </div>
                        </div>
                        <div className="text-xs sm:text-sm font-semibold text-white">
                          {hint.text}
                        </div>
                        {hint.translation && (
                          <div className="text-[10px] text-slate-400">
                            {hint.translation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Phase: ENDTRO */}
        {phase === 'endtro' && (
          <div
            data-testid="test-endtro-card"
            className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2"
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

      {/* Bottom Footer Bar: Level/Dimension pill + Item progress + Audio Play/Stop + Red Share (Blue Speed lives in Left Rail slider) */}
      <div
        data-testid="test-runner-footer"
        className="border-t border-white/10 pt-2 flex flex-wrap items-center justify-between gap-1.5 shrink-0"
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

          {phase === 'active' && currentItem && (
            audioStatus === 'prefix' || audioStatus === 'item' ? (
              <button
                type="button"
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
