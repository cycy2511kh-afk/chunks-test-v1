import { SpectrumColor, TestItem, TestRunnerOptions } from '../types/scoring';
import {
  playColorClick,
  playPrefixChime,
  unlockColorAudioContext,
} from './color-audio';
import { clampAudioRate, getDefaultPlaybackSpeed } from './test-catalog-preview';

export interface PlayAudioUrlOptions {
  playbackRate?: number;
  audioMuted?: boolean;
  signal?: AbortSignal;
}

export type PlayAudioResult = 'played' | 'missing' | 'aborted';

export async function unlockBrowserAudio(): Promise<void> {
  await unlockColorAudioContext();
}

export async function playAudioUrl(
  url: string,
  opts: PlayAudioUrlOptions = {}
): Promise<PlayAudioResult> {
  const { playbackRate = 1.0, audioMuted = false, signal } = opts;

  if (signal?.aborted) {
    return 'aborted';
  }

  const trimmedUrl = url?.trim();
  if (!trimmedUrl) {
    return 'missing';
  }

  if (audioMuted) {
    return 'played';
  }

  if (typeof Audio === 'undefined') {
    return 'missing';
  }

  return await new Promise<PlayAudioResult>((resolve) => {
    const audio = new Audio(trimmedUrl);
    audio.playbackRate = clampAudioRate(playbackRate);

    let settled = false;

    const cleanup = () => {
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };

    const finish = (result: PlayAudioResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onEnded = () => finish('played');
    const onError = () => finish('missing');
    const onAbort = () => {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // Ignore cleanup errors
      }
      finish('aborted');
    };

    audio.addEventListener('ended', onEnded, { once: true });
    audio.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.catch(() => {
          if (signal?.aborted) {
            finish('aborted');
          } else {
            finish('missing');
          }
        });
      }
    } catch {
      finish(signal?.aborted ? 'aborted' : 'missing');
    }
  });
}

export async function playTestItemSequence(args: {
  item: TestItem;
  itemOrder: number;
  options: TestRunnerOptions;
  audioMuted: boolean;
  onPhase?: (phase: 'prefix' | 'item' | 'manual-read-direct') => void;
  signal?: AbortSignal;
}): Promise<{ mode: 'audio' | 'manual-read-direct' | 'aborted' }> {
  const { item, itemOrder, options, audioMuted, onPhase, signal } = args;

  if (signal?.aborted) {
    return { mode: 'aborted' };
  }

  const itemUrl = item.audioUrl?.trim();
  if (!itemUrl) {
    onPhase?.('manual-read-direct');
    return { mode: 'manual-read-direct' };
  }

  if (options.includeNumberPrefix) {
    onPhase?.('prefix');
    const prefixUrl = `/audio/number_${Math.max(1, Math.trunc(itemOrder))}.wav`;
    const prefixResult = await playAudioUrl(prefixUrl, {
      playbackRate: 1.0,
      audioMuted,
      signal,
    });
    if (prefixResult === 'aborted' || signal?.aborted) {
      return { mode: 'aborted' };
    }
    if (prefixResult === 'missing' && !audioMuted) {
      await playPrefixChime(signal);
      if (signal?.aborted) {
        return { mode: 'aborted' };
      }
    }
  }

  onPhase?.('item');
  const playbackRate = clampAudioRate(
    options.playbackSpeed,
    getDefaultPlaybackSpeed(item.moduleKey)
  );

  const itemResult = await playAudioUrl(itemUrl, {
    playbackRate,
    audioMuted,
    signal,
  });

  if (itemResult === 'aborted' || signal?.aborted) {
    return { mode: 'aborted' };
  }
  if (itemResult === 'missing') {
    onPhase?.('manual-read-direct');
    return { mode: 'manual-read-direct' };
  }

  return { mode: 'audio' };
}

export async function playColorFeedbackCue(
  color: SpectrumColor,
  enabled: boolean,
  audioMuted: boolean
): Promise<void> {
  if (!enabled || audioMuted) {
    return;
  }
  playColorClick(color);
}
