import crypto from 'node:crypto';
import { BrowserContext, expect, Page, test } from '@playwright/test';
import {
  assertLiveBoardFitsViewport,
  assertNoHorizontalOverflow,
  discardSessionViaSummary,
  getAccountRow,
  getBySessionSummaryRow,
  launchLiveSession,
  loginAs,
  saveSessionViaSummary,
  saveTestSessionViaSummary,
  scorePrimary,
  switchMobileSection,
} from './helpers';

async function switchMobileNavSection(
  page: Page,
  sectionName: 'Narration & Tests' | 'Green Test' | 'Red Test' | 'Blue Test'
): Promise<void> {
  const sectionNav = page.getByRole('navigation', {
    name: 'Mobile section navigation',
  });
  await expect(sectionNav).toBeVisible({ timeout: 10_000 });
  const escaped = sectionName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await sectionNav.getByRole('button', { name: new RegExp(escaped, 'i') }).click();
}

async function signOutCleanly(page: Page): Promise<void> {
  await page.getByRole('banner').locator('button[aria-haspopup="menu"]').click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible({ timeout: 5_000 });
  await menu.getByRole('menuitem', { name: 'Sign Out' }).click();
  await expect(page.locator('#login-username')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible({
    timeout: 20_000,
  });
}

const SUPABASE_ORIGIN = (
  process.env.VITE_SUPABASE_URL || 'https://example.supabase.co'
).replace(/\/+$/, '');

const ADMIN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DEFAULT_TEACHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STUDENT_1_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const STUDENT_2_ID = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const SEED_SESSION_ID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

type ModuleKey = 'green_test' | 'red_test' | 'blue_test';
type TestSetId = 'Set 1' | 'Set 2' | 'Set 3';

interface MockAccount {
  id: string;
  username: string;
  name: string;
  password: string;
  role: 'admin' | 'teacher';
  status: 'active' | 'inactive';
  createdAt: string;
  modulePermissions: Record<ModuleKey, boolean>;
}

interface MockAudioAsset {
  id: string;
  assetKey: string;
  publicUrl: string;
  language: 'en' | 'vi' | 'bilingual';
  sourceMode: 'tts' | 'custom_upload';
  textSha256: string | null;
  bytes: Buffer;
  mimeType: string;
}

interface MockNarrationRecord {
  id: string;
  scope: 'package' | 'session';
  packageId?: string;
  sessionId?: string;
  targetType: 'test_intro' | 'test_endtro' | 'session_intro';
  levelOrModeKey: string | null;
  enabled: boolean;
  audioSourceMode: 'tts' | 'custom_upload';
  customTextEn: string;
  customTextVi: string;
  audioAssetIdEn: string | null;
  audioUrlEn: string | null;
  textSha256En: string | null;
  assetSha256En: string | null;
  audioAssetIdVi: string | null;
  audioUrlVi: string | null;
  textSha256Vi: string | null;
  assetSha256Vi: string | null;
  updatedAt: string;
}

interface MockRedSyncRow {
  run_id: string;
  teacher_id: string;
  share_token: string;
  module_key: 'red_test';
  level: number;
  mode: number;
  prompt_language?: 'en' | 'vi';
  current_item_index: number;
  hint_count: number;
  active_hints_json: unknown[];
  status: 'active' | 'completed';
  updated_at: string;
}

interface MockDbState {
  accounts: MockAccount[];
  students: Array<{
    id: string;
    teacher_id: string;
    name: string;
    created_at: string;
  }>;
  sessions: Array<Record<string, unknown>>;
  attempts: Array<Record<string, unknown>>;
  usePersistedPackages: boolean;
  packages: Array<{
    id: string;
    set_id: TestSetId;
    module_key: ModuleKey;
    package_version: string;
    title: string;
    is_active: boolean;
  }>;
  audioAssets: Map<string, MockAudioAsset>;
  packageConfigs: MockNarrationRecord[];
  sessionOverrides: MockNarrationRecord[];
  redSyncStates: Map<string, MockRedSyncRow>;
}

function buildMinimalWavBuffer(): Buffer {
  const numSamples = 160;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(8000, 24); // sample rate
  buf.writeUInt32LE(16000, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

const MINIMAL_WAV_BUFFER = buildMinimalWavBuffer();

function sha256(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  return crypto.createHash('sha256').update(trimmed).digest('hex');
}

function createMockJwt(userId: string, username: string): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 7200,
    iat: Math.floor(Date.now() / 1000),
    sub: userId,
    role: 'authenticated',
    email: `${username}@chunks.local`,
  });
  return `${header}.${payload}.mock-signature`;
}

function parseUserIdFromAuthHeader(authHeader: string | undefined): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(parts[1], 'base64url').toString('utf8')
    ) as { sub?: string };
    return typeof decoded.sub === 'string' ? decoded.sub : null;
  } catch {
    return null;
  }
}

function createMockDbState(opts?: {
  usePersistedPackages?: boolean;
  defaultTeacherPermissions?: Record<ModuleKey, boolean>;
}): MockDbState {
  const sets: TestSetId[] = ['Set 1', 'Set 2', 'Set 3'];
  const mods: Array<{ key: ModuleKey; label: string }> = [
    { key: 'green_test', label: 'Green Test (Focus)' },
    { key: 'red_test', label: 'Red Test (Improv)' },
    { key: 'blue_test', label: 'Blue Test (Observe)' },
  ];
  const packages: MockDbState['packages'] = [];
  let pkgIdx = 1;
  for (const setId of sets) {
    for (const mod of mods) {
      packages.push({
        id: `eeeeeeee-eeee-4eee-8eee-${String(pkgIdx).padStart(12, '0')}`,
        set_id: setId,
        module_key: mod.key,
        package_version: 'v1',
        title: `${setId} — ${mod.label}`,
        is_active: true,
      });
      pkgIdx += 1;
    }
  }

  const teacherPerms = opts?.defaultTeacherPermissions ?? {
    green_test: false,
    red_test: false,
    blue_test: false,
  };

  return {
    accounts: [
      {
        id: ADMIN_ID,
        username: 'admin',
        name: 'Lead Admin',
        password: 'AdminPass123!',
        role: 'admin',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        modulePermissions: { green_test: true, red_test: true, blue_test: true },
      },
      {
        id: DEFAULT_TEACHER_ID,
        username: 'teacher.seeded',
        name: 'Seeded Teacher',
        password: 'TeachPass123!',
        role: 'teacher',
        status: 'active',
        createdAt: '2026-01-02T00:00:00.000Z',
        modulePermissions: { ...teacherPerms },
      },
    ],
    students: [
      {
        id: STUDENT_1_ID,
        teacher_id: DEFAULT_TEACHER_ID,
        name: 'Alice Chen',
        created_at: '2026-01-03T00:00:00.000Z',
      },
      {
        id: STUDENT_2_ID,
        teacher_id: DEFAULT_TEACHER_ID,
        name: 'Ben Park',
        created_at: '2026-01-03T00:01:00.000Z',
      },
    ],
    sessions: [
      {
        id: SEED_SESSION_ID,
        teacher_id: DEFAULT_TEACHER_ID,
        title: 'Seeded Green Set 1 L1',
        student_ids: [STUDENT_1_ID],
        started_at: '2026-02-01T09:00:00.000Z',
        finished_at: '2026-02-01T09:10:00.000Z',
        module_key: 'green_test',
        set_id: 'Set 1',
        package_id: packages[0].id,
        test_level: 1,
        playback_speed: 1.0,
      },
    ],
    attempts: [],
    usePersistedPackages: opts?.usePersistedPackages ?? false,
    packages,
    audioAssets: new Map(),
    packageConfigs: [],
    sessionOverrides: [],
    redSyncStates: new Map(),
  };
}

function toClientAccount(acc: MockAccount) {
  return {
    id: acc.id,
    username: acc.username,
    name: acc.name,
    role: acc.role,
    status: acc.status,
    createdAt: acc.createdAt,
    modulePermissions:
      acc.role === 'admin'
        ? { green_test: true, red_test: true, blue_test: true }
        : { ...acc.modulePermissions },
  };
}

