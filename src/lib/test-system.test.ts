import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActiveLiveSession } from '../components/LiveObserveBoard';
import {
  ADMIN_MODULE_PERMISSIONS,
  DEFAULT_TEACHER_MODULE_PERMISSIONS,
  NarrationConfigRecord,
  ObserveSession,
  TestItem,
  TestRunnerOptions,
  UserAccount,
} from '../types/scoring';
import {
  buildRedHintsSsml,
  buildPreviewTestPackage,
  BLUE_SPEED_DEFAULT,
  BLUE_SPEED_MAX,
  BLUE_SPEED_PRESETS,
  clampAudioRate,
  DEFAULT_UNLOCKED_SETS,
  getDefaultPlaybackSpeed,
  getPreviewTestItems,
  getTestLevelSpec,
  GREEN_RED_SPEED_DEFAULT,
  GREEN_RED_SPEED_PRESETS,
  hasAnyTestModuleAccess,
  hasModuleAccess,
  isTestSetLocked,
  TEST_LEVELS_24,
} from './test-catalog-preview';
import {
  isObserveAnalysisSession,
  isTestResultSession,
  partitionSessionsByScope,
} from './session-scope';
import {
  AUDIO_INTRO_PART_SPECS,
  DIMENSION_INTRO_SPECS,
  getDimensionIntroSpec,
  getPartIntroForLevel,
  getPartIntroSpec,
  playDimensionIntroMockup,
  playPartIntroAudio,
  stopDimensionIntroMockup,
} from './dimension-intro-audio';
import {
  formatPlacementLabel,
  getRedHintPlacements,
  RED_PLACEMENT_MATRIX_24,
} from './red-placement-matrix';
import { getRedHintPlacements as getIngestRedHintPlacements } from '../../scripts/ingest-test-packages.mjs';
import {
  DEFAULT_NARRATION_TEMPLATES,
  isNarrationStale,
  resolveNarrationCue,
  sha256Hex,
} from './narration-resolver';
import { applyPrimaryScoreTransition } from './live-save';

const mockSupabaseFrom = vi.fn();
const mockSupabaseRpc = vi.fn();
const mockGetSession = vi.fn();
const mockGetUser = vi.fn();
const mockSetSession = vi.fn();
const mockSignOut = vi.fn();
const mockChannelSend = vi.fn();
const mockChannelSubscribe = vi.fn();
const mockChannelOn = vi.fn();
const mockChannel = vi.fn();
const mockRemoveChannel = vi.fn();

vi.mock('./supabase', () => ({
  supabaseUrl: 'https://example.supabase.co',
  supabaseAnonKey: 'test-anon-key',
  supabase: {
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
    rpc: (...args: unknown[]) => mockSupabaseRpc(...args),
    channel: (...args: unknown[]) => mockChannel(...args),
    removeChannel: (...args: unknown[]) => mockRemoveChannel(...args),
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      refreshSession: vi.fn(),
      getUser: (...args: unknown[]) => mockGetUser(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
      setSession: (...args: unknown[]) => mockSetSession(...args),
    },
  },
}));

const mockPlayColorClick = vi.fn();

vi.mock('./color-audio', async () => {
  const actual = await vi.importActual<typeof import('./color-audio')>(
    './color-audio'
  );
  return {
    ...actual,
    playColorClick: (...args: unknown[]) => mockPlayColorClick(...args),
  };
});

import {
  isAuthInvalidError,
  normalizeModulePermissions,
  PREVIEW_TEACHER_PERMS_KEY,
  SupabaseDataStore,
} from './data-store';
import {
  buildRedSecondaryPayload,
  createRedScreenShareUrl,
  RedScreenSyncBridge,
} from './red-sync';
import {
  playAudioUrl,
  playColorFeedbackCue,
  playTestItemSequence,
} from './test-audio-runner';

function makeAccount(overrides?: Partial<UserAccount>): UserAccount {
  return {
    id: 'user-1',
    username: 'teacher1',
    name: 'Teacher One',
    role: 'teacher',
    status: 'active',
    createdAt: '2026-12-14T00:00:00.000Z',
    modulePermissions: { ...DEFAULT_TEACHER_MODULE_PERMISSIONS },
    ...overrides,
  };
}

describe('module permissions & gating', () => {
  it('defaults teacher permissions to false/false/false and admin to true/true/true', () => {
    expect(DEFAULT_TEACHER_MODULE_PERMISSIONS).toEqual({
      green_test: false,
      red_test: false,
      blue_test: false,
    });
    expect(ADMIN_MODULE_PERMISSIONS).toEqual({
      green_test: true,
      red_test: true,
      blue_test: true,
    });
    expect(normalizeModulePermissions('admin', { green_test: false })).toEqual({
      green_test: true,
      red_test: true,
      blue_test: true,
    });
    expect(normalizeModulePermissions('teacher', { red_test: true })).toEqual({
      green_test: false,
      red_test: true,
      blue_test: false,
    });
  });

  it('enforces hasModuleAccess for active admin, active teacher, inactive users, and null', () => {
    const activeAdmin = makeAccount({
      role: 'admin',
      modulePermissions: {
        green_test: false,
        red_test: false,
        blue_test: false,
      },
    });
    const inactiveAdmin = makeAccount({
      role: 'admin',
      status: 'inactive',
      modulePermissions: { ...ADMIN_MODULE_PERMISSIONS },
    });
    const partialTeacher = makeAccount({
      role: 'teacher',
      modulePermissions: {
        green_test: true,
        red_test: false,
        blue_test: true,
      },
    });
    const inactiveTeacher = makeAccount({
      role: 'teacher',
      status: 'inactive',
      modulePermissions: {
        green_test: true,
        red_test: true,
        blue_test: true,
      },
    });

    expect(hasModuleAccess(null, 'green_test')).toBe(false);
    expect(hasModuleAccess(undefined, 'red_test')).toBe(false);

    expect(hasModuleAccess(activeAdmin, 'green_test')).toBe(true);
    expect(hasModuleAccess(activeAdmin, 'red_test')).toBe(true);
    expect(hasModuleAccess(activeAdmin, 'blue_test')).toBe(true);
    expect(hasModuleAccess(inactiveAdmin, 'green_test')).toBe(false);

    expect(hasModuleAccess(partialTeacher, 'green_test')).toBe(true);
    expect(hasModuleAccess(partialTeacher, 'red_test')).toBe(false);
    expect(hasModuleAccess(partialTeacher, 'blue_test')).toBe(true);
    expect(hasModuleAccess(inactiveTeacher, 'green_test')).toBe(false);
  });
});

describe('24-Level matrix & preview catalog invariants', () => {
  it('defines all 24 canonical levels with M1-4 en, M5-8 vi, and CVR->Red hint count parity', () => {
    expect(TEST_LEVELS_24).toHaveLength(24);
    for (let i = 0; i < 24; i++) {
      const spec = TEST_LEVELS_24[i];
      expect(spec.level).toBe(i + 1);
      expect(spec.mode).toBe(Math.floor(i / 3) + 1);
      expect(spec.language).toBe(spec.mode <= 4 ? 'en' : 'vi');

      const expectedHints =
        spec.cvrOhm === 1
          ? 1
          : spec.cvrOhm === 3
            ? 2
            : spec.cvrOhm === 5
              ? 3
              : 4;
      expect(spec.redHintCount).toBe(expectedHints);
      expect(spec.blueSpeedDefault).toBe(1.5);
      expect(spec.blueSpeedMax).toBe(3.0);
    }
  });

  it('clamps audio playback rate cleanly with 1.5x default and 3.0x max', () => {
    expect(BLUE_SPEED_DEFAULT).toBe(1.5);
    expect(BLUE_SPEED_MAX).toBe(3.0);
    expect([...BLUE_SPEED_PRESETS]).toEqual([1.0, 1.25, 1.5, 2.0, 2.5, 3.0]);

    expect(clampAudioRate(Number.NaN)).toBe(1.5);
    expect(clampAudioRate(Number.POSITIVE_INFINITY)).toBe(1.5);
    expect(clampAudioRate(Number.NEGATIVE_INFINITY)).toBe(1.5);
    expect(clampAudioRate(-5)).toBe(0.5);
    expect(clampAudioRate(0)).toBe(0.5);
    expect(clampAudioRate(0.2)).toBe(0.5);
    expect(clampAudioRate(0.49)).toBe(0.5);
    expect(clampAudioRate(1.25)).toBe(1.25);
    expect(clampAudioRate(3.0)).toBe(3.0);
    expect(clampAudioRate(3.01)).toBe(3.0);
    expect(clampAudioRate(4.5)).toBe(3.0);
    expect(clampAudioRate(10)).toBe(3.0);
  });

  it('derives Blue preview items 1:1 from Green in the same Set across all 24 levels (216 total items)', () => {
    let totalItems = 0;
    for (const setId of ['Set 1', 'Set 2', 'Set 3'] as const) {
      for (let level = 1; level <= 24; level++) {
        const green = getPreviewTestItems('green_test', setId, level);
        const blue = getPreviewTestItems('blue_test', setId, level);
        const red = getPreviewTestItems('red_test', setId, level);
        expect(green).toHaveLength(1);
        expect(blue).toHaveLength(1);
        expect(red).toHaveLength(1);
        totalItems += green.length + blue.length + red.length;

        expect(green[0].promptLanguage).toBe(level <= 12 ? 'en' : 'vi');
        expect(green[0].sentenceEn).toBeTruthy();
        expect(green[0].sentenceVi).toBeTruthy();

        expect(blue[0].sourceGreenItemUid).toBe(green[0].itemUid);
        expect(blue[0].sentenceEn).toBe(green[0].sentenceEn);
        expect(blue[0].sentenceVi).toBe(green[0].sentenceVi);
        expect(blue[0].promptTextForTts).toBe(green[0].promptTextForTts);
        expect(blue[0].promptLanguage).toBe(green[0].promptLanguage);
      }
    }
    expect(totalItems).toBe(216);
    expect(getPreviewTestItems('green_test', 'Set 1', 1)[0].itemUid).toBe('S1-GRN-01');
    expect(getPreviewTestItems('blue_test', 'Set 1', 1)[0].itemUid).toBe('S1-BLU-01');
    expect(getPreviewTestItems('red_test', 'Set 1', 1)[0].itemUid).toBe('S1-RED-01');
  });

  it('builds Red preview hints with exact CVR counts, clean Hint 2 spoken text, separate detail, and 1.0s SSML breaks', () => {
    const l1Red = getPreviewTestItems('red_test', 'Set 1', 1);
    expect(l1Red).toHaveLength(1);
    expect(l1Red[0].hintCount).toBe(1);
    expect(l1Red[0].hints).toHaveLength(1);
    expect(l1Red[0].pauseBetweenHintsSec).toBe(0);
    expect(buildRedHintsSsml(l1Red[0].hints!)).not.toContain('<break');

    const l10Red = getPreviewTestItems('red_test', 'Set 2', 10);
    expect(l10Red).toHaveLength(1);
    expect(l10Red[0].hintCount).toBe(4);
    expect(l10Red[0].hints).toHaveLength(4);
    expect(l10Red[0].pauseBetweenHintsSec).toBe(1.0);

    const hint2 = l10Red[0].hints![1];
    expect(hint2.slot).toBe(2);
    expect(hint2.detail).toMatch(/^(Noun|Verb|Adjective|Adverb)$/);
    expect(hint2.text).not.toMatch(/^(Noun|Verb|Adjective|Adverb)\s*:/i);

    const ssml = buildRedHintsSsml(l10Red[0].hints!, 1.0);
    expect(ssml.startsWith('<speak>')).toBe(true);
    expect(ssml.endsWith('</speak>')).toBe(true);
    expect(ssml.match(/<break time="1000ms"\/>/g)).toHaveLength(3);
    expect(ssml).not.toContain(`${hint2.detail}:`);
  });

  it('marks preview packages with isPreviewFallback=true', () => {
    const pkg = buildPreviewTestPackage('green_test', 'Set 1');
    expect(pkg.isPreviewFallback).toBe(true);
    expect(pkg.setId).toBe('Set 1');
    expect(pkg.moduleKey).toBe('green_test');
  });
});

