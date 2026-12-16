export type AudioPlaybackChannel =
  | 'test_intro'
  | 'part_intro'
  | 'dimension_intro'
  | 'session_intro'
  | 'test_endtro'
  | 'item_prefix'
  | 'item_audio'
  | 'manual_cue'
  | 'admin_preview'
  | 'unknown';

export interface AudioPlaybackSnapshot {
  tokenId: number;
  channel: AudioPlaybackChannel | null;
  isPlaying: boolean;
}

export interface AudioChannelLease {
  readonly tokenId: number;
  readonly channel: AudioPlaybackChannel;
  readonly signal: AbortSignal;
  isCurrent: () => boolean;
  registerAudioElement: (audio: HTMLAudioElement) => void;
  registerAudioContext: (ctx: AudioContext) => void;
  registerStopHandler: (handler: () => void) => void;
  release: () => void;
}

export function cancelBrowserSpeechSynthesis(): void {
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

function stopAudioElementSafely(audio: HTMLAudioElement | null): void {
  if (!audio) return;
  try {
    audio.pause();
  } catch {
    // Ignore pause errors
  }
  try {
    audio.currentTime = 0;
  } catch {
    // Ignore currentTime reset errors
  }
}

function closeAudioContextSafely(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    const res = ctx.close();
    if (res && typeof res.catch === 'function') {
      void res.catch(() => undefined);
    }
  } catch {
    // Ignore AudioContext close errors
  }
}

class ExclusiveAudioPlaybackController {
  private activeTokenId = 0;
  private activeChannel: AudioPlaybackChannel | null = null;
  private activeAbortController: AbortController | null = null;
  private activeAudioElement: HTMLAudioElement | null = null;
  private activeAudioContext: AudioContext | null = null;
  private activeStopHandlers: Set<() => void> = new Set();
  private activeExternalCleanup: (() => void) | null = null;
  private listeners: Set<(snapshot: AudioPlaybackSnapshot) => void> = new Set();

  private notify(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  private tearDownActive(): void {
    const extCleanup = this.activeExternalCleanup;
    this.activeExternalCleanup = null;
    if (extCleanup) {
      try {
        extCleanup();
      } catch {
        // ignore
      }
    }

    const handlers = Array.from(this.activeStopHandlers);
    this.activeStopHandlers.clear();
    for (const fn of handlers) {
      try {
        fn();
      } catch {
        // ignore
      }
    }

    const prevAbort = this.activeAbortController;
    this.activeAbortController = null;
    if (prevAbort && !prevAbort.signal.aborted) {
      try {
        prevAbort.abort();
      } catch {
        // ignore
      }
    }

    const prevAudio = this.activeAudioElement;
    this.activeAudioElement = null;
    stopAudioElementSafely(prevAudio);

    const prevCtx = this.activeAudioContext;
    this.activeAudioContext = null;
    closeAudioContextSafely(prevCtx);

    cancelBrowserSpeechSynthesis();
  }

  public getSnapshot(): AudioPlaybackSnapshot {
    return {
      tokenId: this.activeTokenId,
      channel: this.activeChannel,
      isPlaying: this.activeChannel !== null,
    };
  }

  public getActiveTokenId(): number {
    return this.activeTokenId;
  }

  public getActiveChannel(): AudioPlaybackChannel | null {
    return this.activeChannel;
  }

  public isTokenCurrent(tokenId: number): boolean {
    return tokenId === this.activeTokenId && this.activeChannel !== null;
  }

  public subscribe(
    listener: (snapshot: AudioPlaybackSnapshot) => void
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Immediately stops any active HTMLAudioElement, Web Audio AudioContext,
   * in-flight async audio load, and browser SpeechSynthesis.
   */
  public stopAll(): void {
    this.activeTokenId += 1;
    this.activeChannel = null;
    this.tearDownActive();
    this.notify();
  }

  /**
   * Claims the single exclusive audio channel. Any prior active or loading
   * playback (HTMLAudioElement, AudioContext, SpeechSynthesis, or async load)
   * is immediately aborted and cleaned up before the new lease is returned.
   */
  public claimChannel(
    channel: AudioPlaybackChannel,
    opts?: {
      externalSignal?: AbortSignal;
      onStop?: () => void;
    }
  ): AudioChannelLease {
    // Advance token and tear down anything currently playing or loading
    this.activeTokenId += 1;
    const myTokenId = this.activeTokenId;
    this.tearDownActive();

    const localController = new AbortController();

    if (opts?.externalSignal?.aborted) {
      this.activeChannel = null;
      localController.abort();
      this.notify();
      return {
        tokenId: myTokenId,
        channel,
        signal: localController.signal,
        isCurrent: () => false,
        registerAudioElement: (audio) => stopAudioElementSafely(audio),
        registerAudioContext: (ctx) => closeAudioContextSafely(ctx),
        registerStopHandler: () => undefined,
        release: () => undefined,
      };
    }

    this.activeChannel = channel;
    this.activeAbortController = localController;
    if (opts?.onStop) {
      this.activeStopHandlers.add(opts.onStop);
    }

    if (opts?.externalSignal) {
      const extSignal = opts.externalSignal;
      const onExternalAbort = () => {
        if (this.activeTokenId === myTokenId) {
          this.stopAll();
        } else if (!localController.signal.aborted) {
          localController.abort();
        }
      };
      extSignal.addEventListener('abort', onExternalAbort, { once: true });
      this.activeExternalCleanup = () => {
        extSignal.removeEventListener('abort', onExternalAbort);
      };
    }

    this.notify();

    const isCurrent = () =>
      this.activeTokenId === myTokenId && !localController.signal.aborted;

    return {
      tokenId: myTokenId,
      channel,
      signal: localController.signal,
      isCurrent,
      registerAudioElement: (audio: HTMLAudioElement) => {
        if (!isCurrent()) {
          stopAudioElementSafely(audio);
          return;
        }
        if (this.activeAudioElement && this.activeAudioElement !== audio) {
          stopAudioElementSafely(this.activeAudioElement);
        }
        this.activeAudioElement = audio;
      },
      registerAudioContext: (ctx: AudioContext) => {
        if (!isCurrent()) {
          closeAudioContextSafely(ctx);
          return;
        }
        if (this.activeAudioContext && this.activeAudioContext !== ctx) {
          closeAudioContextSafely(this.activeAudioContext);
        }
        this.activeAudioContext = ctx;
      },
      registerStopHandler: (handler: () => void) => {
        if (!isCurrent()) {
          try {
            handler();
          } catch {
            // ignore
          }
          return;
        }
        this.activeStopHandlers.add(handler);
      },
      release: () => {
        if (this.activeTokenId !== myTokenId) return;
        const extCleanup = this.activeExternalCleanup;
        this.activeExternalCleanup = null;
        if (extCleanup) {
          try {
            extCleanup();
          } catch {
            // ignore
          }
        }
        this.activeChannel = null;
        this.activeAbortController = null;
        this.activeAudioElement = null;
        this.activeAudioContext = null;
        this.activeStopHandlers.clear();
        this.notify();
      },
    };
  }
}

export const audioPlaybackController = new ExclusiveAudioPlaybackController();

export function stopAllAudio(): void {
  audioPlaybackController.stopAll();
}
