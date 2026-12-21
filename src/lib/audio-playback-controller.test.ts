import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  audioPlaybackController,
  stopAllAudio,
} from './audio-playback-controller';
import { playAudioUrl } from './test-audio-runner';
import {
  playDimensionIntroMockup,
  playPartIntroAudio,
  stopDimensionIntroMockup,
} from './dimension-intro-audio';

class MockAudioElement {
  static instances: MockAudioElement[] = [];

  src: string;
  playbackRate = 1;
  currentTime = 0;
  paused = false;
  playCalled = false;
  pauseCalled = false;
  private listeners = new Map<string, Set<() => void>>();
  private playDeferred?: {
    resolve: () => void;
    reject: (err?: unknown) => void;
  };

  constructor(src: string) {
    this.src = src;
    MockAudioElement.instances.push(this);
  }

  addEventListener(event: string, cb: () => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(cb);
  }

  removeEventListener(event: string, cb: () => void) {
    this.listeners.get(event)?.delete(cb);
  }

  emit(event: string) {
    const cbs = Array.from(this.listeners.get(event) ?? []);
    for (const cb of cbs) {
      cb();
    }
  }

  play(): Promise<void> {
    this.playCalled = true;
    this.paused = false;
    return new Promise<void>((resolve, reject) => {
      this.playDeferred = { resolve, reject };
    });
  }

  resolvePlay() {
    this.playDeferred?.resolve();
  }

  rejectPlay(err?: unknown) {
    this.playDeferred?.reject(err ?? new Error('decode failed'));
  }

  pause() {
    this.paused = true;
    this.pauseCalled = true;
  }
}