describe('two-tier narration resolver & stale detection', () => {
  const makeConfig = (
    overrides: Partial<NarrationConfigRecord>
  ): NarrationConfigRecord => ({
    id: 'nc-1',
    scope: 'package',
    packageId: 'pkg-1',
    targetType: 'test_intro',
    levelOrModeKey: null,
    enabled: true,
    audioSourceMode: 'tts',
    customTextEn: 'Package EN',
    customTextVi: 'Package VI',
    textSha256En: 'hash-en',
    assetSha256En: 'hash-en',
    textSha256Vi: 'hash-vi',
    assetSha256Vi: 'hash-vi',
    audioUrlEn: 'https://cdn.example/pkg-en.mp3',
    audioUrlVi: 'https://cdn.example/pkg-vi.mp3',
    ...overrides,
  });

  it('never marks custom_upload as stale and detects tts hash mismatches', () => {
    expect(
      isNarrationStale(
        {
          audioSourceMode: 'custom_upload',
          customTextEn: 'Edited text without TTS regen',
          customTextVi: 'Văn bản đã sửa',
          textSha256En: 'new-hash',
          assetSha256En: null,
          textSha256Vi: 'new-vi-hash',
          assetSha256Vi: 'old-vi-hash',
        },
        'en'
      )
    ).toBe(false);

    expect(
      isNarrationStale(
        {
          audioSourceMode: 'tts',
          customTextEn: 'Hello',
          customTextVi: '',
          textSha256En: 'hash-a',
          assetSha256En: 'hash-b',
          textSha256Vi: null,
          assetSha256Vi: null,
        },
        'en'
      )
    ).toBe(true);

    expect(
      isNarrationStale(
        {
          audioSourceMode: 'tts',
          customTextEn: 'Hello',
          customTextVi: '',
          textSha256En: 'hash-a',
          assetSha256En: 'hash-a',
          textSha256Vi: null,
          assetSha256Vi: null,
        },
        'en'
      )
    ).toBe(false);
  });

  it('resolves session -> package -> default and level -> mode for session_intro with en/vi language split', () => {
    const packageConfigs: NarrationConfigRecord[] = [
      makeConfig({ targetType: 'test_intro', enabled: true }),
      makeConfig({
        id: 'nc-mode2',
        targetType: 'session_intro',
        levelOrModeKey: 'mode_2',
        customTextEn: 'Package Mode 2',
      }),
      makeConfig({
        id: 'nc-lvl5',
        targetType: 'session_intro',
        levelOrModeKey: 'level_5',
        customTextEn: 'Package Level 5',
      }),
    ];

    const sessionOverrides: NarrationConfigRecord[] = [
      makeConfig({
        id: 'so-intro',
        scope: 'session',
        sessionId: 'ses-1',
        targetType: 'test_intro',
        enabled: false,
        customTextEn: 'Session Override Off',
      }),
      makeConfig({
        id: 'so-mode2',
        scope: 'session',
        sessionId: 'ses-1',
        targetType: 'session_intro',
        levelOrModeKey: 'mode_2',
        audioSourceMode: 'custom_upload',
        customTextEn: 'Session Mode 2 Upload',
        audioUrlEn: 'https://cdn.example/custom-mode2.mp3',
        assetSha256En: null,
      }),
    ];

    // test_intro overridden and disabled at session scope
    const introCue = resolveNarrationCue({
      targetType: 'test_intro',
      mode: 1,
      level: 1,
      packageConfigs,
      sessionOverrides,
    });
    expect(introCue.sourceScope).toBe('session');
    expect(introCue.shouldPlay).toBe(false);
    expect(introCue.language).toBe('en');

    // session_intro: session mode_2 beats package level_5
    const sessionModeCue = resolveNarrationCue({
      targetType: 'session_intro',
      mode: 2,
      level: 5,
      packageConfigs,
      sessionOverrides,
    });
    expect(sessionModeCue.sourceScope).toBe('session');
    expect(sessionModeCue.audioSourceMode).toBe('custom_upload');
    expect(sessionModeCue.audioUrl).toBe('https://cdn.example/custom-mode2.mp3');
    expect(sessionModeCue.isStale).toBe(false);

    // session_intro without session override falls back to package level -> package mode
    const pkgLevelCue = resolveNarrationCue({
      targetType: 'session_intro',
      mode: 2,
      level: 5,
      packageConfigs,
      sessionOverrides: [],
    });
    expect(pkgLevelCue.sourceScope).toBe('package');
    expect(pkgLevelCue.text).toBe('Package Level 5');

    // test_endtro falls back to default VI for mode >= 5
    const defaultEndtroVi = resolveNarrationCue({
      targetType: 'test_endtro',
      mode: 6,
      level: 16,
      packageConfigs,
      sessionOverrides,
    });
    expect(defaultEndtroVi.sourceScope).toBe('default');
    expect(defaultEndtroVi.language).toBe('vi');
    expect(defaultEndtroVi.shouldPlay).toBe(true);
    expect(defaultEndtroVi.text).toBe(DEFAULT_NARRATION_TEMPLATES.test_endtro.vi);

    // session level_1 override beats session mode_1 override, can disable package enabled,
    // and custom_upload with changed customTextEn never sets isStale=true
    const lvl1VsMode1Cue = resolveNarrationCue({
      targetType: 'session_intro',
      mode: 1,
      level: 1,
      packageConfigs: [
        makeConfig({
          id: 'pkg-lvl1',
          targetType: 'session_intro',
          levelOrModeKey: 'level_1',
          enabled: true,
          customTextEn: 'Package Level 1',
        }),
      ],
      sessionOverrides: [
        makeConfig({
          id: 'ses-mode1',
          scope: 'session',
          sessionId: 'ses-1',
          targetType: 'session_intro',
          levelOrModeKey: 'mode_1',
          enabled: true,
          customTextEn: 'Session Mode 1',
        }),
        makeConfig({
          id: 'ses-lvl1',
          scope: 'session',
          sessionId: 'ses-1',
          targetType: 'session_intro',
          levelOrModeKey: 'level_1',
          enabled: false,
          audioSourceMode: 'custom_upload',
          customTextEn: 'Edited custom upload text after upload',
          textSha256En: 'new-text-hash',
          assetSha256En: 'old-asset-hash',
          audioUrlEn: 'https://cdn.example/custom-lvl1.mp3',
        }),
      ],
    });
    expect(lvl1VsMode1Cue.sourceScope).toBe('session');
    expect(lvl1VsMode1Cue.shouldPlay).toBe(false);
    expect(lvl1VsMode1Cue.text).toBe('Edited custom upload text after upload');
    expect(lvl1VsMode1Cue.isStale).toBe(false);
  });

  it('computes deterministic sha256Hex', async () => {
    const h1 = await sha256Hex('Welcome to Chunks');
    const h2 = await sha256Hex('Welcome to Chunks');
    const h3 = await sha256Hex('Different');
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });
});

