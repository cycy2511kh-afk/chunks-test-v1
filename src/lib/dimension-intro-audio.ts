import { TEST_LEVELS_24 } from './test-catalog-preview';
import {
  AudioPlaybackChannel,
  audioPlaybackController,
  cancelBrowserSpeechSynthesis,
  stopAllAudio,
} from './audio-playback-controller';
import { playAudioUrl } from './test-audio-runner';

export type DimensionIntroPlaybackMode = 'auto' | 'manual' | 'off';

export type AudioIntroPartKey = 'part_1' | 'part_2';

export interface AudioIntroPartSpec {
  key: AudioIntroPartKey;
  title: string;
  language: 'en' | 'vi';
  levelRange: [number, number];
  sentenceCount: number;
  dimensions: readonly DimensionCode[];
  script: string;
  chimeFrequenciesHz: [number, number];
}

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

export const AUDIO_INTRO_PART_SPECS: Record<
  AudioIntroPartKey,
  AudioIntroPartSpec
> = {
  part_1: {
    key: 'part_1',
    title: 'Part I',
    language: 'en',
    levelRange: [1, 12],
    sentenceCount: 12,
    dimensions: ['0D', '1D', '2D', '3D'],
    script:
      'Part 1: First 12 sentences in English, Modes 1 to 4 (0D to 3D). Listen carefully and respond naturally.',
    chimeFrequenciesHz: [340, 510],
  },
  part_2: {
    key: 'part_2',
    title: 'Part II',
    language: 'vi',
    levelRange: [13, 24],
    sentenceCount: 12,
    dimensions: ['4D', '5D', '6D', '7D'],
    script:
      'Phần 2: 12 câu tiếng Việt tiếp theo, Chế độ 5 đến 8 (4D đến 7D). Hãy lắng nghe kỹ và phản hồi tự nhiên.',
    chimeFrequenciesHz: [420, 620],
  },
};

export function getPartIntroSpec(part: AudioIntroPartKey): AudioIntroPartSpec {
  return AUDIO_INTRO_PART_SPECS[part] ?? AUDIO_INTRO_PART_SPECS.part_1;
}

export function getPartIntroForLevel(level: number): AudioIntroPartKey {
  return level <= 12 ? 'part_1' : 'part_2';
}

export function stopDimensionIntroMockup(): void {
  stopAllAudio();
}