async function installMockSupabaseRoutes(
  target: Page | BrowserContext,
  state: MockDbState
): Promise<void> {
  await target.route(`${SUPABASE_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    const pathname = url.pathname;
    const authUserId = parseUserIdFromAuthHeader(
      request.headers()['authorization']
    );

    const parseJsonBody = (): Record<string, unknown> => {
      try {
        return (request.postDataJSON() ?? {}) as Record<string, unknown>;
      } catch {
        return {};
      }
    };

    // 1. Storage audio preview
    if (pathname.startsWith('/storage/v1/object/public/test-audio/')) {
      const fileName = pathname.split('/').pop() ?? '';
      let matchedAsset: MockAudioAsset | undefined;
      for (const asset of state.audioAssets.values()) {
        if (asset.publicUrl.endsWith(`/${fileName}`)) {
          matchedAsset = asset;
          break;
        }
      }
      await route.fulfill({
        status: 200,
        contentType: matchedAsset?.mimeType || 'audio/wav',
        body: matchedAsset?.bytes ?? MINIMAL_WAV_BUFFER,
      });
      return;
    }

    // 2. Auth endpoints
    if (pathname === '/functions/v1/username-login' && method === 'POST') {
      const body = parseJsonBody();
      const username = String(body.username ?? '')
        .trim()
        .toLowerCase();
      const password = String(body.password ?? '');
      const account = state.accounts.find(
        (a) => a.username.toLowerCase() === username
      );
      if (!account || account.password !== password) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: false,
            error: 'Invalid username or password.',
          }),
        });
        return;
      }
      if (account.status !== 'active') {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: false,
            error: 'This account is inactive.',
          }),
        });
        return;
      }
      const accessToken = createMockJwt(account.id, account.username);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          session: { accessToken, refreshToken: `refresh-${account.id}` },
          profile: toClientAccount(account),
        }),
      });
      return;
    }

    if (pathname === '/auth/v1/user' && method === 'GET') {
      const acc = state.accounts.find((a) => a.id === authUserId);
      if (!acc) {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Invalid session' }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: acc.id,
          aud: 'authenticated',
          role: 'authenticated',
          email: `${acc.username}@chunks.local`,
        }),
      });
      return;
    }

    if (pathname === '/auth/v1/token' && method === 'POST') {
      const acc =
        state.accounts.find((a) => a.id === authUserId) ?? state.accounts[0];
      const accessToken = createMockJwt(acc.id, acc.username);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: accessToken,
          refresh_token: `refresh-${acc.id}`,
          token_type: 'bearer',
          expires_in: 7200,
          user: { id: acc.id, aud: 'authenticated', role: 'authenticated' },
        }),
      });
      return;
    }

    // 3. Edge Function: admin-accounts
    if (pathname === '/functions/v1/admin-accounts' && method === 'POST') {
      const caller = state.accounts.find((a) => a.id === authUserId);
      if (!caller || caller.role !== 'admin' || caller.status !== 'active') {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, error: 'Admin access required.' }),
        });
        return;
      }

      const body = parseJsonBody();
      const action = String(body.action ?? '');

      if (action === 'createAccount') {
        const username = String(body.username ?? '')
          .trim()
          .toLowerCase();
        const name = String(body.name ?? '').trim();
        const password = String(body.password ?? '');
        const role = body.role === 'admin' ? 'admin' : 'teacher';
        const perms =
          role === 'admin'
            ? { green_test: true, red_test: true, blue_test: true }
            : {
                green_test: false,
                red_test: false,
                blue_test: false,
                ...((body.modulePermissions as Partial<
                  Record<ModuleKey, boolean>
                >) ?? {}),
              };
        const created: MockAccount = {
          id: crypto.randomUUID(),
          username,
          name,
          password,
          role,
          status: 'active',
          createdAt: new Date().toISOString(),
          modulePermissions: perms,
        };
        state.accounts.push(created);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, account: toClientAccount(created) }),
        });
        return;
      }

      if (action === 'updateModulePermissions') {
        const userId = String(body.userId ?? '');
        const targetAcc = state.accounts.find((a) => a.id === userId);
        if (!targetAcc) {
          await route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, error: 'Account not found.' }),
          });
          return;
        }
        if (targetAcc.role === 'admin') {
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              error: 'Admin accounts always have full access.',
            }),
          });
          return;
        }
        const patch = (body.modulePermissions ?? {}) as Partial<
          Record<ModuleKey, boolean>
        >;
        for (const key of ['green_test', 'red_test', 'blue_test'] as const) {
          if (typeof patch[key] === 'boolean') {
            targetAcc.modulePermissions[key] = patch[key] as boolean;
          }
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            account: toClientAccount(targetAcc),
          }),
        });
        return;
      }

      if (action === 'toggleStatus') {
        const userId = String(body.userId ?? '');
        const targetAcc = state.accounts.find((a) => a.id === userId);
        if (targetAcc) {
          targetAcc.status = body.status === 'inactive' ? 'inactive' : 'active';
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              account: toClientAccount(targetAcc),
            }),
          });
          return;
        }
      }

      if (action === 'resetPassword') {
        const userId = String(body.userId ?? '');
        const targetAcc = state.accounts.find((a) => a.id === userId);
        if (targetAcc) {
          targetAcc.password = String(body.newPassword ?? '');
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true }),
          });
          return;
        }
      }

      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: 'Unsupported action' }),
      });
      return;
    }

    // 4. Edge Function: admin-narration
    if (pathname === '/functions/v1/admin-narration' && method === 'POST') {
      const caller = state.accounts.find((a) => a.id === authUserId);
      if (!caller || caller.role !== 'admin' || caller.status !== 'active') {
        await route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({ ok: false, error: 'Admin access required.' }),
        });
        return;
      }

      const body = parseJsonBody();
      const action = String(body.action ?? '');

      if (action === 'uploadCustomAudio') {
        const assetKey = String(body.assetKey ?? 'custom-audio').replace(
          /[^a-zA-Z0-9._-]/g,
          '-'
        );
        const mimeType = String(body.mimeType ?? 'audio/wav');
        const base64Data = String(body.base64Data ?? '');
        const bytes = base64Data
          ? Buffer.from(base64Data, 'base64')
          : MINIMAL_WAV_BUFFER;
        const assetId = crypto.randomUUID();
        const asset: MockAudioAsset = {
          id: assetId,
          assetKey,
          publicUrl: `${SUPABASE_ORIGIN}/storage/v1/object/public/test-audio/${assetKey}.wav`,
          language: (body.language ?? 'en') as 'en' | 'vi' | 'bilingual',
          sourceMode: 'custom_upload',
          textSha256: null,
          bytes,
          mimeType,
        };
        state.audioAssets.set(assetId, asset);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            asset: {
              id: asset.id,
              assetKey: asset.assetKey,
              publicUrl: asset.publicUrl,
              language: asset.language,
              sourceMode: 'custom_upload',
            },
          }),
        });
        return;
      }

      const attachJoinedAudio = (
        rec: MockNarrationRecord
      ): MockNarrationRecord => {
        const assetEn = rec.audioAssetIdEn
          ? state.audioAssets.get(rec.audioAssetIdEn)
          : undefined;
        const assetVi = rec.audioAssetIdVi
          ? state.audioAssets.get(rec.audioAssetIdVi)
          : undefined;
        return {
          ...rec,
          audioUrlEn: assetEn?.publicUrl ?? rec.audioUrlEn ?? null,
          assetSha256En: assetEn?.textSha256 ?? rec.assetSha256En ?? null,
          audioUrlVi: assetVi?.publicUrl ?? rec.audioUrlVi ?? null,
          assetSha256Vi: assetVi?.textSha256 ?? rec.assetSha256Vi ?? null,
        };
      };

      if (action === 'upsertPackageConfig') {
        const packageId = String(body.packageId ?? '');
        const targetType = String(
          body.targetType ?? 'test_intro'
        ) as MockNarrationRecord['targetType'];
        const levelOrModeKey =
          typeof body.levelOrModeKey === 'string' && body.levelOrModeKey
            ? body.levelOrModeKey
            : null;
        const customTextEn = String(body.customTextEn ?? '');
        const customTextVi = String(body.customTextVi ?? '');
        const idx = state.packageConfigs.findIndex(
          (r) =>
            r.packageId === packageId &&
            r.targetType === targetType &&
            (r.levelOrModeKey || null) === levelOrModeKey
        );
        const nextRec = attachJoinedAudio({
          id: idx >= 0 ? state.packageConfigs[idx].id : crypto.randomUUID(),
          scope: 'package',
          packageId,
          targetType,
          levelOrModeKey,
          enabled: body.enabled !== false,
          audioSourceMode:
            body.audioSourceMode === 'custom_upload' ? 'custom_upload' : 'tts',
          customTextEn,
          customTextVi,
          audioAssetIdEn:
            typeof body.audioAssetIdEn === 'string'
              ? body.audioAssetIdEn
              : null,
          audioUrlEn: null,
          textSha256En: sha256(customTextEn),
          assetSha256En: null,
          audioAssetIdVi:
            typeof body.audioAssetIdVi === 'string'
              ? body.audioAssetIdVi
              : null,
          audioUrlVi: null,
          textSha256Vi: sha256(customTextVi),
          assetSha256Vi: null,
          updatedAt: new Date().toISOString(),
        });
        if (idx >= 0) {
          state.packageConfigs[idx] = nextRec;
        } else {
          state.packageConfigs.push(nextRec);
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, config: nextRec }),
        });
        return;
      }

      if (action === 'upsertSessionOverride') {
        const sessionId = String(body.sessionId ?? '');
        const targetType = String(
          body.targetType ?? 'test_intro'
        ) as MockNarrationRecord['targetType'];
        const levelOrModeKey =
          typeof body.levelOrModeKey === 'string' && body.levelOrModeKey
            ? body.levelOrModeKey
            : null;
        const customTextEn = String(body.customTextEn ?? '');
        const customTextVi = String(body.customTextVi ?? '');
        const idx = state.sessionOverrides.findIndex(
          (r) =>
            r.sessionId === sessionId &&
            r.targetType === targetType &&
            (r.levelOrModeKey || null) === levelOrModeKey
        );
        const nextRec = attachJoinedAudio({
          id: idx >= 0 ? state.sessionOverrides[idx].id : crypto.randomUUID(),
          scope: 'session',
          sessionId,
          targetType,
          levelOrModeKey,
          enabled: body.enabled !== false,
          audioSourceMode:
            body.audioSourceMode === 'custom_upload' ? 'custom_upload' : 'tts',
          customTextEn,
          customTextVi,
          audioAssetIdEn:
            typeof body.audioAssetIdEn === 'string'
              ? body.audioAssetIdEn
              : null,
          audioUrlEn: null,
          textSha256En: sha256(customTextEn),
          assetSha256En: null,
          audioAssetIdVi:
            typeof body.audioAssetIdVi === 'string'
              ? body.audioAssetIdVi
              : null,
          audioUrlVi: null,
          textSha256Vi: sha256(customTextVi),
          assetSha256Vi: null,
          updatedAt: new Date().toISOString(),
        });
        if (idx >= 0) {
          state.sessionOverrides[idx] = nextRec;
        } else {
          state.sessionOverrides.push(nextRec);
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, override: nextRec }),
        });
        return;
      }
    }

    // 5. RPCs
    if (
      pathname === '/rest/v1/rpc/admin_list_account_student_counts' &&
      method === 'POST'
    ) {
      const counts = new Map<string, number>();
      for (const s of state.students) {
        counts.set(s.teacher_id, (counts.get(s.teacher_id) ?? 0) + 1);
      }
      const rows = Array.from(counts.entries()).map(
        ([teacher_id, student_count]) => ({ teacher_id, student_count })
      );
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
      return;
    }

    if (
      pathname === '/rest/v1/rpc/get_red_secondary_screen_state' &&
      method === 'POST'
    ) {
      const body = parseJsonBody();
      const runId = String(body.p_run_id ?? '');
      const shareToken = String(body.p_share_token ?? '');
      const row = state.redSyncStates.get(runId);
      if (
        !row ||
        shareToken.length < 16 ||
        row.share_token !== shareToken
      ) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            run_id: row.run_id,
            level: row.level,
            mode: row.mode,
            prompt_language: row.prompt_language ?? (row.mode <= 4 ? 'en' : 'vi'),
            current_item_index: row.current_item_index,
            hint_count: row.hint_count,
            active_hints_json: row.active_hints_json,
            status: row.status,
            updated_at: row.updated_at,
          },
        ]),
      });
      return;
    }

    // 6. REST tables
    if (pathname === '/rest/v1/profiles' && method === 'GET') {
      const idFilter = url.searchParams.get('id');
      if (idFilter?.startsWith('eq.')) {
        const targetId = idFilter.slice(3);
        const acc = state.accounts.find((a) => a.id === targetId);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            acc
              ? {
                  id: acc.id,
                  username: acc.username,
                  display_name: acc.name,
                  role: acc.role,
                  status: acc.status,
                  created_at: acc.createdAt,
                }
              : null
          ),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          state.accounts.map((acc) => ({
            id: acc.id,
            username: acc.username,
            display_name: acc.name,
            role: acc.role,
            status: acc.status,
            created_at: acc.createdAt,
          }))
        ),
      });
      return;
    }

    if (pathname === '/rest/v1/teacher_module_permissions' && method === 'GET') {
      const teacherFilter = url.searchParams.get('teacher_id');
      const targetTeacherId = teacherFilter?.startsWith('eq.')
        ? teacherFilter.slice(3)
        : null;
      const rows: Array<{
        teacher_id: string;
        module_key: ModuleKey;
        enabled: boolean;
      }> = [];
      for (const acc of state.accounts) {
        if (acc.role !== 'teacher') continue;
        if (targetTeacherId && acc.id !== targetTeacherId) continue;
        for (const key of ['green_test', 'red_test', 'blue_test'] as const) {
          rows.push({
            teacher_id: acc.id,
            module_key: key,
            enabled: acc.modulePermissions[key] === true,
          });
        }
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
      return;
    }

    if (pathname === '/rest/v1/students') {
      if (method === 'GET') {
        const teacherFilter = url.searchParams.get('teacher_id');
        const tid = teacherFilter?.startsWith('eq.')
          ? teacherFilter.slice(3)
          : null;
        const rows = tid
          ? state.students.filter((s) => s.teacher_id === tid)
          : state.students;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rows),
        });
        return;
      }
      if (method === 'POST') {
        const body = parseJsonBody();
        const created = {
          id: crypto.randomUUID(),
          teacher_id: String(body.teacher_id ?? authUserId ?? DEFAULT_TEACHER_ID),
          name: String(body.name ?? 'Student'),
          created_at: new Date().toISOString(),
        };
        state.students.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify(created),
        });
        return;
      }
    }

    if (pathname === '/rest/v1/scoring_sessions') {
      if (method === 'GET') {
        const teacherFilter = url.searchParams.get('teacher_id');
        const tid = teacherFilter?.startsWith('eq.')
          ? teacherFilter.slice(3)
          : null;
        const rows = tid
          ? state.sessions.filter((s) => s.teacher_id === tid)
          : state.sessions;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rows),
        });
        return;
      }
      if (method === 'POST' || method === 'PATCH') {
        const raw = request.postDataJSON();
        const list = Array.isArray(raw) ? raw : [raw];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const row = item as Record<string, unknown>;
          const idx = state.sessions.findIndex((s) => s.id === row.id);
          if (idx >= 0) {
            state.sessions[idx] = { ...state.sessions[idx], ...row };
          } else {
            state.sessions.push(row);
          }
        }
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
      if (method === 'DELETE') {
        const idFilter = url.searchParams.get('id');
        if (idFilter?.startsWith('eq.')) {
          const targetId = idFilter.slice(3);
          state.sessions = state.sessions.filter((s) => s.id !== targetId);
          state.attempts = state.attempts.filter(
            (a) => a.session_id !== targetId
          );
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
    }

    if (pathname === '/rest/v1/scoring_attempts') {
      if (method === 'GET') {
        const teacherFilter = url.searchParams.get('teacher_id');
        const tid = teacherFilter?.startsWith('eq.')
          ? teacherFilter.slice(3)
          : null;
        const rows = tid
          ? state.attempts.filter((a) => a.teacher_id === tid)
          : state.attempts;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(rows),
        });
        return;
      }
      if (method === 'POST' || method === 'PATCH') {
        const raw = request.postDataJSON();
        const list = Array.isArray(raw) ? raw : [raw];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const row = item as Record<string, unknown>;
          const idx = state.attempts.findIndex(
            (a) =>
              a.session_id === row.session_id &&
              a.student_id === row.student_id &&
              a.question_number === row.question_number
          );
          if (idx >= 0) {
            state.attempts[idx] = { ...state.attempts[idx], ...row };
          } else {
            state.attempts.push(row);
          }
        }
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
      if (method === 'DELETE') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
    }

    if (pathname === '/rest/v1/test_packages' && method === 'GET') {
      if (!state.usePersistedPackages) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
      const modFilter = url.searchParams.get('module_key');
      const modKey = modFilter?.startsWith('eq.') ? modFilter.slice(3) : null;
      const rows = modKey
        ? state.packages.filter((p) => p.module_key === modKey)
        : state.packages;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
      return;
    }

    if (pathname === '/rest/v1/test_items' && method === 'GET') {
      // Return empty so client cleanly falls back to local 24-level preview catalog
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
      return;
    }

    if (
      pathname === '/rest/v1/test_package_narration_configs' &&
      method === 'GET'
    ) {
      const pkgFilter = url.searchParams.get('package_id');
      const pkgId = pkgFilter?.startsWith('eq.') ? pkgFilter.slice(3) : null;
      const rows = state.packageConfigs
        .filter((r) => !pkgId || r.packageId === pkgId)
        .map((r) => ({
          id: r.id,
          package_id: r.packageId,
          target_type: r.targetType,
          level_or_mode_key: r.levelOrModeKey,
          enabled: r.enabled,
          audio_source_mode: r.audioSourceMode,
          custom_text_en: r.customTextEn,
          custom_text_vi: r.customTextVi,
          audio_asset_id_en: r.audioAssetIdEn,
          text_sha256_en: r.textSha256En,
          audio_asset_id_vi: r.audioAssetIdVi,
          text_sha256_vi: r.textSha256Vi,
          updated_at: r.updatedAt,
          audio_en: r.audioUrlEn
            ? { public_url: r.audioUrlEn, text_sha256: r.assetSha256En }
            : null,
          audio_vi: r.audioUrlVi
            ? { public_url: r.audioUrlVi, text_sha256: r.assetSha256Vi }
            : null,
        }));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
      return;
    }

    if (
      pathname === '/rest/v1/test_session_narration_overrides' &&
      method === 'GET'
    ) {
      const sessFilter = url.searchParams.get('session_id');
      const sessId = sessFilter?.startsWith('eq.') ? sessFilter.slice(3) : null;
      const rows = state.sessionOverrides
        .filter((r) => !sessId || r.sessionId === sessId)
        .map((r) => ({
          id: r.id,
          session_id: r.sessionId,
          target_type: r.targetType,
          level_or_mode_key: r.levelOrModeKey,
          enabled: r.enabled,
          audio_source_mode: r.audioSourceMode,
          custom_text_en: r.customTextEn,
          custom_text_vi: r.customTextVi,
          audio_asset_id_en: r.audioAssetIdEn,
          text_sha256_en: r.textSha256En,
          audio_asset_id_vi: r.audioAssetIdVi,
          text_sha256_vi: r.textSha256Vi,
          updated_at: r.updatedAt,
          audio_en: r.audioUrlEn
            ? { public_url: r.audioUrlEn, text_sha256: r.assetSha256En }
            : null,
          audio_vi: r.audioUrlVi
            ? { public_url: r.audioUrlVi, text_sha256: r.assetSha256Vi }
            : null,
        }));
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(rows),
      });
      return;
    }

    if (pathname === '/rest/v1/test_run_sync_state') {
      if (method === 'POST' || method === 'PATCH') {
        const raw = request.postDataJSON();
        const list = Array.isArray(raw) ? raw : [raw];
        for (const item of list) {
          if (!item || typeof item !== 'object') continue;
          const row = item as MockRedSyncRow;
          if (row.run_id && row.share_token) {
            state.redSyncStates.set(row.run_id, row);
          }
        }
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });
}

test.describe('Chunks Test System (Green / Red / Blue), Permissions & Narration (Mocked Supabase)', () => {
  test('1. Permissions & Gating (R2): Admin full access, Teacher defaults OFF/OFF/OFF, route guard, and live toggle grant', async ({
    page,
  }) => {
    const state = createMockDbState();
    await installMockSupabaseRoutes(page, state);

    // 1. Admin logs in -> sees Full Access (Admin) on own row
    await loginAs(page, 'admin', 'AdminPass123!');
    const adminRow = getAccountRow(page, 'admin');
    await expect(adminRow).toBeVisible();
    await expect(adminRow.getByText('Full Access (Admin)')).toBeVisible();

    // 2. Admin creates a new Teacher -> initializes Green=OFF, Red=OFF, Blue=OFF
    const newTeacherUser = 'e2e.teacher1';
    const newTeacherPass = 'TeacherPass123!';
    const createSection = page.locator('section', {
      has: page.getByRole('heading', { name: 'Create Account' }),
    });
    await createSection.getByLabel(/full name/i).fill('E2E Teacher One');
    await createSection.getByLabel(/username/i).fill(newTeacherUser);
    await createSection.getByLabel(/password/i).fill(newTeacherPass);
    await createSection.getByLabel(/role/i).selectOption('teacher');
    await createSection.getByRole('button', { name: 'Create Account' }).click();

    const teacherRow = getAccountRow(page, newTeacherUser);
    await expect(teacherRow).toBeVisible({ timeout: 15_000 });
    for (const label of ['Green', 'Red', 'Blue']) {
      await expect(
        teacherRow.getByRole('button', { name: `Toggle ${label} for ${newTeacherUser}` })
      ).toHaveAttribute('aria-pressed', 'false');
    }

    // 3. Teacher logs in with all 3 disabled -> nav & launcher hide test modules; /teacher/tests/green blocked
    await signOutCleanly(page);
    await loginAs(page, newTeacherUser, newTeacherPass);

    const mobileNav = page.getByRole('navigation', { name: 'Mobile section navigation' });
    await expect(mobileNav.getByRole('button', { name: /green test/i })).toHaveCount(0);
    await expect(mobileNav.getByRole('button', { name: /red test/i })).toHaveCount(0);
    await expect(mobileNav.getByRole('button', { name: /blue test/i })).toHaveCount(0);

    await switchMobileSection(page, 'Live Session');
    await expect(page.getByRole('heading', { name: 'Live Session Launcher' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Session mode selector' })).toHaveCount(0);

    // Direct route access to /teacher/tests/green is blocked
    await page.goto('/teacher/tests/green');
    const denied = page.getByTestId('module-access-denied');
    await expect(denied).toBeVisible({ timeout: 15_000 });
    await expect(denied).toContainText('Access Denied');
    await denied.getByRole('button', { name: 'Back to My Students' }).click();
    await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();

    // 4. Admin enables Green, Red, Blue ON for Teacher -> Teacher gains access
    await signOutCleanly(page);
    await loginAs(page, 'admin', 'AdminPass123!');
    const targetRow = getAccountRow(page, newTeacherUser);
    for (const label of ['Green', 'Red', 'Blue']) {
      const btn = targetRow.getByRole('button', {
        name: `Toggle ${label} for ${newTeacherUser}`,
      });
      await btn.click();
      await expect(btn).toHaveAttribute('aria-pressed', 'true');
    }

    await signOutCleanly(page);
    await loginAs(page, newTeacherUser, newTeacherPass);
    await expect(mobileNav.getByRole('button', { name: /green test/i })).toBeVisible();
    await expect(mobileNav.getByRole('button', { name: /red test/i })).toBeVisible();
    await expect(mobileNav.getByRole('button', { name: /blue test/i })).toBeVisible();

    await switchMobileSection(page, 'Live Session');
    const modeSelector = page.getByRole('group', { name: 'Session mode selector' });
    await expect(modeSelector).toBeVisible();
    await expect(modeSelector.getByRole('button', { name: 'Green Test' })).toBeVisible();
    await expect(modeSelector.getByRole('button', { name: 'Red Test' })).toBeVisible();
    await expect(modeSelector.getByRole('button', { name: 'Blue Test' })).toBeVisible();

    await page.goto('/teacher/tests/green');
    await expect(page.getByTestId('module-access-denied')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Green Test Launcher' })).toBeVisible();
  });

  test('2. Admin Narration Controls (R4): Package Configs & Session Overrides, toggle ON/OFF, text edit, custom WAV upload without STALE, and audio preview', async ({
    page,
  }) => {
    const state = createMockDbState({ usePersistedPackages: true });
    await installMockSupabaseRoutes(page, state);

    await loginAs(page, 'admin', 'AdminPass123!');
    await switchMobileNavSection(page, 'Narration & Tests');
    await expect(page.getByRole('heading', { name: /Narration & Test Cues/i })).toBeVisible();

    // Verify all 3 cue target types exist (test_intro, session_intro, test_endtro)
    await expect(page.getByRole('button', { name: /Test Intro/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Session Intro/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Test Endtro/i })).toBeVisible();

    // Toggle Cue ON -> OFF -> ON
    const cueSwitch = page.getByRole('switch', { name: 'Enable narration cue' });
    await expect(cueSwitch).toHaveAttribute('aria-checked', 'true');
    await cueSwitch.click();
    await expect(cueSwitch).toHaveAttribute('aria-checked', 'false');
    await cueSwitch.click();
    await expect(cueSwitch).toHaveAttribute('aria-checked', 'true');

    // Edit EN/VI script text on test_intro
    await page.locator('#narration-text-en').fill('Welcome to Green Test Focus.');
    await page.locator('#narration-text-vi').fill('Chào mừng đến với bài kiểm tra Green.');

    // Switch to Custom Audio Upload and upload minimal valid WAV bytes
    await page.getByRole('button', { name: 'Custom Audio Upload' }).click();
    await page
      .locator('input[aria-label="Upload EN custom audio"]')
      .setInputFiles({
        name: 'custom-intro.wav',
        mimeType: 'audio/wav',
        buffer: MINIMAL_WAV_BUFFER,
      });

    // Preview Audio (EN) & Custom Audio badge MUST appear and STALE MUST NEVER appear for custom_upload
    const previewBtn = page.getByRole('button', { name: 'Preview Audio (EN)' });
    await expect(previewBtn).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Custom Audio', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('STALE', { exact: true })).toHaveCount(0);

    const rulesSection = page.locator('section', {
      has: page.getByRole('heading', { name: 'Configured Package Rules' }),
    });
    await expect(rulesSection.getByText('Test Intro')).toBeVisible();

    // Preview Audio (EN) plays cleanly without error alert
    await previewBtn.click();
    await expect(page.getByRole('alert')).toHaveCount(0);

    // Verify Session Intro (Mode & Level selectors)
    await page.getByRole('button', { name: /Session Intro/i }).click();
    await expect(page.getByLabel('Session Intro Mode')).toBeVisible();
    await page.getByRole('button', { name: 'Level (1–24)' }).click();
    await expect(page.getByLabel('Session Intro Level')).toBeVisible();

    // Verify Test Endtro + Session Overrides tab
    await page.getByRole('tab', { name: 'Session Overrides' }).click();
    await page.locator('#narration-session-select').selectOption(SEED_SESSION_ID);
    await page.getByRole('button', { name: /Test Endtro/i }).click();
    await page.locator('#narration-text-en').fill('Session override endtro EN.');
    await page.getByRole('button', { name: 'Save Narration Config' }).click();
    const overridesSection = page.locator('section', {
      has: page.getByRole('heading', { name: 'Configured Session Overrides' }),
    });
    await expect(overridesSection.getByText('1 saved')).toBeVisible({
      timeout: 15_000,
    });
    await expect(overridesSection.getByText('Test Endtro')).toBeVisible();
  });

  test('3. 24-Level Test Runner (Green / Blue / Red) & Red Secondary Screen in isolated context (R3)', async ({
    browser,
    page,
  }) => {
    const state = createMockDbState({
      usePersistedPackages: false,
      defaultTeacherPermissions: {
        green_test: true,
        red_test: true,
        blue_test: true,
      },
    });
    await installMockSupabaseRoutes(page, state);

    await loginAs(page, 'teacher.seeded', 'TeachPass123!');

    // =========================================================================
    // Part A: Green Test (1 student enforced, EN/VI bilingual, manual-read-direct, options, 4 items -> endtro -> Finish & Save)
    // =========================================================================
    await switchMobileNavSection(page, 'Green Test');
    await expect(page.getByRole('heading', { name: 'Green Test Launcher' })).toBeVisible();
    await expect(page.getByText('1 / 1 selected')).toBeVisible();

    // Verify runner option switches on Launcher
    await expect(page.getByRole('switch', { name: /Item Number Prefix/i })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: /Color Feedback Sound/i })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('switch', { name: /Auto-Advance/i })).toHaveAttribute('aria-checked', 'true');

    await page.getByRole('button', { name: 'Start Green Test' }).click();
    await expect(page.locator('.observe-root')).toBeVisible({ timeout: 15_000 });

    const runnerPanel = page.getByTestId('test-runner-panel');
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'ready');
    await assertLiveBoardFitsViewport(page);
    await assertNoHorizontalOverflow(page);

    await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });

    // Viewport fit at 390x844 in active phase + vertical stack (Observe Dock ON TOP, test-runner-panel BELOW) + decluttered header + footer pill + EN-first display (Level 1)
    await assertLiveBoardFitsViewport(page);
    await assertNoHorizontalOverflow(page);

    const dockLocator = page.getByLabel('Alice Chen primary scoring dock');
    const mobileDockBox = await dockLocator.boundingBox();
    const mobilePanelBox = await runnerPanel.boundingBox();
    expect(mobileDockBox).not.toBeNull();
    expect(mobilePanelBox).not.toBeNull();
    expect(mobileDockBox!.y).toBeLessThan(mobilePanelBox!.y);

    // Also verify vertical stack (Dock strictly ABOVE panel) on desktop viewport (1280x800)
    await page.setViewportSize({ width: 1280, height: 800 });
    await assertLiveBoardFitsViewport(page);
    const desktopDockBox = await dockLocator.boundingBox();
    const desktopPanelBox = await runnerPanel.boundingBox();
    expect(desktopDockBox).not.toBeNull();
    expect(desktopPanelBox).not.toBeNull();
    expect(desktopDockBox!.y).toBeLessThan(desktopPanelBox!.y);
    await page.setViewportSize({ width: 390, height: 844 });
    await assertLiveBoardFitsViewport(page);

    await expect(page.getByTestId('test-module-dot')).toBeVisible();
    await expect(page.getByTestId('preview-catalog-badge')).toHaveCount(0);
    await expect(page.getByTestId('manual-read-direct-badge')).toHaveCount(0);
    await expect(page.getByTestId('footer-level-pill')).toContainText('M1 · 0D');
    await expect(page.getByTestId('footer-question-counter')).toHaveText('Q1/24');
    await expect(page.getByTestId('prompt-sentence-card')).toHaveAttribute(
      'data-prompt-order',
      'en-first'
    );
    await expect(page.getByTestId('prompt-primary-line')).toContainText(
      'She looked calm and professional at work.'
    );
    await expect(page.getByTestId('prompt-secondary-line')).toContainText(
      'Cô ấy trông rất bình tĩnh và chuyên nghiệp.'
    );

    // Runner option toggles are moved OUT of main canvas into Left Rail / Mobile Drawer
    for (const optName of ['# Prefix', 'Color Sound', 'Auto-Advance']) {
      await expect(runnerPanel.getByRole('button', { name: optName })).toHaveCount(0);
    }

    // Score Q1 (Purple) -> automatically advances to Q2/24 while staying 'active'
    await scorePrimary(page, 'Alice Chen', 'Purple');
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });
    await expect(page.getByTestId('footer-question-counter')).toHaveText('Q2/24');

    // Open mobile drawer -> verify NO duplicate 1..4 dot heatmap, unified colored 1..24 dimension grid (Q1 colored purple), runner options, narration cues
    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
    await expect(page.getByTestId('observe-dot-heatmap')).toHaveCount(0);
    const railSetup = page.getByTestId('test-rail-setup');
    await expect(railSetup).toBeVisible();
    for (const optName of ['# Prefix', 'Color Sound', 'Auto-Advance']) {
      await expect(railSetup.getByRole('button', { name: optName })).toHaveAttribute(
        'aria-pressed',
        'true'
      );
    }
    await expect(railSetup.getByRole('button', { name: 'Intro', exact: true })).toBeVisible();
    await expect(railSetup.getByRole('button', { name: 'Session', exact: true })).toBeVisible();
    await expect(railSetup.getByRole('button', { name: 'Endtro', exact: true })).toBeVisible();

    const dimList = page.getByTestId('rail-dimension-list');
    await expect(dimList).toBeVisible();
    for (const dim of ['0D', '1D', '2D', '3D', '4D', '5D', '6D', '7D']) {
      await expect(dimList.getByTestId(`rail-dim-group-${dim}`)).toBeVisible();
    }
    await expect(dimList.getByTestId('rail-level-btn-1')).toHaveText('1');
    await expect(dimList.getByTestId('rail-level-btn-1')).toHaveAttribute(
      'data-attempt-color',
      'purple'
    );
    await expect(dimList.getByTestId('rail-level-btn-13')).toHaveText('13');
    await expect(dimList.getByTestId('rail-level-btn-24')).toHaveText('24');

    // Single-start continuous run: 1-click jump to Q13 stays 'active' (NO Start Test button again!) & updates VI-first ordering + footer pill
    await dimList.getByTestId('rail-level-btn-13').click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });
    await expect(runnerPanel.getByRole('button', { name: 'Start Test' })).toHaveCount(0);
    await expect(page.getByTestId('footer-level-pill')).toContainText('M5 · 4D');
    await expect(page.getByTestId('footer-question-counter')).toHaveText('Q13/24');
    await expect(page.getByTestId('prompt-sentence-card')).toHaveAttribute(
      'data-prompt-order',
      'vi-first'
    );
    await expect(page.getByTestId('prompt-primary-line')).toContainText(
      'Nhà phân tích vừa kiểm chứng giả thuyết mới.'
    );
    await expect(page.getByTestId('prompt-secondary-line')).toContainText(
      'The analyst tested a new sales hypothesis.'
    );

    // Jump to final Q24 and score it -> reaches 'endtro' phase -> Finish & Save
    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
    await page.getByTestId('rail-level-btn-24').click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });
    await expect(page.getByTestId('footer-level-pill')).toContainText('M8 · 7D');
    await expect(page.getByTestId('footer-question-counter')).toHaveText('Q24/24');
    await scorePrimary(page, 'Alice Chen', 'Purple');

    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'endtro', { timeout: 10_000 });
    await expect(page.getByTestId('test-endtro-card')).toContainText('Test Complete');
    await saveTestSessionViaSummary(page);

    // =========================================================================
    // Part B: Blue Test (1:1 Green parity, speed slider inside Left Rail / Drawer defaulting to 1.5x, max 3.0x)
    // =========================================================================
    await switchMobileNavSection(page, 'Blue Test');
    await expect(page.getByRole('heading', { name: 'Blue Test Launcher' })).toBeVisible();
    await page.getByRole('button', { name: 'Start Blue Test' }).click();
    await expect(page.locator('.observe-root')).toBeVisible({ timeout: 15_000 });

    await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active');

    // Verify 1:1 Green item content parity & NO speed popover clutter in main canvas
    await expect(runnerPanel).toContainText('She looked calm and professional at work.');
    await expect(runnerPanel).toContainText('Cô ấy trông rất bình tĩnh và chuyên nghiệp.');
    await expect(runnerPanel.getByTestId('blue-speed-button')).toHaveCount(0);

    // Open mobile drawer -> verify Blue speed slider defaults to 1.5x and adjusts smoothly up to 3.0x
    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
    const speedSlider = page.getByTestId('blue-speed-slider');
    await expect(speedSlider).toBeVisible();
    await expect(speedSlider).toHaveValue('1.5');
    await expect(page.getByTestId('blue-speed-value')).toHaveText('1.5x');

    await speedSlider.fill('3');
    await expect(page.getByTestId('blue-speed-value')).toHaveText('3.0x');
    await page.getByRole('button', { name: 'Close learner rail' }).click();

    await discardSessionViaSummary(page);

    // =========================================================================
    // Part C: Red Test (Level 10 / CVR=7 / 4 hints, Hint 2 POS detail badge, 1.0s pause) + Second Isolated Browser Context
    // =========================================================================
    await switchMobileNavSection(page, 'Red Test');
    await expect(page.getByRole('heading', { name: 'Red Test Launcher' })).toBeVisible();
    await page.locator('#test-level-select').selectOption('10');
    await expect(page.getByText('4 hints')).toBeVisible();

    await page.getByRole('button', { name: 'Start Red Test' }).click();
    await expect(page.locator('.observe-root')).toBeVisible({ timeout: 15_000 });

    await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active');

    // Verify 4 hints on Teacher screen (S1-RED-10), Hint 2 POS detail badge, and 1.0s pause indicator
    await expect(page.getByTestId('red-pause-indicator')).toContainText('1.0s (1000ms) pause between hints');
    await expect(page.getByTestId('red-hint-1')).toContainText('Experience');
    await expect(page.getByTestId('red-hint-2')).toContainText('rebuild');
    await expect(page.getByTestId('red-hint-detail-2')).toHaveText('Verb');
    await expect(page.getByTestId('red-hint-3')).toContainText('although');
    await expect(page.getByTestId('red-hint-4')).toContainText('breakthrough');

    // Extract share URL from the bottom footer bar and open in a second isolated browser context (no teacher auth, no shared localStorage)
    const footerRedShare = page.getByTestId('footer-red-share');
    await expect(footerRedShare).toBeVisible();
    const shareHref = await footerRedShare
      .getByRole('link', { name: 'Open Student Hint Screen' })
      .getAttribute('href');
    expect(shareHref).toMatch(/\/shared\/red\/.+\?token=.+/);

    const studentContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await installMockSupabaseRoutes(studentContext, state);
    const studentPage = await studentContext.newPage();

    try {
      await studentPage.goto(shareHref!);
      const secondaryRoot = studentPage.getByTestId('red-secondary-screen');
      await expect(secondaryRoot).toBeVisible({ timeout: 15_000 });
      await expect(secondaryRoot).toHaveAttribute('data-sync-status', 'active', {
        timeout: 15_000,
      });

      // Verify exact 4 hints + Hint 2 POS detail on student screen
      await expect(studentPage.getByTestId('secondary-hint-1')).toContainText('Experience');
      await expect(studentPage.getByTestId('secondary-hint-2')).toContainText('rebuild');
      await expect(studentPage.getByTestId('secondary-hint-detail-2')).toHaveText('Verb');
      await expect(studentPage.getByTestId('secondary-hint-3')).toContainText('although');
      await expect(studentPage.getByTestId('secondary-hint-4')).toContainText('breakthrough');

      // Verify zero answers, zero translations, and zero teacher color dots/scores exposed
      await expect(secondaryRoot).not.toContainText('Trải nghiệm');
      await expect(secondaryRoot).not.toContainText('Purple');
      await expect(secondaryRoot).not.toContainText('RFC');
      await expect(secondaryRoot).not.toContainText('%c');
      await expect(studentPage.getByLabel(/scoring dock/i)).toHaveCount(0);

      // Advance Teacher from Q10 -> Q11 -> verify student companion updates automatically
      await scorePrimary(page, 'Alice Chen', 'Purple');
      await expect(page.getByTestId('footer-question-counter')).toHaveText('Q11/24');
      await expect(studentPage.getByTestId('secondary-hint-1')).toContainText(
        'Campfire',
        { timeout: 10_000 }
      );
      await expect(studentPage.getByTestId('secondary-hint-detail-2')).toHaveText('Verb');
      await expect(secondaryRoot).not.toContainText('Lửa trại');

      // Jump to Q24 and score it -> reaches endtro & companion updates to 'completed'
      await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
      await page.getByTestId('rail-level-btn-24').click();
      await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });
      await scorePrimary(page, 'Alice Chen', 'Purple');
      await expect(runnerPanel).toHaveAttribute('data-test-phase', 'endtro', {
        timeout: 10_000,
      });
      await expect(secondaryRoot).toHaveAttribute('data-sync-status', 'completed', {
        timeout: 10_000,
      });
      await expect(secondaryRoot).toHaveAttribute('data-prompt-language', 'vi');
      await expect(secondaryRoot).toContainText('Hoàn thành');
      await expect(secondaryRoot).toContainText('Đã hoàn thành bài kiểm tra Red.');
    } finally {
      await studentContext.close();
    }

    await saveTestSessionViaSummary(page);
  });

  test('4. R1 Result vs Analysis Separation: Structured 24Q tests route to Test Results and stay isolated from Live Observe Analysis', async ({
    page,
  }) => {
    const state = createMockDbState({
      usePersistedPackages: false,
      defaultTeacherPermissions: {
        green_test: true,
        red_test: true,
        blue_test: true,
      },
    });
    await installMockSupabaseRoutes(page, state);

    await loginAs(page, 'teacher.seeded', 'TeachPass123!');

    // Verify seeded Green test session is in Test Results and NOT in Analysis
    await switchMobileSection(page, 'Analysis');
    await expect(page.getByRole('heading', { name: /^Analysis\s*·/i })).toBeVisible();
    await expect(page.getByText('Seeded Green Set 1 L1')).toHaveCount(0);

    await switchMobileSection(page, 'Test Results');
    await expect(page.getByRole('heading', { name: /^Test Results\s*·/i })).toBeVisible();
    await expect(page.getByRole('row', { name: /Seeded Green Set 1 L1/i })).toBeVisible();

    // Run a Live Observe session -> Finish & Save must route to /teacher/analysis
    await launchLiveSession(page, ['Alice Chen'], 'Live Observe Separation Run');
    await scorePrimary(page, 'Alice Chen', 'Purple');
    await saveSessionViaSummary(page);
    await expect(page).toHaveURL(/\/teacher\/analysis/);
    await expect(getBySessionSummaryRow(page, 'Live Observe Separation Run')).toBeVisible();
    await expect(page.getByText('Seeded Green Set 1 L1')).toHaveCount(0);

    // Run a Green Test -> Finish & Save must route to /teacher/results and NOT pollute Analysis
    await switchMobileNavSection(page, 'Green Test');
    await page.getByLabel(/Session Title/i).fill('Green Separation Run');
    await page.getByRole('button', { name: 'Start Green Test' }).click();
    const runnerPanel = page.getByTestId('test-runner-panel');
    await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });
    await scorePrimary(page, 'Alice Chen', 'Purple');
    await saveTestSessionViaSummary(page);

    await expect(page).toHaveURL(/\/teacher\/results/);
    await expect(page.getByRole('row', { name: /Green Separation Run/i })).toBeVisible();
    await expect(page.getByText('Live Observe Separation Run')).toHaveCount(0);

    await switchMobileSection(page, 'Analysis');
    await expect(page.getByRole('heading', { name: /^Analysis\s*·/i })).toBeVisible();
    await expect(getBySessionSummaryRow(page, 'Live Observe Separation Run')).toBeVisible();
    await expect(page.getByText('Green Separation Run')).toHaveCount(0);
  });

  test('5. R2 & R3: 0D–7D Dimension Intro Mode Selector + Speaker Mockup & Set Locking Rules', async ({
    page,
  }) => {
    const state = createMockDbState({
      usePersistedPackages: false,
      defaultTeacherPermissions: {
        green_test: true,
        red_test: true,
        blue_test: true,
      },
    });
    await installMockSupabaseRoutes(page, state);

    await loginAs(page, 'teacher.seeded', 'TeachPass123!');
    await switchMobileNavSection(page, 'Green Test');
    await expect(page.getByRole('heading', { name: 'Green Test Launcher' })).toBeVisible();

    // R3 Launcher: Set 1 unlocked, Set 2 & Set 3 locked by default
    const launcherSetGroup = page.getByRole('group', { name: 'Test Set' });
    const launcherSet1 = launcherSetGroup.getByRole('button', { name: 'Set 1' });
    const launcherSet2 = launcherSetGroup.getByRole('button', { name: 'Set 2' });
    const launcherSet3 = launcherSetGroup.getByRole('button', { name: 'Set 3' });
    await expect(launcherSet1).toBeEnabled();
    await expect(launcherSet1).toHaveAttribute('data-set-locked', 'false');
    await expect(launcherSet2).toBeDisabled();
    await expect(launcherSet2).toHaveAttribute('aria-disabled', 'true');
    await expect(launcherSet2).toHaveAttribute('data-set-locked', 'true');
    await expect(launcherSet3).toBeDisabled();
    await expect(launcherSet3).toHaveAttribute('aria-disabled', 'true');
    await expect(launcherSet3).toHaveAttribute('data-set-locked', 'true');

    await page.getByRole('button', { name: 'Start Green Test' }).click();
    await expect(page.locator('.observe-root')).toBeVisible({ timeout: 15_000 });

    // Open mobile learner map drawer and inspect R2 + R3 controls before Start Test
    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();

    // Regression: selector lives ONLY in the rail/drawer, never duplicated inside <main>
    await expect(page.locator('main').getByTestId('dimension-intro-mode-selector')).toHaveCount(0);

    const drawer = page.getByTestId('mobile-learner-drawer');
    const modeSelector = drawer.getByTestId('dimension-intro-mode-selector');
    const dimList = drawer.getByTestId('rail-dimension-list');
    await expect(modeSelector).toBeVisible();
    await expect(dimList).toBeVisible();

    // R2: selector sits directly above the student/dimension card area
    const selectorBox = await modeSelector.boundingBox();
    const cardBox = await dimList.boundingBox();
    expect(selectorBox).not.toBeNull();
    expect(cardBox).not.toBeNull();
    expect(selectorBox!.y).toBeLessThan(cardBox!.y);

    await expect(drawer.getByTestId('dim-intro-mode-auto')).toHaveAttribute('aria-pressed', 'true');
    await expect(drawer.getByTestId('dim-intro-mode-manual')).toHaveAttribute('aria-pressed', 'false');
    await expect(drawer.getByTestId('dim-intro-mode-off')).toHaveAttribute('aria-pressed', 'false');

    // R2: Labels remain strictly 0D–7D and each has a speaker button
    for (const dim of ['0D', '1D', '2D', '3D', '4D', '5D', '6D', '7D']) {
      const group = dimList.getByTestId(`rail-dim-group-${dim}`);
      await expect(group).toBeVisible();
      await expect(group.locator('span').first()).toHaveText(dim);
      await expect(group.getByTestId(`dim-intro-speaker-${dim}`)).toBeEnabled();
    }

    // Trigger 4D mockup intro -> caption appears
    await drawer.getByTestId('dim-intro-speaker-4D').click();
    const caption = drawer.getByTestId('dim-intro-caption');
    await expect(caption).toBeVisible();
    await expect(caption).toContainText('4D');
    await expect(caption).toContainText('CVR 1Ω');
    await expect(caption).toContainText('3 câu hỏi');

    // Switch to 'off' -> disables all 0D–7D speaker buttons and clears caption
    await drawer.getByTestId('dim-intro-mode-off').click();
    await expect(drawer.getByTestId('dim-intro-mode-off')).toHaveAttribute('aria-pressed', 'true');
    for (const dim of ['0D', '1D', '2D', '3D', '4D', '5D', '6D', '7D']) {
      await expect(drawer.getByTestId(`dim-intro-speaker-${dim}`)).toBeDisabled();
    }
    await expect(drawer.getByTestId('dim-intro-caption')).toHaveCount(0);

    // Switch back to 'manual' for clean run
    await drawer.getByTestId('dim-intro-mode-manual').click();
    await expect(drawer.getByTestId('dim-intro-speaker-0D')).toBeEnabled();

    // R3 Rail: Set 2 & Set 3 locked before and after Start Test, while 1..24 level jump works
    const railSetGroup = dimList.getByRole('group', { name: 'Switch test set' });
    await expect(railSetGroup.getByRole('button', { name: 'Set 2' })).toBeDisabled();
    await expect(railSetGroup.getByRole('button', { name: 'Set 3' })).toBeDisabled();

    await page.getByRole('button', { name: 'Close learner rail' }).click();
    const runnerPanel = page.getByTestId('test-runner-panel');
    await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', { timeout: 10_000 });

    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
    await expect(railSetGroup.getByRole('button', { name: 'Set 1' })).toHaveAttribute('aria-pressed', 'true');
    await expect(railSetGroup.getByRole('button', { name: 'Set 2' })).toBeDisabled();
    await expect(railSetGroup.getByRole('button', { name: 'Set 3' })).toBeDisabled();

    // Jumping levels within Set 1 still works cleanly
    await dimList.getByTestId('rail-level-btn-15').click();
    await expect(page.getByTestId('footer-question-counter')).toHaveText('Q15/24');
    await expect(page.getByTestId('footer-level-pill')).toContainText('M5 · 4D');

    // Regression: on desktop (1280x800), exactly 1 dimension-intro-mode-selector exists (strict mode, no .first())
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator('main').getByTestId('dimension-intro-mode-selector')).toHaveCount(0);
    await expect(page.getByTestId('dimension-intro-mode-selector')).toHaveCount(1);
    await expect(page.getByTestId('dimension-intro-mode-selector')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });

    await discardSessionViaSummary(page);
  });

  test('6. R4 Playback Speed Controls: Green & Red default to 1.0x (mobile & desktop fit), Blue keeps 1.5x', async ({
    page,
  }) => {
    const state = createMockDbState({
      usePersistedPackages: false,
      defaultTeacherPermissions: {
        green_test: true,
        red_test: true,
        blue_test: true,
      },
    });
    await installMockSupabaseRoutes(page, state);

    await loginAs(page, 'teacher.seeded', 'TeachPass123!');

    // Verify Green Test Launcher & Runner speed control defaults to 1.0x
    for (const mod of [
      {
        nav: 'Green Test' as const,
        heading: 'Green Test Launcher',
        startBtn: 'Start Green Test',
      },
      {
        nav: 'Red Test' as const,
        heading: 'Red Test Launcher',
        startBtn: 'Start Red Test',
      },
    ]) {
      await switchMobileNavSection(page, mod.nav);
      await expect(page.getByRole('heading', { name: mod.heading })).toBeVisible();
      const launcherSpeed = page.getByTestId('launcher-speed-control');
      await expect(launcherSpeed).toBeVisible();
      await expect(
        launcherSpeed.getByRole('button', { name: /^1(\.0)?x$/ })
      ).toHaveAttribute('aria-pressed', 'true');

      await page.getByRole('button', { name: mod.startBtn }).click();
      const runnerPanel = page.getByTestId('test-runner-panel');
      await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
      await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', {
        timeout: 10_000,
      });

      const footerSpeedBtn = page.getByTestId('test-speed-button');
      await expect(footerSpeedBtn).toBeVisible();
      await expect(footerSpeedBtn).toContainText('1.0x');
      await assertLiveBoardFitsViewport(page);
      await assertNoHorizontalOverflow(page);

      // Open preset cycler and select 1.25x on 390x844 mobile without overflow/clipping
      await footerSpeedBtn.click();
      await expect(page.getByTestId('test-speed-presets')).toBeVisible();
      await page.getByTestId('test-speed-preset-1.25').click();
      await expect(footerSpeedBtn).toContainText('1.25x');
      await assertLiveBoardFitsViewport(page);
      await assertNoHorizontalOverflow(page);

      // Verify rail slider syncs & fits on 1280x800 desktop
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(page.getByTestId('rail-green-red-speed')).toBeVisible();
      await expect(page.getByTestId('green-red-speed-value')).toHaveText('1.25x');
      await assertLiveBoardFitsViewport(page);
      await assertNoHorizontalOverflow(page);

      await page.setViewportSize({ width: 390, height: 844 });
      await discardSessionViaSummary(page);
    }

    // Blue Test still defaults to 1.5x
    await switchMobileNavSection(page, 'Blue Test');
    const blueLauncherSpeed = page.getByTestId('launcher-speed-control');
    await expect(
      blueLauncherSpeed.getByRole('button', { name: '1.5x', exact: true })
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Start Blue Test' }).click();
    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
    await expect(page.getByTestId('rail-blue-speed')).toBeVisible();
    await expect(page.getByTestId('blue-speed-value')).toHaveText('1.5x');
    await page.getByRole('button', { name: 'Close learner rail' }).click();
    await discardSessionViaSummary(page);
  });

  test('7. R5 Red Student Share Screen: Single-Language EN (Q1–12) vs VI (Q13–24) & Placement Matrix Badges', async ({
    browser,
    page,
  }) => {
    const state = createMockDbState({
      usePersistedPackages: false,
      defaultTeacherPermissions: {
        green_test: true,
        red_test: true,
        blue_test: true,
      },
    });
    await installMockSupabaseRoutes(page, state);

    await loginAs(page, 'teacher.seeded', 'TeachPass123!');
    await switchMobileNavSection(page, 'Red Test');
    await page.locator('#test-level-select').selectOption('10');
    await page.getByRole('button', { name: 'Start Red Test' }).click();

    const runnerPanel = page.getByTestId('test-runner-panel');
    await runnerPanel.getByRole('button', { name: 'Start Test' }).click();
    await expect(runnerPanel).toHaveAttribute('data-test-phase', 'active', {
      timeout: 10_000,
    });

    // Verify Level 10 placement badges on Teacher screen: ['start', 'middle', 'middle', 'end']
    await expect(page.getByTestId('red-hint-placement-1')).toHaveText('Start of sentence');
    await expect(page.getByTestId('red-hint-placement-2')).toHaveText('Middle of sentence');
    await expect(page.getByTestId('red-hint-placement-3')).toHaveText('Middle of sentence');
    await expect(page.getByTestId('red-hint-placement-4')).toHaveText('End of sentence');

    const shareHref = await page
      .getByTestId('footer-red-share')
      .getByRole('link', { name: 'Open Student Hint Screen' })
      .getAttribute('href');
    expect(shareHref).toMatch(/\/shared\/red\/.+\?token=.+/);

    const studentContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await installMockSupabaseRoutes(studentContext, state);
    const studentPage = await studentContext.newPage();

    try {
      await studentPage.goto(shareHref!);
      const secondaryRoot = studentPage.getByTestId('red-secondary-screen');
      await expect(secondaryRoot).toHaveAttribute('data-sync-status', 'active', {
        timeout: 15_000,
      });

      // Q10 (EN): strictly English, zero Vietnamese leaks
      await expect(secondaryRoot).toHaveAttribute('data-prompt-language', 'en');
      await expect(secondaryRoot).toContainText('Red Test · Student Hint Screen');
      await expect(secondaryRoot).toContainText('4 Hints');
      await expect(studentPage.getByTestId('secondary-hint-placement-1')).toHaveText('Start of sentence');
      await expect(studentPage.getByTestId('secondary-hint-placement-2')).toHaveText('Middle of sentence');
      await expect(studentPage.getByTestId('secondary-hint-placement-3')).toHaveText('Middle of sentence');
      await expect(studentPage.getByTestId('secondary-hint-placement-4')).toHaveText('End of sentence');
      for (const viLeak of ['Đầu câu', 'Giữa câu', 'Cuối câu', 'Gợi ý', 'Đang làm', 'Động từ']) {
        await expect(secondaryRoot).not.toContainText(viLeak);
      }

      // Jump to Q22 (VI, 4 hints: ['start', 'start', 'middle', 'end']) -> strict Vietnamese rendering
      await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
      await page.getByTestId('rail-level-btn-22').click();
      await expect(page.getByTestId('footer-question-counter')).toHaveText('Q22/24');
      await expect(page.getByTestId('red-hint-placement-1')).toHaveText('Đầu câu');
      await expect(page.getByTestId('red-hint-placement-2')).toHaveText('Đầu câu');
      await expect(page.getByTestId('red-hint-placement-3')).toHaveText('Giữa câu');
      await expect(page.getByTestId('red-hint-placement-4')).toHaveText('Cuối câu');

      await expect(secondaryRoot).toHaveAttribute('data-prompt-language', 'vi', {
        timeout: 10_000,
      });
      await expect(secondaryRoot).toContainText('Bài kiểm tra Red · Màn hình Gợi ý');
      await expect(secondaryRoot).toContainText('Chế độ 8 · Cấp độ 22 · Câu 22');
      await expect(studentPage.getByTestId('red-sync-status-pill')).toHaveText('Đang làm');
      await expect(secondaryRoot).toContainText('4 Gợi ý');
      await expect(studentPage.getByTestId('secondary-hint-detail-2')).toHaveText('Động từ');
      await expect(studentPage.getByTestId('secondary-hint-placement-1')).toHaveText('Đầu câu');
      await expect(studentPage.getByTestId('secondary-hint-placement-2')).toHaveText('Đầu câu');
      await expect(studentPage.getByTestId('secondary-hint-placement-3')).toHaveText('Giữa câu');
      await expect(studentPage.getByTestId('secondary-hint-placement-4')).toHaveText('Cuối câu');

      // Zero English UI labels or translations on Vietnamese student screen
      for (const enLeak of [
        'Student Hint Screen',
        'Hints',
        'Start of sentence',
        'Middle of sentence',
        'End of sentence',
        'Word types',
        'Logic word',
        'Fancy word',
        'Verb',
        'Sales',
        'evaluate',
      ]) {
        await expect(secondaryRoot).not.toContainText(enLeak);
      }

      // Jump to Q24 and score -> completed state in Vietnamese
      await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
      await page.getByTestId('rail-level-btn-24').click();
      await scorePrimary(page, 'Alice Chen', 'Purple');
      await expect(secondaryRoot).toHaveAttribute('data-sync-status', 'completed', {
        timeout: 10_000,
      });
      await expect(studentPage.getByTestId('red-sync-status-pill')).toHaveText('Hoàn thành');
      await expect(secondaryRoot).toContainText('Đã hoàn thành bài kiểm tra Red.');
      await expect(secondaryRoot).not.toContainText('This Red Test run has been completed.');
    } finally {
      await studentContext.close();
    }

    await discardSessionViaSummary(page);
  });
});