describe('Red secondary screen payload & sync bridge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockSupabaseFrom.mockReset();
    mockSupabaseRpc.mockReset();
    mockGetSession.mockReset();
    mockChannelSend.mockReset().mockResolvedValue('ok');
    mockChannelSubscribe.mockReset();
    mockChannelOn.mockReset();
    mockChannel.mockReset().mockImplementation(() => {
      const ch = {
        on: (...args: unknown[]) => {
          mockChannelOn(...args);
          return ch;
        },
        subscribe: () => {
          mockChannelSubscribe();
          return ch;
        },
        send: (...args: unknown[]) => mockChannelSend(...args),
      };
      return ch;
    });
    mockRemoveChannel.mockReset().mockResolvedValue('ok');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('strips translations, sentences, and teacher scores from RedSecondaryScreenPayload', () => {
    const redItem: TestItem = {
      ...getPreviewTestItems('red_test', 'Set 1', 10)[0],
      sentenceEn: 'SECRET ANSWER EN',
      sentenceVi: 'SECRET ANSWER VI',
    };

    const payload = buildRedSecondaryPayload({
      runId: 'run-123',
      item: redItem,
      currentItemIndex: 1,
      status: 'active',
    });

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('SECRET ANSWER');
    expect(serialized).not.toContain('translation');
    expect(serialized).not.toContain('effectiveColor');
    expect(payload.hintCount).toBe(4);
    expect(payload.activeHints).toHaveLength(4);
    expect(payload.activeHints[1].detail).toBeTruthy();

    expect(
      createRedScreenShareUrl('https://app.example.com/', 'run-123', 'tok_abc')
    ).toBe('https://app.example.com/shared/red/run-123?token=tok_abc');
  });

  it('publishes sync state to DB + scoped Realtime ping and subscribes via immediate RPC + 1000ms poll', async () => {
    const upserts: unknown[] = [];
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'teacher-1' } } },
    });
    mockSupabaseFrom.mockImplementation((table: string) => {
      expect(table).toBe('test_run_sync_state');
      return {
        upsert: vi.fn(async (row: unknown) => {
          upserts.push(row);
          return { error: null };
        }),
      };
    });

    const bridge = new RedScreenSyncBridge();
    const item = getPreviewTestItems('red_test', 'Set 1', 4)[0];
    const payload = buildRedSecondaryPayload({
      runId: 'run-uuid-1',
      item,
      currentItemIndex: 0,
      status: 'active',
    });

    await bridge.publishState(payload, 'share-token-0123456789abcdef');
    expect(upserts).toHaveLength(1);
    expect(mockChannel).toHaveBeenCalledWith(
      'red-screen:run-uuid-1:share-token-0123456789abcdef'
    );
    expect(mockChannelSend).toHaveBeenCalledWith({
      type: 'broadcast',
      event: 'sync_ping',
      payload: { updatedAt: payload.updatedAt },
    });

    mockSupabaseRpc.mockResolvedValue({
      data: [
        {
          run_id: 'run-uuid-1',
          level: 4,
          mode: 2,
          current_item_index: 1,
          hint_count: 2,
          active_hints_json: payload.activeHints,
          status: 'active',
          updated_at: '2026-12-14T11:00:00.000Z',
        },
      ],
      error: null,
    });

    const received: unknown[] = [];
    const unsubscribe = bridge.subscribe(
      'run-uuid-1',
      'share-token-0123456789abcdef',
      (state) => received.push(state)
    );

    await vi.advanceTimersByTimeAsync(10);
    expect(mockSupabaseRpc).toHaveBeenCalledTimes(1);
    expect(received).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(mockSupabaseRpc).toHaveBeenCalledTimes(2);

    unsubscribe();
    await vi.advanceTimersByTimeAsync(2000);
    expect(mockSupabaseRpc).toHaveBeenCalledTimes(2);
  });
});

describe('test audio runner', () => {
  const originalAudio = globalThis.Audio;

  beforeEach(() => {
    mockPlayColorClick.mockReset();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'Audio', {
      value: originalAudio,
      configurable: true,
    });
  });

  it('emits manual-read-direct when audioUrl is missing', async () => {
    const item = getPreviewTestItems('green_test', 'Set 1', 1)[0];
    const phases: string[] = [];
    const options: TestRunnerOptions = {
      includeNumberPrefix: true,
      playColorFeedback: true,
      autoAdvance: true,
      playbackSpeed: 1.0,
    };

    const res = await playTestItemSequence({
      item,
      itemOrder: 1,
      options,
      audioMuted: false,
      onPhase: (p) => phases.push(p),
    });

    expect(res).toEqual({ mode: 'manual-read-direct' });
    expect(phases).toEqual(['manual-read-direct']);
  });

  it('plays prefix -> item with clamped Blue playbackRate and supports AbortSignal cancellation', async () => {
    const createdAudios: Array<{ src: string; playbackRate: number; paused: boolean }> = [];

    class FakeAudio {
      src: string;
      playbackRate = 1;
      currentTime = 0;
      paused = false;
      private listeners = new Map<string, Array<() => void>>();

      constructor(src: string) {
        this.src = src;
        createdAudios.push(this);
      }

      addEventListener(type: string, cb: () => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }

      removeEventListener(type: string, cb: () => void) {
        const list = this.listeners.get(type) ?? [];
        this.listeners.set(
          type,
          list.filter((fn) => fn !== cb)
        );
      }

      pause() {
        this.paused = true;
      }

      play() {
        setTimeout(() => {
          for (const cb of this.listeners.get('ended') ?? []) cb();
        }, 0);
        return Promise.resolve();
      }
    }

    Object.defineProperty(globalThis, 'Audio', {
      value: FakeAudio,
      configurable: true,
    });

    const blueItem: TestItem = {
      ...getPreviewTestItems('blue_test', 'Set 1', 3)[0],
      audioUrl: 'https://cdn.example/blue-q1.mp3',
    };
    const phases: string[] = [];

    const res = await playTestItemSequence({
      item: blueItem,
      itemOrder: 2,
      options: {
        includeNumberPrefix: true,
        playColorFeedback: true,
        autoAdvance: true,
        playbackSpeed: 4.2, // exceeds 3.0x -> clamped to 3.0
      },
      audioMuted: false,
      onPhase: (p) => phases.push(p),
    });

    expect(res).toEqual({ mode: 'audio' });
    expect(phases).toEqual(['prefix', 'item']);
    expect(createdAudios).toHaveLength(2);
    expect(createdAudios[0].src).toBe('/audio/number_2.wav');
    expect(createdAudios[0].playbackRate).toBe(1.0);
    expect(createdAudios[1].src).toBe('https://cdn.example/blue-q1.mp3');
    expect(createdAudios[1].playbackRate).toBe(3.0);

    // AbortSignal cancels pre-aborted playback cleanly
    const controller = new AbortController();
    controller.abort();
    const aborted = await playAudioUrl('https://cdn.example/blue-q1.mp3', {
      signal: controller.signal,
    });
    expect(aborted).toBe('aborted');
  });

  it('gates playColorFeedbackCue on enabled and !audioMuted', async () => {
    await playColorFeedbackCue('purple', false, false);
    await playColorFeedbackCue('purple', true, true);
    expect(mockPlayColorClick).not.toHaveBeenCalled();

    await playColorFeedbackCue('indigo', true, false);
    expect(mockPlayColorClick).toHaveBeenCalledTimes(1);
    expect(mockPlayColorClick).toHaveBeenCalledWith('indigo');
  });
});

