import { SpectrumColor } from '../types/scoring';

export type ResultColor = SpectrumColor;

const TONE_FREQUENCY: Record<ResultColor, number> = {
  red: 196,
  orange: 247,
  yellow: 294,
  green: 392,
  blue: 494,
  indigo: 587,
  purple: 784,
};

export function playColorClick(color: ResultColor): void {
  if (typeof window === 'undefined') return;
  const AudioContextCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextCtor) return;
  try {
    const ctx = new AudioContextCtor();
    const gain = ctx.createGain();
    const osc = ctx.createOscillator();
    const now = ctx.currentTime;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(TONE_FREQUENCY[color], now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
    window.setTimeout(() => void ctx.close().catch(() => undefined), 180);
  } catch (e) {
    console.warn('[audio] color tone failed:', e);
  }
}

function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  );
}

export async function unlockColorAudioContext(): Promise<void> {
  const AudioContextCtor = getAudioContextCtor();
  if (!AudioContextCtor) return;
  try {
    const ctx = new AudioContextCtor();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => undefined);
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.01);
    window.setTimeout(() => void ctx.close().catch(() => undefined), 50);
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
