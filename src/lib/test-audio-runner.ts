import { SpectrumColor, TestItem, TestRunnerOptions } from '../types/scoring';
import {
  AudioPlaybackChannel,
  audioPlaybackController,
  cancelBrowserSpeechSynthesis,
} from './audio-playback-controller';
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
  channel?: AudioPlaybackChannel;
}

export type PlayAudioResult = 'played' | 'missing' | 'aborted';

export async function unlockBrowserAudio(): Promise<void> {
  await unlockColorAudioContext();
}

export async function playAudioUrl(
  url: string,
  opts: PlayAudioUrlOptions = {}
): Promise<PlayAudioResult> {
  const {
    playbackRate = 1.0,
    audioMuted = false,
    signal,
    channel = 'item_audio',
  } = opts;

  if (signal?.aborted) {
    return 'aborted';
  }

  const trimmedUrl = url?.trim();
  if (!trimmedUrl) {
    return 'missing';
  }

  if (audioMuted) {
    cancelBrowserSpeechSynthesis();
    return 'played';
  }

  if (typeof Audio === 'undefined') {
    return 'missing';
  }

  // Strictly claim the single exclusive audio channel BEFORE creating/playing Audio.
  // This immediately aborts any prior HTMLAudioElement, Web Audio context, in-flight load,
  // and calls window.speechSynthesis.cancel().
  const lease = audioPlaybackController.claimChannel(channel, {
    externalSignal: signal,
  });

  if (!lease.isCurrent()) {
    lease.release();
    return 'aborted';
  }

  return await new Promise<PlayAudioResult>((resolve) => {
    const audio = new Audio(trimmedUrl);
    audio.playbackRate = clampAudioRate(playbackRate);
    lease.registerAudioElement(audio);

    let settled = false;

    const cleanup = () => {
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      lease.signal.removeEventListener('abort', onAbort);
    };

    const finish = (result: PlayAudioResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      lease.release();
      resolve(result);
    };

    const onEnded = () => finish(lease.signal.aborted ? 'aborted' : 'played');
    const onError = () => finish(lease.signal.aborted ? 'aborted' : 'missing');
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
    lease.signal.addEventListener('abort', onAbort, { once: true });

    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise.catch(() => {
          if (signal?.aborted || lease.signal.aborted || !lease.isCurrent()) {
            finish('aborted');
          } else {
            finish('missing');
          }
        });
      }
    } catch {
      finish(
        signal?.aborted || lease.signal.aborted || !lease.isCurrent()
          ? 'aborted'
          : 'missing'
      );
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
      channel: 'item_prefix',
    });
    if (prefixResult === 'aborted' || signal?.aborted) {
      return { mode: 'aborted' };
    }
    if (prefixResult === 'missing' && !audioMuted) {
      const chimeLease = audioPlaybackController.claimChannel('item_prefix', {
        externalSignal: signal,
      });
      if (!chimeLease.isCurrent()) {
        chimeLease.release();
        return { mode: 'aborted' };
      }
      try {
        await playPrefixChime(chimeLease.signal);
      } finally {
        chimeLease.release();
      }
      if (chimeLease.signal.aborted || signal?.aborted) {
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
    channel: 'item_audio',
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