describe('SupabaseDataStore test system extensions & preview FK safety', () => {
  const originalNavigator = globalThis.navigator;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockSupabaseFrom.mockReset();
    mockGetSession.mockReset();
    mockGetUser.mockReset();
    mockSetSession.mockReset();
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
    globalThis.fetch = originalFetch;
  });

  it('normalizes legacy signIn profile omitting modulePermissions', async () => {
    mockSetSession.mockResolvedValue({ error: null });
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          session: { accessToken: 'at', refreshToken: 'rt' },
          profile: {
            id: 't-1',
            username: 'teacher1',
            name: 'Teacher One',
            role: 'teacher',
            status: 'active',
            createdAt: '2026-12-14T00:00:00.000Z',
          },
        }),
        { status: 200 }
      )
    ) as typeof fetch;

    const store = new SupabaseDataStore();
    const user = await store.signIn('teacher1', 'secret123');
    expect(user.modulePermissions).toEqual(DEFAULT_TEACHER_MODULE_PERMISSIONS);

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          session: { accessToken: 'at-admin', refreshToken: 'rt-admin' },
          profile: {
            id: 'a-1',
            username: 'admin1',
            name: 'Admin One',
            role: 'admin',
            status: 'active',
            createdAt: '2026-12-14T00:00:00.000Z',
          },
        }),
        { status: 200 }
      )
    ) as typeof fetch;

    const adminUser = await store.signIn('admin1', 'secret123');
    expect(adminUser.modulePermissions).toEqual(ADMIN_MODULE_PERMISSIONS);
  });

  it('propagates testItemId via applyPrimaryScoreTransition and omits preview package_id/test_item_id on Supabase writes', async () => {
    const liveSession: ActiveLiveSession = {
      id: 'ses-preview-test',
      teacherId: 'teacher-1',
      title: 'Green Test Level 1',
      studentIds: ['stu-1'],
      startedAt: '2026-12-14T10:00:00.000Z',
      attempts: [],
      activeStudentIndex: 0,
      currentQuestionByStudent: { 'stu-1': 1 },
      maxQuestionByStudent: { 'stu-1': 1 },
    };

    const transition = applyPrimaryScoreTransition(
      liveSession,
      'stu-1',
      'purple',
      {
        nowIso: '2026-12-14T10:00:05.000Z',
        generateId: () => 'att-preview-1',
        testItemId: 'preview-item-s1-grn-l01-001',
      }
    );
    expect(transition.attempt.testItemId).toBe('preview-item-s1-grn-l01-001');

    const sessionPayloads: Array<Record<string, unknown>> = [];
    const attemptPayloads: Array<Record<string, unknown>> = [];

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'scoring_sessions') {
        return {
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            sessionPayloads.push(payload);
            return { error: null };
          }),
        };
      }
      if (table === 'scoring_attempts') {
        return {
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            attemptPayloads.push(payload);
            return { error: null };
          }),
          delete: vi.fn(() => {
            const chain = {
              eq: vi.fn(() => chain),
              then: (resolve: (val: { error: null }) => void) =>
                Promise.resolve({ error: null }).then(resolve),
            };
            return chain;
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const store = new SupabaseDataStore();
    const previewSessionMeta: Omit<ObserveSession, 'attempts'> = {
      id: 'ses-preview-test',
      teacherId: 'teacher-1',
      title: 'Green Test Level 1',
      studentIds: ['stu-1'],
      startedAt: '2026-12-14T10:00:00.000Z',
      finishedAt: '2026-12-14T10:01:00.000Z',
      moduleKey: 'green_test',
      setId: 'Set 1',
      packageId: 'preview-pkg-set-1-green_test',
      testLevel: 1,
      playbackSpeed: 1.0,
      isPreviewFallback: true,
    };

    await store.saveLiveAttempt(previewSessionMeta, transition.attempt);
    expect(sessionPayloads[0]).toMatchObject({
      module_key: 'green_test',
      set_id: 'Set 1',
      test_level: 1,
      playback_speed: 1.0,
    });
    expect(sessionPayloads[0]).not.toHaveProperty('package_id');
    expect(attemptPayloads[0]).not.toHaveProperty('test_item_id');

    // Persisted non-preview test session DOES include package_id and test_item_id
    const persistedMeta: Omit<ObserveSession, 'attempts'> = {
      ...previewSessionMeta,
      id: 'ses-real-test',
      packageId: '11111111-1111-4111-8111-111111111111',
      isPreviewFallback: false,
    };
    await store.saveSession({
      ...persistedMeta,
      attempts: [
        {
          ...transition.attempt,
          sessionId: 'ses-real-test',
          testItemId: '22222222-2222-4222-8222-222222222222',
        },
      ],
    });
    expect(sessionPayloads[1].package_id).toBe(
      '11111111-1111-4111-8111-111111111111'
    );
    const savedRows = attemptPayloads[1] as unknown as Array<
      Record<string, unknown>
    >;
    expect(savedRows[0].test_item_id).toBe(
      '22222222-2222-4222-8222-222222222222'
    );
  });

  it('falls back to preview catalog & local preview narration storage when DB catalog is empty', async () => {
    const emptyChain = {
      select: vi.fn(() => emptyChain),
      eq: vi.fn(() => emptyChain),
      order: vi.fn(() => emptyChain),
      then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    };
    mockSupabaseFrom.mockImplementation(() => emptyChain);

    const store = new SupabaseDataStore();
    const pkgs = await store.listTestPackages('red_test');
    expect(pkgs).toHaveLength(3);
    expect(pkgs.every((p) => p.isPreviewFallback)).toBe(true);

    const { items, isPreviewFallback } = await store.listTestItems(
      'red_test',
      'Set 1',
      4
    );
    expect(isPreviewFallback).toBe(true);
    expect(items).toHaveLength(1);

    const uploaded = await store.uploadCustomNarrationAudio({
      fileName: 'intro.mp3',
      mimeType: 'audio/mpeg',
      base64Data: 'AAAA',
      language: 'en',
      assetKey: 'intro-en',
      isPreviewFallback: true,
    });
    expect(uploaded.sourceMode).toBe('custom_upload');
    expect(uploaded.publicUrl.startsWith('data:audio/mpeg;base64,')).toBe(true);

    await store.upsertNarrationConfig({
      packageId: pkgs[0].id,
      targetType: 'test_intro',
      levelOrModeKey: null,
      enabled: true,
      audioSourceMode: 'custom_upload',
      customTextEn: 'Custom preview intro',
      customTextVi: 'Lời chào thử nghiệm',
      audioAssetIdEn: uploaded.id,
      audioUrlEn: uploaded.publicUrl,
    });

    const configs = await store.listNarrationConfigs(pkgs[0].id);
    expect(configs).toHaveLength(1);
    expect(configs[0].audioUrlEn).toBe(uploaded.publicUrl);
    expect(isNarrationStale(configs[0], 'en')).toBe(false);
  });

  it('falls back to legacy scoring_sessions and scoring_attempts columns when DB migrations are not yet applied', async () => {
    const sessionSelectCalls: string[] = [];
    const attemptSelectCalls: string[] = [];
    const sessionUpserts: Array<Record<string, unknown>> = [];
    const attemptUpserts: Array<Record<string, unknown>> = [];

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'scoring_sessions') {
        return {
          select: vi.fn((cols: string) => {
            sessionSelectCalls.push(cols);
            const hasExtended = cols.includes('module_key');
            const chain = {
              eq: vi.fn(() => chain),
              order: vi.fn(() => chain),
              range: vi.fn(async () =>
                hasExtended
                  ? {
                      data: null,
                      error: {
                        code: '42703',
                        message:
                          'column scoring_sessions.module_key does not exist',
                      },
                    }
                  : {
                      data: [
                        {
                          id: 'ses-legacy-1',
                          teacher_id: 'teacher-1',
                          title: 'Legacy Session',
                          student_ids: ['stu-1'],
                          started_at: '2026-12-10T00:00:00Z',
                          finished_at: '2026-12-10T00:10:00Z',
                        },
                      ],
                      error: null,
                    }
              ),
            };
            return chain;
          }),
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            sessionUpserts.push(payload);
            if ('module_key' in payload) {
              return {
                error: {
                  code: 'PGRST204',
                  message:
                    "Could not find the 'module_key' column of 'scoring_sessions' in the schema cache",
                },
              };
            }
            return { error: null };
          }),
        };
      }
      if (table === 'scoring_attempts') {
        return {
          select: vi.fn((cols: string) => {
            attemptSelectCalls.push(cols);
            const hasExtended = cols.includes('test_item_id');
            const chain = {
              eq: vi.fn(() => chain),
              order: vi.fn(() => chain),
              range: vi.fn(async () =>
                hasExtended
                  ? {
                      data: null,
                      error: {
                        code: '42703',
                        message:
                          'column scoring_attempts.test_item_id does not exist',
                      },
                    }
                  : {
                      data: [
                        {
                          id: 'att-legacy-1',
                          session_id: 'ses-legacy-1',
                          teacher_id: 'teacher-1',
                          student_id: 'stu-1',
                          question_number: 1,
                          status: 'finalized',
                          entered_probe_flow: false,
                          probe_event_count: 0,
                          effective_color: 'green',
                          timestamp: '2026-12-10T00:01:00Z',
                        },
                      ],
                      error: null,
                    }
              ),
            };
            return chain;
          }),
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            attemptUpserts.push(payload);
            if ('test_item_id' in payload) {
              return {
                error: {
                  code: '42703',
                  message:
                    'column scoring_attempts.test_item_id does not exist',
                },
              };
            }
            return { error: null };
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const store = new SupabaseDataStore();
    const sessions = await store.listSessions('teacher-1');
    expect(sessions).toHaveLength(1);
    expect(sessions[0].id).toBe('ses-legacy-1');
    expect(sessions[0].attempts).toHaveLength(1);
    expect(sessionSelectCalls).toHaveLength(2);
    expect(attemptSelectCalls).toHaveLength(2);

    // Subsequent writes reuse the cached legacy fallback without failing
    await store.saveLiveAttempt(
      {
        id: 'ses-preview-2',
        teacherId: 'teacher-1',
        title: 'Green Test Preview',
        studentIds: ['stu-1'],
        startedAt: '2026-12-14T00:00:00Z',
        finishedAt: '2026-12-14T00:05:00Z',
        moduleKey: 'green_test',
        setId: 'Set 1',
        testLevel: 1,
      },
      {
        id: 'att-preview-2',
        sessionId: 'ses-preview-2',
        studentId: 'stu-1',
        questionNumber: 1,
        status: 'finalized',
        enteredProbeFlow: false,
        probeEventCount: 0,
        effectiveColor: 'green',
        timestamp: '2026-12-14T00:01:00Z',
        testItemId: '22222222-2222-4222-8222-222222222222',
      }
    );
    expect(sessionUpserts).toHaveLength(1);
    expect(sessionUpserts[0]).not.toHaveProperty('module_key');
    expect(attemptUpserts).toHaveLength(1);
    expect(attemptUpserts[0]).not.toHaveProperty('test_item_id');
  });

  it('falls back to localStorage preview overrides when updateModulePermissions fails on unmigrated backend (not 401/403)', async () => {
    const storeMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
      clear: () => {
        storeMap.clear();
      },
    });

    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'valid-token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
      error: null,
    });

    const teacherProfile = {
      id: 'teacher-preview-1',
      username: 'teacher.preview',
      display_name: 'Preview Teacher',
      role: 'teacher',
      status: 'active',
      created_at: '2026-12-14T00:00:00Z',
    };

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: teacherProfile,
                error: null,
              })),
            })),
            order: vi.fn(async () => ({
              data: [teacherProfile],
              error: null,
            })),
          })),
        };
      }
      if (table === 'teacher_module_permissions') {
        return {
          select: vi.fn(async () => ({
            data: null,
            error: { code: '42P01', message: 'relation does not exist' },
          })),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    // 1. Unsupported action (400) -> falls back to localStorage
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 400,
        json: async () => ({ ok: false, error: 'Unsupported action' }),
      }))
    );

    const store = new SupabaseDataStore();
    expect(store.isTeacherPermissionsPreviewMode()).toBe(false);

    const updated = await store.updateModulePermissions('teacher-preview-1', {
      green_test: true,
      blue_test: true,
    });

    expect(store.isTeacherPermissionsPreviewMode()).toBe(true);
    expect(updated.modulePermissions).toEqual({
      green_test: true,
      red_test: false,
      blue_test: true,
    });
    expect(storeMap.get(PREVIEW_TEACHER_PERMS_KEY)).toBeTruthy();

    // 2. listAccounts merges local overrides when teacher_module_permissions table is absent
    const accounts = await store.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0].modulePermissions).toEqual({
      green_test: true,
      red_test: false,
      blue_test: true,
    });

    // 3. 401/403 auth error MUST still throw AuthInvalidError (never swallowed)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 403,
        json: async () => ({ ok: false, error: 'Admin access required.' }),
      }))
    );

    await expect(
      store.updateModulePermissions('teacher-preview-1', { red_test: true })
    ).rejects.toSatisfy((err: unknown) => isAuthInvalidError(err));
  });
});

