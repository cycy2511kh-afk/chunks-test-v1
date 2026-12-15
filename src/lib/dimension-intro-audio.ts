import { TEST_LEVELS_24 } from './test-catalog-preview';

export type DimensionIntroPlaybackMode = 'auto' | 'manual' | 'off';

export type DimensionCode =
  | '0D'
  | '1D'
  | '2D'
  | '3D'
  | '4D'
  | '5D'
  | '6D'
  | '7D';

export interface DimensionIntroSpec {
  dimension: DimensionCode;
  mode: number;
  language: 'en' | 'vi';
  cvrOhm: 1 | 3 | 5 | 7;
  cciValues: number[];
  questionCount: number;
  script: string;
  chimeFrequenciesHz: [number, number];
}

const DIMENSION_ORDER: readonly DimensionCode[] = [
  '0D',
  '1D',
  '2D',
  '3D',
  '4D',
  '5D',
  '6D',
  '7D',
];

export const DIMENSION_INTRO_SPECS: readonly DimensionIntroSpec[] =
  DIMENSION_ORDER.map((dimension) => {
    const levels = TEST_LEVELS_24.filter((l) => l.dimension === dimension);
    const first = levels[0];
    const cciValues = Array.from(new Set(levels.map((l) => l.cciA))).sort(
      (a, b) => a - b
    );
    const minCci = cciValues[0] ?? 1;
    const maxCci = cciValues[cciValues.length - 1] ?? minCci;
    const cciText = minCci === maxCci ? `${minCci}A` : `${minCci}–${maxCci}A`;
    const language = first?.language ?? 'en';
    const mode = first?.mode ?? 1;
    const cvrOhm = first?.cvrOhm ?? 1;
    const questionCount = levels.length || 3;

    const script =
      language === 'vi'
        ? `Chiều ${dimension} (Chế độ ${mode}): CVR ${cvrOhm}Ω, CCI ${cciText}, ${questionCount} câu hỏi.`
        : `Dimension ${dimension} (Mode ${mode}): CVR ${cvrOhm}Ω, CCI ${cciText}, ${questionCount} questions.`;

    const chimeFrequenciesHz: [number, number] = [
      300 + cvrOhm * 35,
      420 + maxCci * 22,
    ];

    return {
      dimension,
      mode,
      language,
      cvrOhm,
      cciValues,
      questionCount,
      script,
      chimeFrequenciesHz,
    };
  });

export function getDimensionIntroSpec(dimension: string): DimensionIntroSpec {
  return (
    DIMENSION_INTRO_SPECS.find((s) => s.dimension === dimension) ??
    DIMENSION_INTRO_SPECS[0]
  );
}

let activeGenerationId = 0;
let activeStopCallback: (() => void) | null = null;

function cancelBrowserSpeechSynthesis(): void {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.speechSynthesis !== 'undefined' &&
      typeof window.speechSynthesis.cancel === 'function'
    ) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore SpeechSynthesis cancellation errors in headless/restricted contexts
  }
}

export function stopDimensionIntroMockup(): void {
  activeGenerationId += 1;
  if (activeStopCallback) {
    const cb = activeStopCallback;
    activeStopCallback = null;
    cb();
  }
  cancelBrowserSpeechSynthesis();
}

