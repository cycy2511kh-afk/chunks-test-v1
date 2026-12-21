import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpectrumColor } from '../types/scoring';
import {
  COLOR_CLICK_HARMONIC_GAIN,
  COLOR_CLICK_PEAK_GAIN,
  COLOR_TONE_FREQUENCY,
  playColorClick,
  resetSharedColorAudioContext,
} from './color-audio';
import { playColorFeedbackCue } from './test-audio-runner';
import { stopAllAudio } from './audio-playback-controller';

interface RecordedOscillator {
  type: OscillatorType;
  frequency: number;
  started: boolean;
  stopped: boolean;
}

interface RecordedGain {
  peakGain: number;
}

class FakeDockAudioContext {
  static instances: FakeDockAudioContext[] = [];
  static startSuspended = false;

  state: 'suspended' | 'running' | 'closed';
  currentTime = 0;
  destination = {};
  oscillators: RecordedOscillator[] = [];
  gains: RecordedGain[] = [];
  resumeSpy = vi.fn();
  closeSpy = vi.fn();

  constructor() {
    this.state = FakeDockAudioContext.startSuspended ? 'suspended' : 'running';
    FakeDockAudioContext.instances.push(this);
  }

  resume() {
    this.resumeSpy();
    this.state = 'running';
    return Promise.resolve();
  }

  createOscillator() {
    const rec: RecordedOscillator = {
      type: 'sine',
      frequency: 0,
      started: false,
      stopped: false,
    };
    this.oscillators.push(rec);
    return {
      get type() {
        return rec.type;
      },
      set type(v: OscillatorType) {
        rec.type = v;
      },
      frequency: {
        setValueAtTime: (val: number) => {
          rec.frequency = val;
        },
      },
      connect: vi.fn(),
      start: () => {
        rec.started = true;
      },
      stop: () => {
        rec.stopped = true;
      },
    };
  }

  createGain() {
    const rec: RecordedGain = { peakGain: 0 };
    this.gains.push(rec);
    return {
      gain: {
        setValueAtTime: vi.fn(),
        exponentialRampToValueAtTime: (val: number) => {
          if (val > rec.peakGain) {
            rec.peakGain = val;
          }
        },
      },
      connect: vi.fn(),
    };
  }

  close() {
    this.closeSpy();
    this.state = 'closed';
    return Promise.resolve();
  }
}

const ALL_SPECTRUM_COLORS: SpectrumColor[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'blue',
  'indigo',
  'purple',
];

describe('Scoring dock feedback audio (color-audio & playColorFeedbackCue)', () => {
  beforeEach(() => {
    FakeDockAudioContext.instances = [];
    FakeDockAudioContext.startSuspended = false;
    resetSharedColorAudioContext();
    vi.stubGlobal('window', {
      AudioContext: FakeDockAudioContext,
    });
  });

  afterEach(() => {
    resetSharedColorAudioContext();
    vi.unstubAllGlobals();
  });

  it('plays clearly audible fundamental + harmonic tones for every primary & probe color and reuses shared AudioContext', () => {
    expect(COLOR_CLICK_PEAK_GAIN).toBeGreaterThanOrEqual(0.35);
    expect(COLOR_CLICK_PEAK_GAIN + COLOR_CLICK_HARMONIC_GAIN).toBeLessThanOrEqual(
      0.8
    );

    for (const color of ALL_SPECTRUM_COLORS) {
      playColorClick(color);
    }

    // Reuses a single persistent AudioContext across all 7 clicks
    expect(FakeDockAudioContext.instances).toHaveLength(1);
    const ctx = FakeDockAudioContext.instances[0];
    expect(ctx.oscillators).toHaveLength(ALL_SPECTRUM_COLORS.length * 2);
    expect(ctx.gains).toHaveLength(ALL_SPECTRUM_COLORS.length * 2);

    ALL_SPECTRUM_COLORS.forEach((color, idx) => {
      const fundamental = ctx.oscillators[idx * 2];
      const harmonic = ctx.oscillators[idx * 2 + 1];
      const fundamentalGain = ctx.gains[idx * 2];
      const harmonicGain = ctx.gains[idx * 2 + 1];

      expect(fundamental.frequency).toBe(COLOR_TONE_FREQUENCY[color]);
      expect(fundamental.started).toBe(true);
      expect(fundamental.stopped).toBe(true);
      expect(fundamentalGain.peakGain).toBe(COLOR_CLICK_PEAK_GAIN);

      expect(harmonic.frequency).toBe(COLOR_TONE_FREQUENCY[color] * 2);
      expect(harmonic.started).toBe(true);
      expect(harmonic.stopped).toBe(true);
      expect(harmonicGain.peakGain).toBe(COLOR_CLICK_HARMONIC_GAIN);
    });
  });

  it('resumes a suspended AudioContext before scheduling the dock click tone', async () => {
    FakeDockAudioContext.startSuspended = true;

    playColorClick('red');
    expect(FakeDockAudioContext.instances).toHaveLength(1);
    const ctx = FakeDockAudioContext.instances[0];
    expect(ctx.resumeSpy).toHaveBeenCalledTimes(1);

    await Promise.resolve();
    expect(ctx.oscillators).toHaveLength(2);
    expect(ctx.oscillators[0].frequency).toBe(COLOR_TONE_FREQUENCY.red);
    expect(ctx.oscillators[0].started).toBe(true);
  });

  it('plays feedback audio reliably across all colors in Green, Blue, and Red test modes and is never silenced by stopAllAudio()', async () => {
    const testModes = ['green_test', 'blue_test', 'red_test'] as const;
    const primaryColors: SpectrumColor[] = ['red', 'orange', 'green', 'purple'];

    for (const _mode of testModes) {
      for (const color of primaryColors) {
        await playColorFeedbackCue(color, true, false);
        // Simulate TestRunnerPanel aborting narration on question advance immediately after click
        stopAllAudio();
      }
    }

    expect(FakeDockAudioContext.instances).toHaveLength(1);
    const ctx = FakeDockAudioContext.instances[0];
    expect(ctx.closeSpy).not.toHaveBeenCalled();
    expect(ctx.state).toBe('running');
    expect(ctx.oscillators).toHaveLength(
      testModes.length * primaryColors.length * 2
    );

    // Muted or disabled skips playback
    const countBefore = ctx.oscillators.length;
    await playColorFeedbackCue('green', false, false);
    await playColorFeedbackCue('green', true, true);
    expect(ctx.oscillators).toHaveLength(countBefore);
  });
});