describe('R1: session-scope partitioning (Result vs Analysis separation)', () => {
  const makeSession = (
    id: string,
    moduleKey?: ObserveSession['moduleKey']
  ): ObserveSession => ({
    id,
    teacherId: 'teacher-1',
    title: `Session ${id}`,
    studentIds: ['stu-1'],
    startedAt: '2026-12-15T08:00:00.000Z',
    finishedAt: '2026-12-15T08:10:00.000Z',
    attempts: [],
    ...(moduleKey ? { moduleKey } : {}),
  });

  it('classifies moduleKey sessions as Test Results and non-moduleKey sessions as Observe Analysis', () => {
    const observe = makeSession('obs-1');
    const green = makeSession('tst-g', 'green_test');
    const red = makeSession('tst-r', 'red_test');
    const blue = makeSession('tst-b', 'blue_test');

    expect(isTestResultSession(observe)).toBe(false);
    expect(isObserveAnalysisSession(observe)).toBe(true);

    for (const testSess of [green, red, blue]) {
      expect(isTestResultSession(testSess)).toBe(true);
      expect(isObserveAnalysisSession(testSess)).toBe(false);
    }

    const partitioned = partitionSessionsByScope([observe, green, red, blue]);
    expect(partitioned.observeSessions.map((s) => s.id)).toEqual(['obs-1']);
    expect(partitioned.testResultSessions.map((s) => s.id)).toEqual([
      'tst-g',
      'tst-r',
      'tst-b',
    ]);
  });
});

