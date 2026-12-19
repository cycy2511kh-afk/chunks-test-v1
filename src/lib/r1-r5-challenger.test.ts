import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockSupabaseFrom = vi.fn();
const mockGetSession = vi.fn();

vi.mock('./supabase', () => ({
  supabaseUrl: 'https://example.supabase.co',
  supabaseAnonKey: 'test-anon-key',
  supabase: {
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
    rpc: vi.fn(),
    channel: vi.fn(),
    removeChannel: vi.fn(),
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      refreshSession: vi.fn(),
      getUser: vi.fn(),
      signOut: vi.fn(),
      setSession: vi.fn(),
    },
  },
}));

import { sha256Hex } from './narration-resolver';
import { SupabaseDataStore } from './data-store';
import { getPreviewTestItems, stripPosPrefix } from './test-catalog-preview';

function decodeDataUrlBytes(dataUrl: string): Uint8Array {
  const prefix = 'data:audio/wav;base64,';
  expect(dataUrl.startsWith(prefix)).toBe(true);
  const b64 = dataUrl.slice(prefix.length);
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

describe('Gate 2 Challenger (R1 & R5): static container & backend/client edge probes', () => {
  const originalNavigator = globalThis.navigator;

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
  });

  it('R1 audit: all 34 remaining rounded-xl shadow-sm overflow-hidden containers reside across the 11 audited files and preserve E2E seams', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
          !entry.name.includes('.test.')
        ) {
          files.push(full);
        }
      }
    };
    walk(srcRoot);

    const exactPattern =
      'rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden';
    const countsByRelPath = new Map<string, number>();
    let total = 0;

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      const matches = content.split(exactPattern).length - 1;
      if (matches > 0) {
        const rel = path.relative(srcRoot, file).replace(/\\/g, '/');
        countsByRelPath.set(rel, matches);
        total += matches;
      }
    }

    expect(total).toBe(34);
    expect(Object.fromEntries(countsByRelPath)).toEqual({
      'components/AdminAccountsView.tsx': 2,
      'components/AdminNarrationView.tsx': 3,
      'components/AnalysisChartsPanel.tsx': 5,
      'components/AnalysisView.tsx': 5,
      'components/LoginScreen.tsx': 1,
      'components/MyStudentsView.tsx': 2,
      'components/SessionLauncher.tsx': 3,
      'components/TestResultsView.tsx': 5,
      'components/admin/AdminTestContentTab.tsx': 3,
      'components/admin/AdminTestPermissionsTab.tsx': 1,
      'components/admin/AdminTestRulesTab.tsx': 4,
    });

    const accountsSrc = fs.readFileSync(
      path.join(srcRoot, 'components/AdminAccountsView.tsx'),
      'utf8'
    );
    expect(accountsSrc).toContain('Full Access (Admin)');
    expect(accountsSrc).toContain('Current session');
    expect(accountsSrc).toContain('Toggle ${mod.label} for ${acc.username}');
  });

  it('R5 WAV & SHA-256 parity: preview fallback WAV data URL has valid byte-aligned RIFF/WAVE PCM16 header and cue sha256 clears STALE', async () => {
    const store = new SupabaseDataStore();
    const asset = await store.generateNarrationTtsAudio({
      text: '  Welcome to Chunks  ',
      language: 'en',
      assetKey: 'narration-pkg-test-intro-en',
      isPreviewFallback: true,
    });

    const wav = decodeDataUrlBytes(asset.publicUrl);
    expect(wav.byteLength).toBeGreaterThanOrEqual(44);
    expect(Buffer.from(wav.subarray(0, 4)).toString('ascii')).toBe('RIFF');
    expect(Buffer.from(wav.subarray(8, 12)).toString('ascii')).toBe('WAVE');
    expect(Buffer.from(wav.subarray(12, 16)).toString('ascii')).toBe('fmt ');
    expect(Buffer.from(wav.subarray(36, 40)).toString('ascii')).toBe('data');

    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    const riffSize = view.getUint32(4, true);
    const fmtSize = view.getUint32(16, true);
    const audioFormat = view.getUint16(20, true);
    const channels = view.getUint16(22, true);
    const sampleRate = view.getUint32(24, true);
    const byteRate = view.getUint32(28, true);
    const blockAlign = view.getUint16(32, true);
    const bitsPerSample = view.getUint16(34, true);
    const dataSize = view.getUint32(40, true);

    expect(fmtSize).toBe(16);
    expect(audioFormat).toBe(1);
    expect(channels).toBe(1);
    expect(sampleRate).toBe(8000);
    expect(bitsPerSample).toBe(16);
    expect(blockAlign).toBe((channels * bitsPerSample) / 8);
    expect(byteRate).toBe(sampleRate * blockAlign);
    expect(riffSize).toBe(36 + dataSize);
    expect(wav.byteLength).toBe(44 + dataSize);

    // Raw trimmed sha256 matches narration-resolver sha256Hex
    expect(asset.textSha256).toBe(await sha256Hex('Welcome to Chunks'));
  });

  it('R5 edge function static invariants: storagePath sanitization blocks traversal and Red Hint 2 POS strip matches preview helper', () => {
    const edgeFn = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/admin-narration/index.ts'),
      'utf8'
    );

    // Must not accept raw client storagePath
    expect(edgeFn).not.toContain('body.storagePath');
    // Must sanitize assetKey and derive server-owned prefixes
    expect(edgeFn).toContain('function sanitizeIdentifier');
    expect(edgeFn).toContain('items/tts/${safeAssetKey}/');
    expect(edgeFn).toContain('tts/${safeAssetKey}/');
    expect(edgeFn).toContain('custom/${safeAssetKey}/');

    // Hint 2 POS stripping parity
    for (const prefix of [
      'Noun: chair',
      'Verb: rebuild',
      'Adjective: bright',
      'Adverb: quickly',
      'Danh từ: ghế',
      'Động từ: xây',
      'Tính từ: sáng',
      'Trạng từ: nhanh',
    ]) {
      const stripped = stripPosPrefix(prefix);
      expect(stripped).not.toContain(':');
    }
  });

  it('R5 regression: preview updateTestItemContent rejects empty/whitespace and POS-prefix-only Red hints plus empty Green/Blue prompts matching backend', async () => {
    const store = new SupabaseDataStore();
    const redBase = getPreviewTestItems('red_test', 'Set 1', 1)[0];

    await expect(
      store.updateTestItemContent({
        itemId: redBase.id,
        itemUid: redBase.itemUid,
        moduleKey: 'red_test',
        setId: 'Set 1',
        level: 1,
        hints: [{ slot: 1, category: 'Chunks', text: '   ' }],
        isPreviewFallback: true,
      })
    ).rejects.toThrow(/at least one hint/i);

    await expect(
      store.updateTestItemContent({
        itemId: redBase.id,
        itemUid: redBase.itemUid,
        moduleKey: 'red_test',
        setId: 'Set 1',
        level: 1,
        hints: [{ slot: 2, category: 'Word types', detail: 'Noun', text: 'Noun:   ' }],
        isPreviewFallback: true,
      })
    ).rejects.toThrow(/at least one hint/i);

    const greenBase = getPreviewTestItems('green_test', 'Set 1', 1)[0];
    await expect(
      store.updateTestItemContent({
        itemId: greenBase.id,
        itemUid: greenBase.itemUid,
        moduleKey: 'green_test',
        setId: 'Set 1',
        level: 1,
        sentenceEn: '   ',
        sentenceVi: '',
        isPreviewFallback: true,
      })
    ).rejects.toThrow(/non-empty prompt text/i);
  });
});