export async function playDimensionIntroMockup(
  dimension: string,
  opts: { audioMuted: boolean; signal?: AbortSignal }
): Promise<'played' | 'aborted'> {
  stopDimensionIntroMockup();

  const myGen = ++activeGenerationId;

  if (opts.signal?.aborted) {
    return 'aborted';
  }

  const spec = getDimensionIntroSpec(dimension);

  if (opts.audioMuted) {
    return 'played';
  }

  const localController = new AbortController();
  let ctx: AudioContext | null = null;
  const oscillators: OscillatorNode[] = [];
  let earlyAborted = false;

  const cleanupResources = () => {
    opts.signal?.removeEventListener('abort', onEarlyAbort);
    for (const osc of oscillators) {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    }
    if (ctx) {
      void ctx.close().catch(() => undefined);
      ctx = null;
    }
    if (activeStopCallback === stopEarly) {
      activeStopCallback = null;
    }
  };

  const stopEarly = () => {
    earlyAborted = true;
    localController.abort();
    cancelBrowserSpeechSynthesis();
    cleanupResources();
  };

  const onEarlyAbort = () => {
    stopEarly();
  };

  // Register cancellation BEFORE awaiting ctx.resume() so rapid switching or stop cancels cleanly
  activeStopCallback = stopEarly;
  opts.signal?.addEventListener('abort', onEarlyAbort, { once: true });

  if (typeof window !== 'undefined') {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (AudioContextCtor) {
      try {
        ctx = new AudioContextCtor();
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => undefined);
        }
        if (
          earlyAborted ||
          myGen !== activeGenerationId ||
          opts.signal?.aborted ||
          localController.signal.aborted
        ) {
          cleanupResources();
          return 'aborted';
        }
        const now = ctx.currentTime;
        const [f1, f2] = spec.chimeFrequenciesHz;

        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(f1, now);
        gain1.gain.setValueAtTime(0.0001, now);
        gain1.gain.exponentialRampToValueAtTime(0.05, now + 0.02);
        gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.17);
        oscillators.push(osc1);

        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(f2, now + 0.17);
        gain2.gain.setValueAtTime(0.0001, now + 0.17);
        gain2.gain.exponentialRampToValueAtTime(0.05, now + 0.19);
        gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.17);
        osc2.stop(now + 0.35);
        oscillators.push(osc2);
      } catch {
        ctx = null;
      }
    }

    if (
      earlyAborted ||
      myGen !== activeGenerationId ||
      opts.signal?.aborted ||
      localController.signal.aborted
    ) {
      cleanupResources();
      return 'aborted';
    }

    try {
      if (
        typeof window.speechSynthesis !== 'undefined' &&
        typeof SpeechSynthesisUtterance !== 'undefined'
      ) {
        const utter = new SpeechSynthesisUtterance(spec.script);
        utter.lang = spec.language === 'vi' ? 'vi-VN' : 'en-US';
        utter.rate = 1.05;
        utter.volume = 0.6;
        window.speechSynthesis.speak(utter);
      }
    } catch {
      // SpeechSynthesis optional in headless/Node environments
    }
  }

  if (
    earlyAborted ||
    myGen !== activeGenerationId ||
    opts.signal?.aborted ||
    localController.signal.aborted
  ) {
    cleanupResources();
    return 'aborted';
  }

  return await new Promise<'played' | 'aborted'>((resolve) => {
    let settled = false;
    let timerId: ReturnType<typeof globalThis.setTimeout> | null = null;

    const cleanup = () => {
      if (timerId !== null) {
        globalThis.clearTimeout(timerId);
        timerId = null;
      }
      opts.signal?.removeEventListener('abort', onExternalAbort);
      cleanupResources();
      if (activeStopCallback === stopLocally) {
        activeStopCallback = null;
      }
    };

    const finish = (outcome: 'played' | 'aborted') => {
      if (settled) return;
      settled = true;
      if (outcome === 'aborted') {
        cancelBrowserSpeechSynthesis();
      }
      cleanup();
      resolve(outcome);
    };

    const stopLocally = () => {
      localController.abort();
      finish('aborted');
    };

    const onExternalAbort = () => {
      stopLocally();
    };

    opts.signal?.removeEventListener('abort', onEarlyAbort);
    activeStopCallback = stopLocally;
    opts.signal?.addEventListener('abort', onExternalAbort, { once: true });

    if (
      earlyAborted ||
      myGen !== activeGenerationId ||
      opts.signal?.aborted ||
      localController.signal.aborted
    ) {
      finish('aborted');
      return;
    }

    timerId = globalThis.setTimeout(() => {
      finish(myGen !== activeGenerationId ? 'aborted' : 'played');
    }, 360);
  });
}