describe('ExclusiveAudioPlaybackController & Anti-Overlap Guarantees', () => {
  const originalAudio = globalThis.Audio;

  beforeEach(() => {
    MockAudioElement.instances = [];
    stopAllAudio();
    Object.defineProperty(globalThis, 'Audio', {
      value: MockAudioElement,
      configurable: true,
    });
  });

  afterEach(() => {
    stopAllAudio();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, 'Audio', {
      value: originalAudio,
      configurable: true,
    });
  });

  it('enforces strict single-channel exclusivity: starting a new audio clip immediately pauses and aborts the previous clip', async () => {
    const firstPromise = playAudioUrl('https://cdn.example/session-1.wav', {
      channel: 'session_intro',
    });
    expect(MockAudioElement.instances).toHaveLength(1);
    const firstAudio = MockAudioElement.instances[0];
    expect(firstAudio.playCalled).toBe(true);
    expect(audioPlaybackController.getActiveChannel()).toBe('session_intro');

    // Start second clip (item audio) while session audio is still playing
    const secondPromise = playAudioUrl('https://cdn.example/item-1.wav', {
      channel: 'item_audio',
    });
    expect(MockAudioElement.instances).toHaveLength(2);
    const secondAudio = MockAudioElement.instances[1];

    // First clip must be immediately paused, reset, and resolved as 'aborted'
    expect(firstAudio.pauseCalled).toBe(true);
    expect(firstAudio.currentTime).toBe(0);
    await expect(firstPromise).resolves.toBe('aborted');
    expect(audioPlaybackController.getActiveChannel()).toBe('item_audio');

    // Second clip completes normally
    secondAudio.resolvePlay();
    secondAudio.emit('ended');
    await expect(secondPromise).resolves.toBe('played');
    expect(audioPlaybackController.getActiveChannel()).toBeNull();
  });

  it('aborts in-flight async play() rejection cleanly when superseded by a newer clip', async () => {
    const p1 = playAudioUrl('https://cdn.example/slow-load.wav', {
      channel: 'test_intro',
    });
    const audio1 = MockAudioElement.instances[0];

    // Superseded before audio1.play() even settles
    const p2 = playAudioUrl('https://cdn.example/next.wav', {
      channel: 'item_audio',
    });
    const audio2 = MockAudioElement.instances[1];

    audio1.rejectPlay(new Error('network aborted'));
    await expect(p1).resolves.toBe('aborted');

    audio2.resolvePlay();
    audio2.emit('ended');
    await expect(p2).resolves.toBe('played');
  });

  it('cancels window.speechSynthesis immediately whenever any real audio starts', async () => {
    const cancelSpy = vi.fn();
    vi.stubGlobal('window', {
      speechSynthesis: {
        cancel: cancelSpy,
        speak: vi.fn(),
        speaking: true,
        pending: false,
      },
    });

    const p = playAudioUrl('https://cdn.example/tts-item.wav', {
      channel: 'item_audio',
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    const audio = MockAudioElement.instances[0];
    audio.resolvePlay();
    audio.emit('ended');
    await expect(p).resolves.toBe('played');
  });

  it('never triggers robotic speechSynthesis fallback when customAudioUrl plays or is superseded mid-load', async () => {
    const speakSpy = vi.fn();
    const cancelSpy = vi.fn();

    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: {
        speak: speakSpy,
        cancel: cancelSpy,
        speaking: false,
        pending: false,
      },
    });

    // Case 1: customAudioUrl plays successfully -> speechSynthesis NEVER called
    const pSuccess = playPartIntroAudio('part_1', {
      audioMuted: false,
      customAudioUrl: 'https://cdn.example/part1.wav',
    });
    const audio1 = MockAudioElement.instances[0];
    audio1.resolvePlay();
    audio1.emit('ended');
    await expect(pSuccess).resolves.toBe('played');
    expect(speakSpy).not.toHaveBeenCalled();

    // Case 2: customAudioUrl is superseded by item audio while loading -> speechSynthesis NEVER called
    const pSuperseded = playDimensionIntroMockup('0D', {
      audioMuted: false,
      customAudioUrl: 'https://cdn.example/0d.wav',
    });
    const pItem = playAudioUrl('https://cdn.example/item-1.wav', {
      channel: 'item_audio',
    });
    await expect(pSuperseded).resolves.toBe('aborted');
    expect(speakSpy).not.toHaveBeenCalled();

    const audioItem = MockAudioElement.instances[2];
    audioItem.resolvePlay();
    audioItem.emit('ended');
    await expect(pItem).resolves.toBe('played');
  });

  it('waits for active browser SpeechSynthesis utterance onend before resolving and cancels immediately if superseded', async () => {
    vi.useFakeTimers();
    const cancelSpy = vi.fn();
    let lastUtterance: FakeUtterance | null = null;

    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    const fakeSynth = {
      speaking: false,
      pending: false,
      speak: vi.fn((u: FakeUtterance) => {
        lastUtterance = u;
        fakeSynth.speaking = true;
      }),
      cancel: vi.fn(() => {
        cancelSpy();
        fakeSynth.speaking = false;
        fakeSynth.pending = false;
      }),
    };

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: fakeSynth,
    });

    // 1. Real browser speech stays active past 360ms until onend fires
    let resolved = false;
    const pSpeech = playPartIntroAudio('part_1', { audioMuted: false }).then(
      (res) => {
        resolved = true;
        return res;
      }
    );
    await vi.advanceTimersByTimeAsync(1000);
    expect(resolved).toBe(false);

    // When utterance finishes naturally, promise resolves 'played'
    fakeSynth.speaking = false;
    lastUtterance!.onend?.();
    await expect(pSpeech).resolves.toBe('played');

    // 2. If real TTS audio starts while speechSynthesis is still speaking, speech is cancelled & aborted immediately
    const pSpeech2 = playPartIntroAudio('part_2', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(100);
    expect(fakeSynth.speaking).toBe(true);

    const pRealTts = playAudioUrl('https://cdn.example/session-13.wav', {
      channel: 'session_intro',
    });
    expect(cancelSpy).toHaveBeenCalled();
    expect(fakeSynth.speaking).toBe(false);
    await expect(pSpeech2).resolves.toBe('aborted');

    const realAudio = MockAudioElement.instances[0];
    realAudio.resolvePlay();
    realAudio.emit('ended');
    await expect(pRealTts).resolves.toBe('played');
  });

  it('plays sequential Intro -> Part I -> Session 1 -> Item strictly one channel at a time without overlap', async () => {
    const timeline: string[] = [];

    const runSequence = async () => {
      // 1. Test Intro
      timeline.push('start:test_intro');
      const r1 = await playAudioUrl('https://cdn.example/intro.wav', {
        channel: 'test_intro',
      });
      timeline.push(`end:test_intro:${r1}`);

      // 2. Part I
      timeline.push('start:part_1');
      const r2 = await playPartIntroAudio('part_1', {
        audioMuted: false,
        customAudioUrl: 'https://cdn.example/part1.wav',
      });
      timeline.push(`end:part_1:${r2}`);

      // 3. Session 1
      timeline.push('start:session_1');
      const r3 = await playAudioUrl('https://cdn.example/session1.wav', {
        channel: 'session_intro',
      });
      timeline.push(`end:session_1:${r3}`);

      // 4. Item 1
      timeline.push('start:item_1');
      const r4 = await playAudioUrl('https://cdn.example/item1.wav', {
        channel: 'item_audio',
      });
      timeline.push(`end:item_1:${r4}`);
    };

    const flushMicrotasks = async () => {
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
    };

    const seqPromise = runSequence();

    // Only Intro is created & active
    expect(MockAudioElement.instances).toHaveLength(1);
    expect(audioPlaybackController.getActiveChannel()).toBe('test_intro');
    MockAudioElement.instances[0].resolvePlay();
    MockAudioElement.instances[0].emit('ended');
    await flushMicrotasks();

    // Only Part I is active next
    expect(MockAudioElement.instances).toHaveLength(2);
    expect(audioPlaybackController.getActiveChannel()).toBe('part_intro');
    MockAudioElement.instances[1].resolvePlay();
    MockAudioElement.instances[1].emit('ended');
    await flushMicrotasks();

    // Only Session 1 is active next
    expect(MockAudioElement.instances).toHaveLength(3);
    expect(audioPlaybackController.getActiveChannel()).toBe('session_intro');
    MockAudioElement.instances[2].resolvePlay();
    MockAudioElement.instances[2].emit('ended');
    await flushMicrotasks();

    // Only Item 1 is active last
    expect(MockAudioElement.instances).toHaveLength(4);
    expect(audioPlaybackController.getActiveChannel()).toBe('item_audio');
    MockAudioElement.instances[3].resolvePlay();
    MockAudioElement.instances[3].emit('ended');

    await seqPromise;

    expect(timeline).toEqual([
      'start:test_intro',
      'end:test_intro:played',
      'start:part_1',
      'end:part_1:played',
      'start:session_1',
      'end:session_1:played',
      'start:item_1',
      'end:item_1:played',
    ]);

    stopDimensionIntroMockup();
    expect(audioPlaybackController.getActiveChannel()).toBeNull();
  });

  it('never invokes robotic speechSynthesis when allowBrowserSpeechFallback is false and never hangs when speechSynthesis is pending-only', async () => {
    vi.useFakeTimers();
    const speakSpy = vi.fn();
    const cancelSpy = vi.fn();

    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: {
        speak: speakSpy,
        cancel: cancelSpy,
        speaking: false,
        pending: true,
      },
    });

    // 1. Auto-intro mode (allowBrowserSpeechFallback: false) never invokes speechSynthesis
    const pAuto = playPartIntroAudio('part_1', {
      audioMuted: false,
      allowBrowserSpeechFallback: false,
    });
    await vi.advanceTimersByTimeAsync(400);
    await expect(pAuto).resolves.toBe('played');
    expect(speakSpy).not.toHaveBeenCalled();

    // 2. Manual preview in headless browser (pending=true, speaking=false) resolves in 360ms instead of hanging 12s
    const pPendingOnly = playPartIntroAudio('part_2', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(400);
    await expect(pPendingOnly).resolves.toBe('played');
  });
});