async function playChimeAndSpeech(spec: {
  channel: AudioPlaybackChannel;
  language: 'en' | 'vi';
  script: string;
  chimeFrequenciesHz: [number, number];
  audioMuted: boolean;
  signal?: AbortSignal;
  customAudioUrl?: string;
  allowBrowserSpeechFallback?: boolean;
}): Promise<'played' | 'aborted'> {
  if (spec.signal?.aborted) {
    return 'aborted';
  }

  if (spec.audioMuted) {
    stopAllAudio();
    return 'played';
  }

  // 1. Prefer real generated/uploaded audio URL if available.
  // playAudioUrl claims the exclusive audio channel and cancels speechSynthesis immediately.
  const customUrl = spec.customAudioUrl?.trim();
  if (customUrl) {
    const customOutcome = await playAudioUrl(customUrl, {
      playbackRate: 1.0,
      audioMuted: false,
      signal: spec.signal,
      channel: spec.channel,
    });
    if (customOutcome === 'aborted' || spec.signal?.aborted) {
      return 'aborted';
    }
    if (customOutcome === 'played') {
      return 'played';
    }
    // If customAudioUrl failed ('missing') and browser speech fallback is disabled, do not invoke robotic TTS.
    if (spec.allowBrowserSpeechFallback === false) {
      return 'played';
    }
  }

  // 2. Acquire exclusive channel for chime + optional browser SpeechSynthesis fallback
  const lease = audioPlaybackController.claimChannel(spec.channel, {
    externalSignal: spec.signal,
  });

  if (!lease.isCurrent()) {
    lease.release();
    return 'aborted';
  }

  let ctx: AudioContext | null = null;
  const oscillators: OscillatorNode[] = [];
  let utterance: SpeechSynthesisUtterance | null = null;

  const stopOscillatorsAndContext = () => {
    for (const osc of oscillators) {
      try {
        osc.stop();
      } catch {
        // ignore
      }
    }
    oscillators.length = 0;
    if (ctx) {
      try {
        const res = ctx.close();
        if (res && typeof res.catch === 'function') {
          void res.catch(() => undefined);
        }
      } catch {
        // ignore
      }
      ctx = null;
    }
  };

  lease.registerStopHandler(() => {
    if (utterance) {
      try {
        utterance.onend = null;
        utterance.onerror = null;
      } catch {
        // ignore
      }
      utterance = null;
    }
    cancelBrowserSpeechSynthesis();
    stopOscillatorsAndContext();
  });

  let synthActivelySpeaking = false;

  if (typeof window !== 'undefined') {
    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (AudioContextCtor) {
      try {
        ctx = new AudioContextCtor();
        lease.registerAudioContext(ctx);
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => undefined);
        }
        if (!lease.isCurrent()) {
          stopOscillatorsAndContext();
          lease.release();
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

    if (!lease.isCurrent()) {
      stopOscillatorsAndContext();
      lease.release();
      return 'aborted';
    }

    if (spec.allowBrowserSpeechFallback !== false) {
      try {
        if (
          typeof window.speechSynthesis !== 'undefined' &&
          typeof SpeechSynthesisUtterance !== 'undefined'
        ) {
          cancelBrowserSpeechSynthesis();
          const utter = new SpeechSynthesisUtterance(spec.script);
          utter.lang = spec.language === 'vi' ? 'vi-VN' : 'en-US';
          utter.rate = 1.05;
          utter.volume = 0.6;
          utterance = utter;
          window.speechSynthesis.speak(utter);
          // Only treat as actively speaking when speechSynthesis.speaking is true
          // (headless browsers can leave pending=true indefinitely without firing onend)
          synthActivelySpeaking = Boolean(window.speechSynthesis.speaking);
        }
      } catch {
        utterance = null;
        synthActivelySpeaking = false;
      }
    }
  }

  if (!lease.isCurrent()) {
    cancelBrowserSpeechSynthesis();
    stopOscillatorsAndContext();
    lease.release();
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
      if (utterance) {
        try {
          utterance.onend = null;
          utterance.onerror = null;
        } catch {
          // ignore
        }
        utterance = null;
      }
      lease.signal.removeEventListener('abort', onLeaseAbort);
      stopOscillatorsAndContext();
      lease.release();
    };

    const finish = (outcome: 'played' | 'aborted', cancelSynth = false) => {
      if (settled) return;
      settled = true;
      if (outcome === 'aborted' || cancelSynth) {
        cancelBrowserSpeechSynthesis();
      }
      cleanup();
      resolve(outcome);
    };

    const onLeaseAbort = () => {
      finish('aborted', true);
    };

    lease.signal.addEventListener('abort', onLeaseAbort, { once: true });

    if (!lease.isCurrent()) {
      finish('aborted', true);
      return;
    }

    if (utterance && synthActivelySpeaking) {
      const onSpeechDone = () => {
        finish(lease.isCurrent() ? 'played' : 'aborted', false);
      };
      utterance.onend = onSpeechDone;
      utterance.onerror = onSpeechDone;
      // Safety cap so a stuck browser SpeechSynthesis utterance never blocks or bleeds into next audio
      timerId = globalThis.setTimeout(() => {
        finish(lease.isCurrent() ? 'played' : 'aborted', true);
      }, 12_000);
    } else {
      timerId = globalThis.setTimeout(() => {
        finish(lease.isCurrent() ? 'played' : 'aborted', false);
      }, 360);
    }
  });
}

export async function playDimensionIntroMockup(
  dimension: string,
  opts: {
    audioMuted: boolean;
    signal?: AbortSignal;
    customAudioUrl?: string;
    allowBrowserSpeechFallback?: boolean;
  }
): Promise<'played' | 'aborted'> {
  const spec = getDimensionIntroSpec(dimension);
  return playChimeAndSpeech({
    channel: 'dimension_intro',
    language: spec.language,
    script: spec.script,
    chimeFrequenciesHz: spec.chimeFrequenciesHz,
    audioMuted: opts.audioMuted,
    signal: opts.signal,
    customAudioUrl: opts.customAudioUrl,
    allowBrowserSpeechFallback: opts.allowBrowserSpeechFallback,
  });
}

export async function playPartIntroAudio(
  part: AudioIntroPartKey,
  opts: {
    audioMuted: boolean;
    signal?: AbortSignal;
    customAudioUrl?: string;
    allowBrowserSpeechFallback?: boolean;
  }
): Promise<'played' | 'aborted'> {
  const spec = getPartIntroSpec(part);
  return playChimeAndSpeech({
    channel: 'part_intro',
    language: spec.language,
    script: spec.script,
    chimeFrequenciesHz: spec.chimeFrequenciesHz,
    audioMuted: opts.audioMuted,
    signal: opts.signal,
    customAudioUrl: opts.customAudioUrl,
    allowBrowserSpeechFallback: opts.allowBrowserSpeechFallback,
  });
}