describe('R2: 0D–7D dimension intro mockup specs & playback abort handling', () => {
  afterEach(() => {
    stopDimensionIntroMockup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('derives all 8 dimensions (0D–7D) deterministically from TEST_LEVELS_24', () => {
    expect(DIMENSION_INTRO_SPECS).toHaveLength(8);
    expect(DIMENSION_INTRO_SPECS.map((s) => s.dimension)).toEqual([
      '0D',
      '1D',
      '2D',
      '3D',
      '4D',
      '5D',
      '6D',
      '7D',
    ]);

    for (const [idx, spec] of DIMENSION_INTRO_SPECS.entries()) {
      const levels = TEST_LEVELS_24.filter(
        (l) => l.dimension === spec.dimension
      );
      const expectedCci = Array.from(new Set(levels.map((l) => l.cciA))).sort(
        (a, b) => a - b
      );
      expect(spec.mode).toBe(idx + 1);
      expect(spec.language).toBe(idx < 4 ? 'en' : 'vi');
      expect(spec.cvrOhm).toBe(levels[0].cvrOhm);
      expect(spec.cciValues).toEqual(expectedCci);
      expect(spec.questionCount).toBe(3);
      expect(spec.script).toContain(spec.dimension);
      expect(spec.script).toContain(`${spec.cvrOhm}Ω`);
      expect(getDimensionIntroSpec(spec.dimension)).toEqual(spec);
    }

    expect(getDimensionIntroSpec('UNKNOWN').dimension).toBe('0D');
  });

  it('plays when muted, respects pre-aborted AbortSignal, and aborts mid-flight via stopDimensionIntroMockup', async () => {
    const mutedRes = await playDimensionIntroMockup('2D', {
      audioMuted: true,
    });
    expect(mutedRes).toBe('played');

    const preAborted = new AbortController();
    preAborted.abort();
    const preRes = await playDimensionIntroMockup('0D', {
      audioMuted: false,
      signal: preAborted.signal,
    });
    expect(preRes).toBe('aborted');

    vi.useFakeTimers();
    const activePromise = playDimensionIntroMockup('5D', {
      audioMuted: false,
    });
    stopDimensionIntroMockup();
    await expect(activePromise).resolves.toBe('aborted');

    const abortController = new AbortController();
    const signalPromise = playDimensionIntroMockup('6D', {
      audioMuted: false,
      signal: abortController.signal,
    });
    abortController.abort();
    await expect(signalPromise).resolves.toBe('aborted');

    const fullPromise = playDimensionIntroMockup('1D', {
      audioMuted: false,
    });
    await vi.advanceTimersByTimeAsync(400);
    await expect(fullPromise).resolves.toBe('played');
  });

  it('cancels suspended AudioContext before oscillator creation on rapid switching or stopDimensionIntroMockup', async () => {
    vi.useFakeTimers();

    const contexts: Array<{
      oscillatorCount: number;
      closed: boolean;
    }> = [];

    class FakeSuspendedAudioContext {
      state: 'suspended' | 'running' | 'closed' = 'suspended';
      currentTime = 0;
      destination = {};
      private tracker: { oscillatorCount: number; closed: boolean };

      constructor() {
        this.tracker = { oscillatorCount: 0, closed: false };
        contexts.push(this.tracker);
      }

      resume() {
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            if (this.state === 'suspended') {
              this.state = 'running';
            }
            resolve();
          }, 15);
        });
      }

      createOscillator() {
        this.tracker.oscillatorCount += 1;
        return {
          type: 'sine',
          frequency: { setValueAtTime: vi.fn() },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
      }

      createGain() {
        return {
          gain: {
            setValueAtTime: vi.fn(),
            exponentialRampToValueAtTime: vi.fn(),
          },
          connect: vi.fn(),
        };
      }

      close() {
        this.state = 'closed';
        this.tracker.closed = true;
        return Promise.resolve();
      }
    }

    vi.stubGlobal('window', {
      AudioContext: FakeSuspendedAudioContext,
    });

    // 1. Rapid switch 0D -> 1D while 0D AudioContext.resume() is still pending
    const p0 = playDimensionIntroMockup('0D', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(5);
    const p1 = playDimensionIntroMockup('1D', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(20);

    await expect(p0).resolves.toBe('aborted');
    expect(contexts[0].oscillatorCount).toBe(0);
    expect(contexts[0].closed).toBe(true);

    await vi.advanceTimersByTimeAsync(360);
    await expect(p1).resolves.toBe('played');
    expect(contexts[1].oscillatorCount).toBe(2);

    // 2. Explicit stopDimensionIntroMockup() while 2D AudioContext.resume() is pending
    const p2 = playDimensionIntroMockup('2D', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(5);
    stopDimensionIntroMockup();
    await vi.advanceTimersByTimeAsync(15);

    await expect(p2).resolves.toBe('aborted');
    expect(contexts[2].oscillatorCount).toBe(0);
    expect(contexts[2].closed).toBe(true);
  });
});

describe('R3 & R4: Set locking rules & Green/Red playback speed defaults', () => {
  const originalAudio = globalThis.Audio;

  afterEach(() => {
    Object.defineProperty(globalThis, 'Audio', {
      value: originalAudio,
      configurable: true,
    });
  });

  it('allows selecting Set 1, Set 2, and Set 3 in the launcher and locks any non-active Set inside an active session', () => {
    expect([...DEFAULT_UNLOCKED_SETS]).toEqual(['Set 1', 'Set 2', 'Set 3']);

    // Pre-session launcher (idle): Set 1, Set 2, and Set 3 are all unlocked by default
    expect(isTestSetLocked('Set 1')).toBe(false);
    expect(isTestSetLocked('Set 2')).toBe(false);
    expect(isTestSetLocked('Set 3')).toBe(false);
    expect(
      isTestSetLocked('Set 2', { activeSetId: 'Set 1', isTestRunning: false })
    ).toBe(false);
    expect(
      isTestSetLocked('Set 3', { activeSetId: 'Set 1', isTestRunning: false })
    ).toBe(false);

    // Explicit unlockedSets override still restricts sets when configured
    expect(
      isTestSetLocked('Set 2', {
        activeSetId: 'Set 1',
        isTestRunning: false,
        unlockedSets: ['Set 1'],
      })
    ).toBe(true);

    // Active session on Set 1 locks Set 2 & Set 3
    expect(
      isTestSetLocked('Set 1', { activeSetId: 'Set 1', isTestRunning: true })
    ).toBe(false);
    expect(
      isTestSetLocked('Set 2', { activeSetId: 'Set 1', isTestRunning: true })
    ).toBe(true);
    expect(
      isTestSetLocked('Set 3', { activeSetId: 'Set 1', isTestRunning: true })
    ).toBe(true);

    // Active session on Set 2 locks Set 1 & Set 3
    expect(
      isTestSetLocked('Set 1', {
        activeSetId: 'Set 2',
        isTestRunning: true,
      })
    ).toBe(true);
    expect(
      isTestSetLocked('Set 2', {
        activeSetId: 'Set 2',
        isTestRunning: true,
      })
    ).toBe(false);
    expect(
      isTestSetLocked('Set 3', {
        activeSetId: 'Set 2',
        isTestRunning: true,
      })
    ).toBe(true);

    // Active session on Set 3 locks Set 1 & Set 2
    expect(
      isTestSetLocked('Set 1', { activeSetId: 'Set 3', isTestRunning: true })
    ).toBe(true);
    expect(
      isTestSetLocked('Set 2', { activeSetId: 'Set 3', isTestRunning: true })
    ).toBe(true);
    expect(
      isTestSetLocked('Set 3', { activeSetId: 'Set 3', isTestRunning: true })
    ).toBe(false);
  });

  it('defaults Green & Red playback speed to 1.0x, Blue to 1.5x, and applies options.playbackSpeed to Green & Red items', async () => {
    expect(GREEN_RED_SPEED_DEFAULT).toBe(1.0);
    expect([...GREEN_RED_SPEED_PRESETS]).toEqual([0.75, 1.0, 1.25, 1.5, 2.0]);
    expect(getDefaultPlaybackSpeed('green_test')).toBe(1.0);
    expect(getDefaultPlaybackSpeed('red_test')).toBe(1.0);
    expect(getDefaultPlaybackSpeed('blue_test')).toBe(1.5);
    expect(getDefaultPlaybackSpeed(undefined)).toBe(1.0);
    expect(clampAudioRate(Number.NaN, 1.0)).toBe(1.0);
    expect(clampAudioRate(Number.POSITIVE_INFINITY, 1.0)).toBe(1.0);

    const createdAudios: Array<{ src: string; playbackRate: number }> = [];
    class FakeAudio {
      src: string;
      playbackRate = 1;
      private listeners = new Map<string, Array<() => void>>();

      constructor(src: string) {
        this.src = src;
        createdAudios.push(this);
      }

      addEventListener(type: string, cb: () => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(cb);
        this.listeners.set(type, list);
      }

      removeEventListener(type: string, cb: () => void) {
        const list = this.listeners.get(type) ?? [];
        this.listeners.set(
          type,
          list.filter((fn) => fn !== cb)
        );
      }

      pause() {}

      play() {
        setTimeout(() => {
          for (const cb of this.listeners.get('ended') ?? []) cb();
        }, 0);
        return Promise.resolve();
      }
    }

    Object.defineProperty(globalThis, 'Audio', {
      value: FakeAudio,
      configurable: true,
    });

    const greenItem: TestItem = {
      ...getPreviewTestItems('green_test', 'Set 1', 1)[0],
      audioUrl: 'https://cdn.example/green-q1.wav',
    };
    const redItem: TestItem = {
      ...getPreviewTestItems('red_test', 'Set 1', 4)[0],
      audioUrl: 'https://cdn.example/red-q4.wav',
    };

    await playTestItemSequence({
      item: greenItem,
      itemOrder: 1,
      options: {
        includeNumberPrefix: true,
        playColorFeedback: true,
        autoAdvance: true,
        playbackSpeed: 1.25,
      },
      audioMuted: false,
    });

    await playTestItemSequence({
      item: redItem,
      itemOrder: 4,
      options: {
        includeNumberPrefix: false,
        playColorFeedback: true,
        autoAdvance: true,
        playbackSpeed: 0.75,
      },
      audioMuted: false,
    });

    expect(createdAudios).toHaveLength(3);
    expect(createdAudios[0].src).toBe('/audio/number_1.wav');
    expect(createdAudios[0].playbackRate).toBe(1.0);
    expect(createdAudios[1].src).toBe('https://cdn.example/green-q1.wav');
    expect(createdAudios[1].playbackRate).toBe(1.25);
    expect(createdAudios[2].src).toBe('https://cdn.example/red-q4.wav');
    expect(createdAudios[2].playbackRate).toBe(0.75);
  });
});

describe('R5: Red 24Q placement matrix, single-language payloads & RPC fallback', () => {
  const rankMap = { start: 0, middle: 1, end: 2 } as const;

  beforeEach(() => {
    mockSupabaseFrom.mockReset();
    mockSupabaseRpc.mockReset();
    mockGetSession.mockReset();
    mockChannelSend.mockReset().mockResolvedValue('ok');
    mockChannelSubscribe.mockReset();
    mockChannelOn.mockReset();
    mockChannel.mockReset().mockImplementation(() => {
      const ch = {
        on: (...args: unknown[]) => {
          mockChannelOn(...args);
          return ch;
        },
        subscribe: () => {
          mockChannelSubscribe();
          return ch;
        },
        send: (...args: unknown[]) => mockChannelSend(...args),
      };
      return ch;
    });
    mockRemoveChannel.mockReset().mockResolvedValue('ok');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('satisfies hintCount length, monotonic start<=middle<=end order, and 0 adjacent collisions across Q1..Q24 and Sets 1..3', () => {
    expect(RED_PLACEMENT_MATRIX_24).toHaveLength(24);

    for (const setId of [undefined, 'Set 1', 'Set 2', 'Set 3'] as const) {
      let prevSignature: string | null = null;
      for (let level = 1; level <= 24; level += 1) {
        const spec = getTestLevelSpec(level);
        const placements = getRedHintPlacements(
          level,
          spec.redHintCount,
          setId
        );

        expect(placements).toHaveLength(spec.redHintCount);
        const startCount = placements.filter((p) => p === 'start').length;
        const endCount = placements.filter((p) => p === 'end').length;
        expect(startCount).toBeLessThanOrEqual(1);
        expect(endCount).toBeLessThanOrEqual(1);

        for (let i = 1; i < placements.length; i += 1) {
          expect(rankMap[placements[i - 1]]).toBeLessThanOrEqual(
            rankMap[placements[i]]
          );
        }

        const signature = placements.join('|');
        if (prevSignature !== null) {
          expect(signature).not.toBe(prevSignature);
        }
        prevSignature = signature;
      }
    }

    expect(formatPlacementLabel('start', 'en')).toBe('Start of sentence');
    expect(formatPlacementLabel('middle', 'en')).toBe('Middle of sentence');
    expect(formatPlacementLabel('end', 'en')).toBe('End of sentence');
    expect(formatPlacementLabel('start', 'vi')).toBe('Đầu câu');
    expect(formatPlacementLabel('middle', 'vi')).toBe('Giữa câu');
    expect(formatPlacementLabel('end', 'vi')).toBe('Cuối câu');
  });

  it('matches ingest-test-packages.mjs placement matrix 1:1 across Sets 1–3 and Levels 1–24 with distinct set rotations', () => {
    for (let level = 1; level <= 24; level += 1) {
      const spec = getTestLevelSpec(level);
      const signaturesForLevel = new Set<string>();

      for (const setId of ['Set 1', 'Set 2', 'Set 3'] as const) {
        const clientPlacements = getRedHintPlacements(
          level,
          spec.redHintCount,
          setId
        );
        const ingestPlacements = getIngestRedHintPlacements(
          level,
          spec.redHintCount,
          setId
        );
        expect(ingestPlacements).toEqual(clientPlacements);
        signaturesForLevel.add(clientPlacements.join('|'));
      }

      // Every mode rotates across 3 distinct configurations per Set
      expect(signaturesForLevel.size).toBe(3);
    }
  });

  it('attaches strict promptLanguage & placement to buildRedSecondaryPayload across Q1–24 without leaking sentences or scores', () => {
    for (let level = 1; level <= 24; level += 1) {
      const item: TestItem = {
        ...getPreviewTestItems('red_test', 'Set 1', level)[0],
        sentenceEn: `SECRET_EN_${level}`,
        sentenceVi: `SECRET_VI_${level}`,
      };
      const payload = buildRedSecondaryPayload({
        runId: `run-${level}`,
        item,
        currentItemIndex: level - 1,
        status: 'active',
      });

      expect(payload.promptLanguage).toBe(level <= 12 ? 'en' : 'vi');
      expect(payload.activeHints).toHaveLength(item.hintCount ?? 1);
      for (const hint of payload.activeHints) {
        expect(['start', 'middle', 'end']).toContain(hint.placement);
      }

      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain(`SECRET_EN_${level}`);
      expect(serialized).not.toContain(`SECRET_VI_${level}`);
      expect(serialized).not.toContain('translation');
      expect(serialized).not.toContain('effectiveColor');
    }
  });

  it('supports after_audio mode with revealedHintCount=0 and preserves studentName across publishState/RPC sync', async () => {
    vi.useFakeTimers();
    const upserts: Array<Record<string, unknown>> = [];
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'teacher-1' } } },
    });
    mockSupabaseFrom.mockImplementation(() => ({
      upsert: vi.fn(async (row: Record<string, unknown>) => {
        upserts.push(row);
        return { error: null };
      }),
    }));

    const item = getPreviewTestItems('red_test', 'Set 1', 10)[0];
    const hiddenPayload = buildRedSecondaryPayload({
      runId: 'run-after-audio',
      studentName: '  Alice Chen  ',
      item,
      currentItemIndex: 9,
      status: 'active',
      hintRevealMode: 'after_audio',
      revealedHintCount: 0,
    });

    expect(hiddenPayload.hintRevealMode).toBe('after_audio');
    expect(hiddenPayload.revealedHintCount).toBe(0);
    expect(hiddenPayload.studentName).toBe('Alice Chen');

    const bridge = new RedScreenSyncBridge();
    const shareToken = 'a'.repeat(32);
    await bridge.publishState(hiddenPayload, shareToken);
    expect(upserts.length).toBeGreaterThan(0);

    const savedRow = upserts[upserts.length - 1];
    mockSupabaseRpc.mockResolvedValue({
      data: [
        {
          run_id: savedRow.run_id,
          level: savedRow.level,
          mode: savedRow.mode,
          prompt_language: savedRow.prompt_language,
          current_item_index: savedRow.current_item_index,
          hint_count: savedRow.hint_count,
          active_hints_json: savedRow.active_hints_json,
          status: savedRow.status,
          updated_at: savedRow.updated_at,
        },
      ],
      error: null,
    });

    const received: Array<ReturnType<typeof buildRedSecondaryPayload>> = [];
    const unsubscribe = bridge.subscribe('run-after-audio', shareToken, (p) => {
      received.push(p);
    });
    await vi.advanceTimersByTimeAsync(50);
    unsubscribe();
    vi.useRealTimers();

    expect(received.length).toBeGreaterThan(0);
    const hydrated = received[received.length - 1];
    expect(hydrated.hintRevealMode).toBe('after_audio');
    expect(hydrated.revealedHintCount).toBe(0);
    expect(hydrated.studentName).toBe('Alice Chen');
    expect(hydrated.activeHints).toHaveLength(4);
  });

  it('falls back gracefully on missing prompt_language column during publishState and hydrates legacy RPC rows on subscribe', async () => {
    vi.useFakeTimers();
    const upserts: Array<Record<string, unknown>> = [];
    mockGetSession.mockResolvedValue({
      data: { session: { user: { id: 'teacher-1' } } },
    });
    mockSupabaseFrom.mockImplementation(() => ({
      upsert: vi.fn(async (row: Record<string, unknown>) => {
        upserts.push(row);
        if ('prompt_language' in row) {
          return {
            error: {
              code: '42703',
              message:
                'column test_run_sync_state.prompt_language does not exist',
            },
          };
        }
        return { error: null };
      }),
    }));

    const bridge = new RedScreenSyncBridge();
    const viItem = getPreviewTestItems('red_test', 'Set 1', 22)[0];
    const viPayload = buildRedSecondaryPayload({
      runId: 'run-vi-22',
      item: viItem,
      currentItemIndex: 21,
      status: 'active',
    });

    await bridge.publishState(viPayload, 'share-token-0123456789abcdef');
    expect(upserts).toHaveLength(2);
    expect(upserts[0]).toHaveProperty('prompt_language', 'vi');
    expect(upserts[1]).not.toHaveProperty('prompt_language');

    // Subsequent publish uses cached fallback without retrying prompt_language
    await bridge.publishState(viPayload, 'share-token-0123456789abcdef');
    expect(upserts).toHaveLength(3);
    expect(upserts[2]).not.toHaveProperty('prompt_language');

    // Legacy RPC row omitting prompt_language & placement still resolves promptLanguage='vi' and valid placements
    mockSupabaseRpc.mockResolvedValue({
      data: [
        {
          run_id: 'run-vi-legacy-22',
          level: 22,
          mode: 8,
          current_item_index: 21,
          hint_count: 4,
          active_hints_json: [
            { slot: 1, category: 'Chunks', text: 'Doanh số' },
            { slot: 2, category: 'Word types', detail: 'Verb', text: 'đánh giá' },
            { slot: 3, category: 'Logic word', text: 'sau cùng' },
            { slot: 4, category: 'Fancy word', text: 'bứt phá' },
          ],
          status: 'active',
          updated_at: '2026-12-15T12:00:00.000Z',
        },
      ],
      error: null,
    });

    const received: Array<{
      promptLanguage?: string;
      activeHints: Array<{ placement?: string }>;
    }> = [];
    const unsubscribe = bridge.subscribe(
      'run-vi-legacy-22',
      'share-token-0123456789abcdef',
      (state) => received.push(state)
    );
    await vi.advanceTimersByTimeAsync(10);
    unsubscribe();

    expect(received).toHaveLength(1);
    expect(received[0].promptLanguage).toBe('vi');
    expect(received[0].activeHints.map((h) => h.placement)).toEqual([
      'start',
      'middle',
      'middle',
      'middle',
    ]);
  });
});

