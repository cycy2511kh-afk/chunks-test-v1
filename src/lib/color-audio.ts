import { SpectrumColor } from '../types/scoring';

export type ResultColor = SpectrumColor;

export const COLOR_TONE_FREQUENCY: Record<ResultColor, number> = {
  red: 196,
  orange: 247,
  yellow: 294,
  green: 392,
  blue: 494,
  indigo: 587,
  purple: 784,
};

// Clearly audible dock click levels (master sum <= 0.60 to prevent clipping)
export const COLOR_CLICK_PEAK_GAIN = 0.42;
export const COLOR_CLICK_HARMONIC_GAIN = 0.18;
export const COLOR_CLICK_DURATION_SEC = 0.2;

let sharedDockAudioCtx: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  );
}

function getOrCreateSharedDockAudioContext(): AudioContext | null {
  const AudioContextCtor = getAudioContextCtor();
  if (!AudioContextCtor) return null;
  if (sharedDockAudioCtx && sharedDockAudioCtx.state !== 'closed') {
    return sharedDockAudioCtx;
  }
  sharedDockAudioCtx = new AudioContextCtor();
  return sharedDockAudioCtx;
}

export function resetSharedColorAudioContext(): void {
  if (sharedDockAudioCtx) {
    try {
      const res = sharedDockAudioCtx.close();
      if (res && typeof res.catch === 'function') {
        void res.catch(() => undefined);
      }
    } catch {
      // ignore
    }
    sharedDockAudioCtx = null;
  }
}

function scheduleColorTone(ctx: AudioContext, color: ResultColor): void {
  const baseFreq = COLOR_TONE_FREQUENCY[color];
  if (!baseFreq) return;

  const now = ctx.currentTime;
  const endTime = now + COLOR_CLICK_DURATION_SEC;

  // Fundamental tone (triangle wave for clear audibility on laptop/mobile speakers)
  const fundamentalOsc = ctx.createOscillator();
  const fundamentalGain = ctx.createGain();
  fundamentalOsc.type = 'triangle';
  fundamentalOsc.frequency.setValueAtTime(baseFreq, now);
  fundamentalGain.gain.setValueAtTime(0.0001, now);
  fundamentalGain.gain.exponentialRampToValueAtTime(
    COLOR_CLICK_PEAK_GAIN,
    now + 0.008
  );
  fundamentalGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
  fundamentalOsc.connect(fundamentalGain);
  fundamentalGain.connect(ctx.destination);
  fundamentalOsc.start(now);
  fundamentalOsc.stop(endTime + 0.01);

  // Octave harmonic overtone so lower tones (Red 196Hz, Orange 247Hz) cut through clearly
  const harmonicOsc = ctx.createOscillator();
  const harmonicGain = ctx.createGain();
  harmonicOsc.type = 'sine';
  harmonicOsc.frequency.setValueAtTime(baseFreq * 2, now);
  harmonicGain.gain.setValueAtTime(0.0001, now);
  harmonicGain.gain.exponentialRampToValueAtTime(
    COLOR_CLICK_HARMONIC_GAIN,
    now + 0.008
  );
  harmonicGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
  harmonicOsc.connect(harmonicGain);
  harmonicGain.connect(ctx.destination);
  harmonicOsc.start(now);
  harmonicOsc.stop(now + 0.15);
}

/**
 * Plays a crisp, clearly audible tactile chime for any scoring dock button.
 * Uses a dedicated persistent AudioContext independent of audioPlaybackController
 * so advancing to the next question or stopping narration never silences the click chime.
 */
export function playColorClick(color: ResultColor): void {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getOrCreateSharedDockAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      const resumeResult = ctx.resume();
      if (resumeResult && typeof resumeResult.then === 'function') {
        void resumeResult
          .then(() => {
            if (ctx.state !== 'closed') {
              scheduleColorTone(ctx, color);
            }
          })
          .catch(() => undefined);
        return;
      }
    }
    scheduleColorTone(ctx, color);
  } catch (e) {
    console.warn('[audio] color tone failed:', e);
  }
}

export async function unlockColorAudioContext(): Promise<void> {
  try {
    const ctx = getOrCreateSharedDockAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume().catch(() => undefined);
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.01);
  } catch {
    // Ignore autoplay restrictions in non-interactive contexts
  }
}

export async function playPrefixChime(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  const AudioContextCtor = getAudioContextCtor();
  if (!AudioContextCtor) return;
  try {
    const ctx = new AudioContextCtor();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    if (signal?.aborted) {
      void ctx.close().catch(() => undefined);
      return;
    }
    const gain = ctx.createGain();
    const osc = ctx.createOscillator();
    const now = ctx.currentTime;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.04, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);

    await new Promise<void>((resolve) => {
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
        void ctx.close().catch(() => undefined);
        resolve();
      };
      const timer = window.setTimeout(cleanup, 95);
      const onAbort = () => {
        window.clearTimeout(timer);
        try {
          osc.stop();
        } catch {
          // ignore
        }
        cleanup();
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  } catch {
    // Ignore chime failure
  }
}
