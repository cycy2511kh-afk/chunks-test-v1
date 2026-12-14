import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gauge,
  Loader2,
  Play,
  Share2,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  NarrationConfigRecord,
  TestItem,
  TestModuleKey,
  TestRunnerOptions,
} from '../types/scoring';
import { dataStore } from '../lib/data-store';
import { resolveNarrationCue } from '../lib/narration-resolver';
import {
  BLUE_SPEED_DEFAULT,
  BLUE_SPEED_PRESETS,
  buildPreviewPackageId,
  clampAudioRate,
  getTestLevelSpec,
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

export interface TestRunnerPanelProps {
  session: ActiveLiveSession;
  currentQuestion: number;
  audioMuted: boolean;
  onPlaybackSpeedChange: (speed: number) => void;
  onFinishAndSave: () => void;
  onUpdateRunnerOptions?: (opts: TestRunnerOptions) => void;
  onPhaseChange?: (phase: TestRunnerPhase) => void;
}

const MODULE_BADGES: Record<
  TestModuleKey,
  { title: string; pillClass: string; accentClass: string }
> = {
  green_test: {
    title: 'Green Test · Focus',
    pillClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200',
    accentClass: 'text-emerald-300',
  },
  red_test: {
    title: 'Red Test · Improv',
    pillClass: 'border-rose-400/40 bg-rose-500/15 text-rose-200',
    accentClass: 'text-rose-300',
  },
  blue_test: {
    title: 'Blue Test · Observe',
    pillClass: 'border-sky-400/40 bg-sky-500/15 text-sky-200',
    accentClass: 'text-sky-300',
  },
};

const DEFAULT_RUNNER_OPTIONS: TestRunnerOptions = {
  includeNumberPrefix: true,
  playColorFeedback: true,
  autoAdvance: true,
  playbackSpeed: BLUE_SPEED_DEFAULT,
};

export const TestRunnerPanel: React.FC<TestRunnerPanelProps> = ({
  session,
  currentQuestion,
  audioMuted,
  onPlaybackSpeedChange,
  onFinishAndSave,
  onUpdateRunnerOptions,
  onPhaseChange,
}) => {
  const moduleKey: TestModuleKey = session.moduleKey ?? 'green_test';
  const items: TestItem[] = session.testItems ?? [];
  const totalItems = items.length;
  const level = session.testLevel ?? items[0]?.level ?? 1;
  const levelSpec = useMemo(() => getTestLevelSpec(level), [level]);
  const runnerOptions: TestRunnerOptions = useMemo(
    () => ({
      ...DEFAULT_RUNNER_OPTIONS,
      ...(session.runnerOptions ?? {}),
      playbackSpeed: clampAudioRate(
        session.playbackSpeed ??
          session.runnerOptions?.playbackSpeed ??
          BLUE_SPEED_DEFAULT
      ),
    }),
    [session.playbackSpeed, session.runnerOptions]
  );

  const [phase, setPhase] = useState<TestRunnerPhase>('ready');
  const [introCueLabel, setIntroCueLabel] = useState<string | null>(null);
  const [audioStatus, setAudioStatus] = useState<
    'idle' | 'prefix' | 'item' | 'manual-read-direct'
  >('idle');
  const [speedPopoverOpen, setSpeedPopoverOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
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

  // Reset state on session change + cleanup on unmount
  useEffect(() => {
    isMountedRef.current = true;
    hasStartedRef.current = false;
    introPlayedRef.current = false;
    endtroPlayedRef.current = false;
    prevQuestionRef.current = currentQuestion;
    setPhase('ready');
    setIntroCueLabel(null);
    setAudioStatus('idle');
    setSpeedPopoverOpen(false);
    setShareCopied(false);

    return () => {
      isMountedRef.current = false;
      abortActiveAudio();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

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

  const currentItem: TestItem | undefined =
    currentQuestion >= 1 && currentQuestion <= totalItems
      ? items[currentQuestion - 1]
      : undefined;

  const isMissingAudioUrl = Boolean(currentItem && !currentItem.audioUrl?.trim());

  const shareUrl = useMemo(() => {
    if (moduleKey !== 'red_test' || !session.shareToken) return null;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://app.local';
    return createRedScreenShareUrl(origin, session.id, session.shareToken);
  }, [moduleKey, session.id, session.shareToken]);

  const playItemByIndex = useCallback(
    async (item: TestItem, itemOrder: number) => {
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
      await playItemByIndex(firstItem, activeIdx);
    }
  }, [
    audioMuted,
    createAbortSignal,
    currentQuestion,
    items,
    level,
    levelSpec.mode,
    narrationLoaded,
    packageConfigs,
    phase,
    playItemByIndex,
    sessionOverrides,
    totalItems,
  ]);

  // Handle transitions between active items & endtro (never replays test_intro on back-nav)
  useEffect(() => {
    const prevQ = prevQuestionRef.current;
    prevQuestionRef.current = currentQuestion;

    if (totalItems === 0) return;

    // Entering endtro when all fixed items have been scored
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

    // Returning from endtro, early score during intro, or navigating while started -> stay 'active', NEVER replay test_intro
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

        // Auto-advance only when moving forward to Q_{k+1} <= n and autoAdvance === true
        if (currentQuestion > prevQ && runnerOptions.autoAdvance) {
          const timer = window.setTimeout(() => {
            if (!isMountedRef.current) return;
            void playItemByIndex(nextItem, currentQuestion);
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
    items,
    level,
    levelSpec.mode,
    narrationLoaded,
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

  const handleToggleOption = (key: keyof Omit<TestRunnerOptions, 'playbackSpeed'>) => {
    onUpdateRunnerOptions?.({
      ...runnerOptions,
      [key]: !runnerOptions[key],
    });
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
      setShareCopied(true);
      window.setTimeout(() => {
        if (isMountedRef.current) setShareCopied(false);
      }, 2000);
    } catch {
      setShareCopied(true);
    }
  };

  const moduleMeta = MODULE_BADGES[moduleKey];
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

  const activeSpeed = clampAudioRate(runnerOptions.playbackSpeed);
  const showManualReadDirect =
    phase === 'active' &&
    (isMissingAudioUrl || audioStatus === 'manual-read-direct');

  return (
    <div
      data-testid="test-runner-panel"
      data-test-phase={phase}
      data-module-key={moduleKey}
      onClick={(e) => e.stopPropagation()}
      className="relative z-10 w-full rounded-2xl border border-white/10 bg-slate-900/80 px-3 py-2 sm:px-4 sm:py-2.5 flex flex-col gap-1.5 sm:gap-2 min-h-0 max-h-[34dvh] sm:max-h-[42dvh] overflow-y-auto shrink-0"
    >
      {/* Top Meta & Runner Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${moduleMeta.pillClass}`}
          >
            {moduleMeta.title}
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-slate-300 whitespace-nowrap">
            {session.setId ?? 'Set 1'} · M{levelSpec.mode} L{level} ·{' '}
            {levelSpec.language.toUpperCase()} · CVR {levelSpec.cvrOhm}
          </span>
          {session.isPreviewFallback && (
            <span
              data-testid="preview-catalog-badge"
              className="rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200 whitespace-nowrap"
            >
              Preview Catalog
            </span>
          )}
          {showManualReadDirect && (
            <span
              data-testid="manual-read-direct-badge"
              className="rounded-full border border-orange-400/40 bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold text-orange-200 whitespace-nowrap"
            >
              manual-read-direct
            </span>
          )}
        </div>

        {/* Blue Speed Control + Runner Option Toggles */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          {moduleKey === 'blue_test' && (
            <div className="relative">
              <button
                type="button"
                data-testid="blue-speed-button"
                aria-haspopup="menu"
                aria-expanded={speedPopoverOpen}
                onClick={() => setSpeedPopoverOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/40 bg-sky-500/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-100 hover:bg-sky-500/30 transition-colors whitespace-nowrap"
              >
                <Gauge className="w-3 h-3" />
                <span>Playback Speed {activeSpeed.toFixed(activeSpeed % 1 === 0 ? 1 : 2).replace(/\.00$/, '.0')}x</span>
              </button>
              {speedPopoverOpen && (
                <div
                  role="menu"
                  aria-label="Playback speed presets"
                  className="absolute right-0 mt-1 z-30 w-36 rounded-xl border border-white/15 bg-slate-900 p-1 shadow-2xl"
                >
                  {BLUE_SPEED_PRESETS.map((preset) => {
                    const selected = Math.abs(activeSpeed - preset) < 0.01;
                    const label = `${preset.toFixed(preset % 1 === 0 ? 1 : 2).replace(/\.00$/, '.0')}x`;
                    return (
                      <button
                        key={preset}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => {
                          onPlaybackSpeedChange(clampAudioRate(preset));
                          setSpeedPopoverOpen(false);
                        }}
                        className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1 font-mono text-[11px] transition-colors ${
                          selected
                            ? 'bg-sky-500/25 text-sky-100 font-semibold'
                            : 'text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <span>{label}</span>
                        {selected && <Check className="w-3 h-3 text-sky-300" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            aria-pressed={runnerOptions.includeNumberPrefix}
            onClick={() => handleToggleOption('includeNumberPrefix')}
            className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
              runnerOptions.includeNumberPrefix
                ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
                : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            # Prefix
          </button>

          <button
            type="button"
            aria-pressed={runnerOptions.playColorFeedback}
            onClick={() => handleToggleOption('playColorFeedback')}
            className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
              runnerOptions.playColorFeedback
                ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
                : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            Color Sound
          </button>

          <button
            type="button"
            aria-pressed={runnerOptions.autoAdvance}
            onClick={() => handleToggleOption('autoAdvance')}
            className={`rounded-lg border px-1.5 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
              runnerOptions.autoAdvance
                ? 'border-indigo-400/40 bg-indigo-500/20 text-indigo-100'
                : 'border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
            }`}
          >
            Auto-Advance
          </button>
        </div>
      </div>

      {/* Phase: READY */}
      {phase === 'ready' && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <div className="font-display text-xs sm:text-sm font-semibold text-white">
              Ready · {totalItems} {totalItems === 1 ? 'Item' : 'Items'} (Level {level})
            </div>
            <p className="text-[11px] text-slate-400">
              {levelSpec.handFlowName} ({levelSpec.flowType}) · Click Start Test to unlock audio &amp; begin.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {moduleKey === 'red_test' && shareUrl && (
              <button
                type="button"
                onClick={() => void handleCopyShareUrl()}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/25 transition-colors whitespace-nowrap"
              >
                {shareCopied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <Share2 className="w-3.5 h-3.5" />
                )}
                <span>{shareCopied ? 'Link Copied' : 'Share Student Hint Screen'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleStartTest()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-110 px-3.5 py-1.5 text-xs font-semibold text-white transition-all whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Start Test</span>
            </button>
          </div>
        </div>
      )}

      {/* Phase: INTRO */}
      {phase === 'intro' && (
        <div className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2.5 flex items-center justify-between gap-2">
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
        <div className="space-y-1.5">
          {/* Item Bar + Audio Play/Stop */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-300">
              <span className="font-bold text-white">
                Item {currentQuestion}/{totalItems}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-400">{currentItem.itemUid}</span>
              {audioStatus === 'prefix' && (
                <span className="text-sky-300">Playing #{currentQuestion}...</span>
              )}
              {audioStatus === 'item' && (
                <span className="text-emerald-300">Playing prompt...</span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {moduleKey === 'red_test' && shareUrl && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleCopyShareUrl()}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/25 transition-colors whitespace-nowrap"
                  >
                    {shareCopied ? (
                      <Check className="w-3 h-3 text-emerald-300" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>
                      {shareCopied ? 'Copied!' : 'Share Student Hint Screen'}
                    </span>
                  </button>
                  <a
                    href={shareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Open Student Hint Screen"
                    title="Open Student Hint Screen in new tab"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-1.5 py-1 text-[10px] text-slate-300 hover:text-white hover:bg-white/10"
                  >
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}

              {audioStatus === 'prefix' || audioStatus === 'item' ? (
                <button
                  type="button"
                  onClick={() => {
                    abortActiveAudio();
                    setAudioStatus('idle');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[10px] font-semibold text-white hover:bg-white/15 whitespace-nowrap"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void playItemByIndex(currentItem, currentQuestion)}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/40 bg-indigo-500/20 px-2 py-1 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/30 whitespace-nowrap"
                >
                  {audioMuted ? (
                    <VolumeX className="w-3 h-3" />
                  ) : (
                    <Volume2 className="w-3 h-3" />
                  )}
                  <span>Play Item</span>
                </button>
              )}
            </div>
          </div>

          {showManualReadDirect && (
            <div className="rounded-lg border border-orange-400/30 bg-orange-500/10 px-2.5 py-1 text-[11px] text-orange-100">
              <strong>Manual Read Direct:</strong> Audio asset unavailable — read the prompt aloud directly.
            </div>
          )}

          {/* Green / Blue Bilingual Display */}
          {(moduleKey === 'green_test' || moduleKey === 'blue_test') && (
            <div className="rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 space-y-1">
              {currentItem.sentenceEn && (
                <div className="flex items-baseline gap-2">
                  <span className="rounded bg-white/10 px-1 py-0.5 font-mono text-[9px] font-bold text-slate-300 shrink-0">
                    EN
                  </span>
                  <p
                    className={`text-xs sm:text-sm font-semibold leading-snug ${
                      currentItem.promptLanguage === 'en'
                        ? 'text-white'
                        : 'text-slate-300'
                    }`}
                  >
                    {currentItem.sentenceEn}
                  </p>
                </div>
              )}
              {currentItem.sentenceVi && (
                <div className="flex items-baseline gap-2">
                  <span className="rounded bg-white/10 px-1 py-0.5 font-mono text-[9px] font-bold text-slate-300 shrink-0">
                    VI
                  </span>
                  <p
                    className={`text-xs sm:text-sm leading-snug ${
                      currentItem.promptLanguage === 'vi'
                        ? 'font-semibold text-white'
                        : 'text-slate-400'
                    }`}
                  >
                    {currentItem.sentenceVi}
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
                {visibleHints.map((hint) => (
                  <div
                    key={hint.slot}
                    data-testid={`red-hint-${hint.slot}`}
                    className="rounded-xl border border-white/10 bg-slate-950/75 px-2.5 py-1.5 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono text-[10px] font-semibold text-rose-300">
                        Hint {hint.slot} · {hint.category}
                      </span>
                      {hint.detail && (
                        <span
                          data-testid={`red-hint-detail-${hint.slot}`}
                          className="rounded-full border border-indigo-400/40 bg-indigo-500/20 px-1.5 py-[1px] font-mono text-[9px] font-semibold text-indigo-200"
                        >
                          {hint.detail}
                        </span>
                      )}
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
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Phase: ENDTRO */}
      {phase === 'endtro' && (
        <div
          data-testid="test-endtro-card"
          className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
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
  );
};