describe('M5 R2: hasAnyTestModuleAccess permission gating helper', () => {
  it('returns false for null/undefined, inactive users, and active teachers with 0 assigned modules', () => {
    expect(hasAnyTestModuleAccess(null)).toBe(false);
    expect(hasAnyTestModuleAccess(undefined)).toBe(false);

    expect(
      hasAnyTestModuleAccess(
        makeAccount({
          role: 'teacher',
          status: 'inactive',
          modulePermissions: { green_test: true, red_test: true, blue_test: true },
        })
      )
    ).toBe(false);

    expect(
      hasAnyTestModuleAccess(
        makeAccount({
          role: 'admin',
          status: 'inactive',
          modulePermissions: { ...ADMIN_MODULE_PERMISSIONS },
        })
      )
    ).toBe(false);

    expect(
      hasAnyTestModuleAccess(
        makeAccount({
          role: 'teacher',
          status: 'active',
          modulePermissions: { green_test: false, red_test: false, blue_test: false },
        })
      )
    ).toBe(false);
  });

  it('returns true for active teachers with >=1 module and active admins regardless of modulePermissions flags', () => {
    for (const key of ['green_test', 'red_test', 'blue_test'] as const) {
      expect(
        hasAnyTestModuleAccess(
          makeAccount({
            role: 'teacher',
            status: 'active',
            modulePermissions: {
              ...DEFAULT_TEACHER_MODULE_PERMISSIONS,
              [key]: true,
            },
          })
        )
      ).toBe(true);
    }

    expect(
      hasAnyTestModuleAccess(
        makeAccount({
          role: 'admin',
          status: 'active',
          modulePermissions: { green_test: false, red_test: false, blue_test: false },
        })
      )
    ).toBe(true);
  });
});

describe('M5 R3: Part I (EN 1–12) & Part II (VI 13–24) Audio Intro specs & playback', () => {
  afterEach(() => {
    stopDimensionIntroMockup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('defines Part I (EN, levels 1–12, 0D–3D, 12 sentences) and Part II (VI, levels 13–24, 4D–7D, 12 sentences)', () => {
    expect(AUDIO_INTRO_PART_SPECS.part_1).toMatchObject({
      key: 'part_1',
      title: 'Part I',
      language: 'en',
      levelRange: [1, 12],
      sentenceCount: 12,
      dimensions: ['0D', '1D', '2D', '3D'],
    });
    expect(AUDIO_INTRO_PART_SPECS.part_2).toMatchObject({
      key: 'part_2',
      title: 'Part II',
      language: 'vi',
      levelRange: [13, 24],
      sentenceCount: 12,
      dimensions: ['4D', '5D', '6D', '7D'],
    });

    expect(getPartIntroSpec('part_1')).toEqual(AUDIO_INTRO_PART_SPECS.part_1);
    expect(getPartIntroSpec('part_2')).toEqual(AUDIO_INTRO_PART_SPECS.part_2);

    for (let lvl = 1; lvl <= 12; lvl += 1) {
      expect(getPartIntroForLevel(lvl)).toBe('part_1');
    }
    for (let lvl = 13; lvl <= 24; lvl += 1) {
      expect(getPartIntroForLevel(lvl)).toBe('part_2');
    }
  });

  it('plays Part I/II via SpeechSynthesis (en-US / vi-VN) and respects audioMuted & AbortSignal', async () => {
    const spoken: Array<{ text: string; lang: string }> = [];
    const cancelSpy = vi.fn();

    class FakeUtterance {
      text: string;
      lang = '';
      rate = 1;
      volume = 1;
      constructor(text: string) {
        this.text = text;
      }
    }

    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('window', {
      speechSynthesis: {
        speak: (u: FakeUtterance) => spoken.push({ text: u.text, lang: u.lang }),
        cancel: cancelSpy,
      },
    });

    // Muted skips speech synthesis and resolves 'played'
    await expect(
      playPartIntroAudio('part_1', { audioMuted: true })
    ).resolves.toBe('played');
    expect(spoken).toHaveLength(0);

    // Pre-aborted AbortSignal returns 'aborted' immediately
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      playPartIntroAudio('part_2', { audioMuted: false, signal: preAborted.signal })
    ).resolves.toBe('aborted');
    expect(spoken).toHaveLength(0);

    // Active playback speaks en-US for part_1 and vi-VN for part_2, and aborts mid-flight cleanly
    vi.useFakeTimers();
    const p1 = playPartIntroAudio('part_1', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(400);
    await expect(p1).resolves.toBe('played');

    const p2 = playPartIntroAudio('part_2', { audioMuted: false });
    await vi.advanceTimersByTimeAsync(400);
    await expect(p2).resolves.toBe('played');

    expect(spoken).toHaveLength(2);
    expect(spoken[0].lang).toBe('en-US');
    expect(spoken[0].text).toContain('12 sentences in English');
    expect(spoken[1].lang).toBe('vi-VN');
    expect(spoken[1].text).toContain('12 câu tiếng Việt');

    const controller = new AbortController();
    const pAbort = playPartIntroAudio('part_1', {
      audioMuted: false,
      signal: controller.signal,
    });
    controller.abort();
    await expect(pAbort).resolves.toBe('aborted');
    expect(cancelSpy).toHaveBeenCalled();
  });
});

describe('M5 R5: SupabaseDataStore TTS generation, item content editing & upload item audio', () => {
  const originalNavigator = globalThis.navigator;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    const storeMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
      clear: () => {
        storeMap.clear();
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true,
    });
    mockSupabaseFrom.mockReset();
    mockGetSession.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
    globalThis.fetch = originalFetch;
  });

  it('generates preview TTS audio for cues (raw sha256) and Green items (mirroring audio onto Blue via listTestItems)', async () => {
    const emptyChain = {
      select: vi.fn(() => emptyChain),
      eq: vi.fn(() => emptyChain),
      order: vi.fn(() => emptyChain),
      then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    };
    mockSupabaseFrom.mockImplementation(() => emptyChain);

    const store = new SupabaseDataStore();

    // 1. Cue TTS in preview mode computes sha256Hex(text.trim()) so isNarrationStale clears
    const cueAsset = await store.generateNarrationTtsAudio({
      text: 'Welcome to Chunks',
      language: 'en',
      assetKey: 'narration-pkg-test-intro-en',
      isPreviewFallback: true,
    });
    expect(cueAsset.sourceMode).toBe('tts');
    expect(cueAsset.publicUrl.startsWith('data:audio/wav;base64,')).toBe(true);
    expect(cueAsset.textSha256).toBe(await sha256Hex('Welcome to Chunks'));

    // 2. Green item TTS in preview mode persists audioUrl onto S1-GRN-01 AND mirrors onto S1-BLU-01
    const greenBefore = (await store.listTestItems('green_test', 'Set 1', 1)).items[0];
    const itemAsset = await store.generateNarrationTtsAudio({
      text: greenBefore.promptTextForTts,
      language: 'en',
      assetKey: 'item_set_1_s1-grn-01',
      testItemId: greenBefore.id,
      itemUid: greenBefore.itemUid,
      moduleKey: 'green_test',
      setId: 'Set 1',
      level: 1,
      isPreviewFallback: true,
    });
    expect(itemAsset.sourceMode).toBe('tts');
    expect(itemAsset.publicUrl.startsWith('data:audio/wav;base64,')).toBe(true);

    const greenAfter = (await store.listTestItems('green_test', 'Set 1', 1)).items[0];
    const blueAfter = (await store.listTestItems('blue_test', 'Set 1', 1)).items[0];
    expect(greenAfter.audioUrl).toBe(itemAsset.publicUrl);
    expect(blueAfter.audioUrl).toBe(itemAsset.publicUrl);
  });

  it('updates Green & Red item content in preview mode (mirroring Green->Blue and sanitizing Red Hint 2 POS)', async () => {
    const emptyChain = {
      select: vi.fn(() => emptyChain),
      eq: vi.fn(() => emptyChain),
      order: vi.fn(() => emptyChain),
      then: (resolve: (val: { data: unknown[]; error: null }) => void) =>
        Promise.resolve({ data: [], error: null }).then(resolve),
    };
    mockSupabaseFrom.mockImplementation(() => emptyChain);

    const store = new SupabaseDataStore();
    const greenBase = (await store.listTestItems('green_test', 'Set 1', 1)).items[0];

    const updatedGreen = await store.updateTestItemContent({
      itemId: greenBase.id,
      itemUid: greenBase.itemUid,
      moduleKey: 'green_test',
      setId: 'Set 1',
      level: 1,
      sentenceEn: 'Updated calm professional sentence.',
      sentenceVi: 'Câu tiếng Việt đã cập nhật.',
      isPreviewFallback: true,
    });
    expect(updatedGreen.sentenceEn).toBe('Updated calm professional sentence.');
    expect(updatedGreen.promptTextForTts).toBe('Updated calm professional sentence.');

    const blueMirrored = (await store.listTestItems('blue_test', 'Set 1', 1)).items[0];
    expect(blueMirrored.sentenceEn).toBe('Updated calm professional sentence.');
    expect(blueMirrored.sentenceVi).toBe('Câu tiếng Việt đã cập nhật.');
    expect(blueMirrored.promptTextForTts).toBe('Updated calm professional sentence.');

    // Red item edit strips POS prefix from Hint 2 and recomputes promptTextForTts + pauseBetweenHintsSec
    const redBase = (await store.listTestItems('red_test', 'Set 1', 10)).items[0];
    const updatedRed = await store.updateTestItemContent({
      itemId: redBase.id,
      itemUid: redBase.itemUid,
      moduleKey: 'red_test',
      setId: 'Set 1',
      level: 10,
      hints: [
        { slot: 1, category: 'Chunks', text: 'New chunk', placement: 'start' },
        { slot: 2, category: 'Word types', detail: 'Verb', text: 'Verb: build', placement: 'middle' },
        { slot: 3, category: 'Logic word', text: 'because', placement: 'middle' },
        { slot: 4, category: 'Fancy word', text: 'resilient', placement: 'end' },
      ],
      isPreviewFallback: true,
    });
    expect(updatedRed.hints?.[1].text).toBe('build');
    expect(updatedRed.hintCount).toBe(4);
    expect(updatedRed.pauseBetweenHintsSec).toBe(1.0);
    expect(updatedRed.promptTextForTts).toBe('New chunk [PAUSE 1.0s] build [PAUSE 1.0s] because [PAUSE 1.0s] resilient');
  });

  it('calls admin-narration Edge Function for generateNarrationTtsAudio, updateTestItemContent, and uploadTestItemAudio when DB-backed', async () => {
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'admin-jwt-token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
      error: null,
    });

    const fetchPayloads: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      fetchPayloads.push(body);
      if (body.action === 'generateTtsAudio') {
        return new Response(
          JSON.stringify({
            ok: true,
            asset: {
              id: 'asset-tts-1',
              assetKey: body.assetKey,
              publicUrl: 'https://cdn.example/tts-1.wav',
              language: body.language,
              sourceMode: 'tts',
              textSha256: 'abc123hash',
              ttsModel: 'gemini-3.8-flash-tts',
              ttsVoice: 'Iapetus',
            },
          }),
          { status: 200 }
        );
      }
      if (body.action === 'updateTestItem') {
        return new Response(
          JSON.stringify({
            ok: true,
            item: {
              ...getPreviewTestItems('green_test', 'Set 1', 1)[0],
              id: body.itemId,
              sentenceEn: body.sentenceEn,
              sentenceVi: body.sentenceVi,
            },
          }),
          { status: 200 }
        );
      }
      if (body.action === 'uploadCustomAudio') {
        return new Response(
          JSON.stringify({
            ok: true,
            asset: {
              id: 'asset-upload-1',
              assetKey: body.assetKey,
              publicUrl: 'https://cdn.example/upload-1.wav',
              language: body.language,
              sourceMode: 'custom_upload',
            },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 400 });
    }) as typeof fetch;

    const store = new SupabaseDataStore();
    const dbItemId = '11111111-1111-4111-8111-111111111199';

    const ttsRes = await store.generateNarrationTtsAudio({
      text: 'Server TTS check',
      language: 'en',
      assetKey: 'item_set_1_s1-grn-01',
      testItemId: dbItemId,
      isPreviewFallback: false,
    });
    expect(ttsRes.id).toBe('asset-tts-1');
    expect(ttsRes.publicUrl).toBe('https://cdn.example/tts-1.wav');
    expect(fetchPayloads[0]).toMatchObject({
      action: 'generateTtsAudio',
      testItemId: dbItemId,
    });

    const editRes = await store.updateTestItemContent({
      itemId: dbItemId,
      sentenceEn: 'DB updated sentence',
      sentenceVi: 'Câu DB đã sửa',
      isPreviewFallback: false,
    });
    expect(editRes.sentenceEn).toBe('DB updated sentence');
    expect(fetchPayloads[1]).toMatchObject({
      action: 'updateTestItem',
      itemId: dbItemId,
      sentenceEn: 'DB updated sentence',
    });

    const uploadRes = await store.uploadTestItemAudio({
      testItemId: dbItemId,
      fileName: 'item.wav',
      mimeType: 'audio/wav',
      base64Data: 'UklGRg==',
      language: 'en',
      assetKey: 'item_custom_s1-grn-01',
      isPreviewFallback: false,
    });
    expect(uploadRes.id).toBe('asset-upload-1');
    expect(fetchPayloads[2]).toMatchObject({
      action: 'uploadCustomAudio',
      testItemId: dbItemId,
    });
  });
});
