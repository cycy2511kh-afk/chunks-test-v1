import {
  ADMIN_MODULE_PERMISSIONS,
  AccountStatus,
  Attempt,
  DEFAULT_TEACHER_MODULE_PERMISSIONS,
  ModulePermissions,
  NarrationAudioSourceMode,
  NarrationConfigRecord,
  NarrationTargetType,
  ObserveSession,
  RedHintItem,
  Student,
  TestItem,
  TestModuleKey,
  TestPackage,
  TestSetId,
  UserAccount,
  UserRole,
} from '../types/scoring';
import { sha256Hex } from './narration-resolver';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';
import {
  buildPreviewTestPackage,
  getPreviewTestItems,
  isPreviewPackageId,
} from './test-catalog-preview';

export type SyncBackendMode = 'supabase';

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase();
}

export function normalizeModulePermissions(
  role: UserRole,
  raw?: Partial<ModulePermissions> | null
): ModulePermissions {
  if (role === 'admin') {
    return { ...ADMIN_MODULE_PERMISSIONS };
  }
  return {
    green_test: raw?.green_test === true,
    red_test: raw?.red_test === true,
    blue_test: raw?.blue_test === true,
  };
}

export interface CreateAccountInput {
  username: string;
  name: string;
  password: string;
  role: UserRole;
  modulePermissions?: Partial<ModulePermissions>;
}

export interface UpsertNarrationConfigInput {
  packageId: string;
  targetType: NarrationTargetType;
  levelOrModeKey: string | null;
  enabled: boolean;
  audioSourceMode: NarrationAudioSourceMode;
  customTextEn: string;
  customTextVi: string;
  audioAssetIdEn?: string | null;
  audioUrlEn?: string | null;
  assetSha256En?: string | null;
  audioAssetIdVi?: string | null;
  audioUrlVi?: string | null;
  assetSha256Vi?: string | null;
}

export interface UpsertSessionNarrationOverrideInput {
  sessionId: string;
  targetType: NarrationTargetType;
  levelOrModeKey: string | null;
  enabled: boolean;
  audioSourceMode: NarrationAudioSourceMode;
  customTextEn: string;
  customTextVi: string;
  audioAssetIdEn?: string | null;
  audioUrlEn?: string | null;
  assetSha256En?: string | null;
  audioAssetIdVi?: string | null;
  audioUrlVi?: string | null;
  assetSha256Vi?: string | null;
  isPreviewFallback?: boolean;
}

export interface UploadCustomNarrationAudioInput {
  fileName: string;
  mimeType: string;
  base64Data: string;
  language: 'en' | 'vi' | 'bilingual';
  assetKey: string;
  isPreviewFallback?: boolean;
}

export interface UploadedNarrationAsset {
  id: string;
  assetKey: string;
  publicUrl: string;
  language: 'en' | 'vi' | 'bilingual';
  sourceMode: 'custom_upload';
}

export interface DataStore {
  readonly mode: SyncBackendMode;
  restoreSession(): Promise<UserAccount | null>;
  signIn(username: string, password: string): Promise<UserAccount>;
  signOut(): Promise<void>;
  listAccounts(): Promise<UserAccount[]>;
  listAccountStudentCounts(): Promise<Record<string, number>>;
  createAccount(input: CreateAccountInput): Promise<UserAccount>;
  toggleAccountStatus(
    userId: string,
    nextStatus?: AccountStatus
  ): Promise<UserAccount>;
  updateModulePermissions(
    userId: string,
    permissions: Partial<ModulePermissions>
  ): Promise<UserAccount>;
  isTeacherPermissionsPreviewMode(): boolean;
  resetPassword(userId: string, newPassword: string): Promise<void>;
  listStudents(teacherId?: string): Promise<Student[]>;
  createStudent(teacherId: string, name: string): Promise<Student>;
  renameStudent(studentId: string, name: string): Promise<Student>;
  deleteStudent(studentId: string): Promise<void>;
  listSessions(teacherId?: string): Promise<ObserveSession[]>;
  saveLiveAttempt(
    sessionMeta: Omit<ObserveSession, 'attempts'>,
    attempt: Attempt
  ): Promise<void>;
  deleteLiveAttempt(
    sessionId: string,
    studentId: string,
    questionNumber: number
  ): Promise<void>;
  saveSession(session: ObserveSession): Promise<ObserveSession>;
  deleteSession(sessionId: string): Promise<void>;
  listTestPackages(moduleKey?: TestModuleKey): Promise<TestPackage[]>;
  listTestItems(
    moduleKey: TestModuleKey,
    setId: TestSetId,
    level: number
  ): Promise<{ items: TestItem[]; isPreviewFallback: boolean }>;
  listNarrationConfigs(packageId: string): Promise<NarrationConfigRecord[]>;
  listSessionNarrationOverrides(
    sessionId: string
  ): Promise<NarrationConfigRecord[]>;
  upsertNarrationConfig(
    input: UpsertNarrationConfigInput
  ): Promise<NarrationConfigRecord>;
  upsertSessionNarrationOverride(
    input: UpsertSessionNarrationOverrideInput
  ): Promise<NarrationConfigRecord>;
  uploadCustomNarrationAudio(
    input: UploadCustomNarrationAudioInput
  ): Promise<UploadedNarrationAsset>;
  getAudioMuted(): boolean;
  setAudioMuted(muted: boolean): void;
}

const AUDIO_MUTED_KEY = 'chunks_scoring_v2_audio_muted';
const PREVIEW_NARRATION_KEY = 'chunks_preview_narration_v1';
export const PREVIEW_TEACHER_PERMS_KEY = 'chunks_preview_teacher_perms_v1';
const ALL_TEST_SETS: TestSetId[] = ['Set 1', 'Set 2', 'Set 3'];
const ALL_TEST_MODULES: TestModuleKey[] = [
  'green_test',
  'red_test',
  'blue_test',
];

class AuthInvalidError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'AuthInvalidError';
    this.status = status;
  }
}

export function isAuthInvalidError(err: unknown): boolean {
  if (err instanceof AuthInvalidError) return true;
  if (!err || typeof err !== 'object') return false;
  const record = err as Record<string, unknown>;
  const code = typeof record.code === 'string' ? record.code : '';
  const status = typeof record.status === 'number' ? record.status : undefined;
  const message =
    typeof record.message === 'string' ? record.message.toLowerCase() : '';

  if (status === 401 || status === 403) return true;
  if (code === 'PGRST301' || code === '42501') return true;
  return (
    message.includes('jwt') ||
    message.includes('inactive') ||
    message.includes('banned') ||
    message.includes('not authenticated') ||
    message.includes('session has expired')
  );
}

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  status: AccountStatus;
  created_at: string;
}

interface TeacherModulePermissionRow {
  teacher_id?: string;
  module_key: TestModuleKey;
  enabled: boolean;
}

interface StudentRow {
  id: string;
  teacher_id: string;
  name: string;
  created_at: string;
  course?: string | null;
  level?: number | null;
}

interface SessionRow {
  id: string;
  teacher_id: string;
  title: string;
  student_ids: string[] | null;
  started_at: string;
  finished_at: string;
  module_key?: TestModuleKey | null;
  set_id?: TestSetId | null;
  package_id?: string | null;
  test_level?: number | null;
  playback_speed?: number | null;
}

interface AttemptRow {
  id: string;
  session_id: string;
  teacher_id: string;
  student_id: string;
  question_number: number;
  status: Attempt['status'];
  entered_probe_flow: boolean;
  probe_event_count: number;
  effective_color: Attempt['effectiveColor'];
  timestamp: string;
  test_item_id?: string | null;
}

interface AdminStudentCountRow {
  teacher_id: string;
  student_count: number | string;
}

interface TestPackageRow {
  id: string;
  set_id: TestSetId;
  module_key: TestModuleKey;
  package_version: string;
  title: string;
  is_active: boolean;
}

interface TestItemRow {
  id: string;
  package_id: string;
  set_id: TestSetId;
  module_key: TestModuleKey;
  item_uid: string;
  mode: number;
  level: number;
  order_in_level: number;
  cvr_ohm: 1 | 3 | 5 | 7;
  cci_a: number;
  prompt_language: 'en' | 'vi';
  prompt_text_for_tts: string;
  sentence_en?: string | null;
  sentence_vi?: string | null;
  hint_count?: 1 | 2 | 3 | 4 | null;
  hints_json?: unknown;
  pause_between_hints_sec?: number | null;
  source_green_item_uid?: string | null;
  audio_asset_id?: string | null;
  audio_asset?:
    | { public_url?: string | null }
    | Array<{ public_url?: string | null }>
    | null;
}

function mapProfile(
  row: ProfileRow,
  modulePermissions?: Partial<ModulePermissions> | null
): UserAccount {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
    modulePermissions: normalizeModulePermissions(row.role, modulePermissions),
  };
}

function normalizeUserAccount(account: UserAccount): UserAccount {
  return {
    ...account,
    modulePermissions: normalizeModulePermissions(
      account.role,
      account.modulePermissions
    ),
  };
}

function mapStudent(row: StudentRow): Student {
  return {
    id: row.id,
    teacherId: row.teacher_id,
    name: row.name,
    createdAt: row.created_at,
    ...(row.course ? { course: row.course } : {}),
    ...(typeof row.level === 'number' ? { level: row.level } : {}),
  };
}

function mapAttempt(row: AttemptRow): Attempt {
  return {
    id: row.id,
    sessionId: row.session_id,
    studentId: row.student_id,
    questionNumber: row.question_number,
    status: row.status,
    enteredProbeFlow: row.entered_probe_flow,
    probeEventCount: row.probe_event_count,
    effectiveColor: row.effective_color,
    timestamp: row.timestamp,
    ...(row.test_item_id ? { testItemId: row.test_item_id } : {}),
  };
}

function mapHintsJson(raw: unknown): RedHintItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const hints: RedHintItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const rawSlot = Number(obj.slot);
    const slot = (
      rawSlot >= 1 && rawSlot <= 4 ? rawSlot : hints.length + 1
    ) as RedHintItem['slot'];
    hints.push({
      slot,
      category: typeof obj.category === 'string' ? obj.category : 'Chunks',
      ...(typeof obj.detail === 'string' && obj.detail
        ? { detail: obj.detail }
        : {}),
      text: typeof obj.text === 'string' ? obj.text : '',
      ...(typeof obj.translation === 'string' && obj.translation
        ? { translation: obj.translation }
        : {}),
    });
  }
  return hints.length > 0 ? hints : undefined;
}

function mapTestItemRow(row: TestItemRow): TestItem {
  const joinedAsset = Array.isArray(row.audio_asset)
    ? row.audio_asset[0]
    : row.audio_asset;
  const audioUrl = joinedAsset?.public_url ?? undefined;

  return {
    id: row.id,
    packageId: row.package_id,
    setId: row.set_id,
    moduleKey: row.module_key,
    itemUid: row.item_uid,
    mode: Number(row.mode),
    level: Number(row.level),
    orderInLevel: Number(row.order_in_level),
    cvrOhm: Number(row.cvr_ohm) as 1 | 3 | 5 | 7,
    cciA: Number(row.cci_a),
    promptLanguage: row.prompt_language,
    promptTextForTts: row.prompt_text_for_tts,
    ...(row.sentence_en ? { sentenceEn: row.sentence_en } : {}),
    ...(row.sentence_vi ? { sentenceVi: row.sentence_vi } : {}),
    ...(row.hint_count ? { hintCount: row.hint_count } : {}),
    ...(row.hints_json ? { hints: mapHintsJson(row.hints_json) } : {}),
    pauseBetweenHintsSec: Number(row.pause_between_hints_sec ?? 0),
    ...(row.source_green_item_uid
      ? { sourceGreenItemUid: row.source_green_item_uid }
      : {}),
    ...(row.audio_asset_id ? { audioAssetId: row.audio_asset_id } : {}),
    ...(audioUrl ? { audioUrl } : {}),
  };
}

function mapNarrationRecord(
  raw: Record<string, unknown>,
  scope: 'package' | 'session'
): NarrationConfigRecord {
  const audioEn = (
    Array.isArray(raw.audio_en) ? raw.audio_en[0] : raw.audio_en
  ) as { public_url?: string | null; text_sha256?: string | null } | undefined;
  const audioVi = (
    Array.isArray(raw.audio_vi) ? raw.audio_vi[0] : raw.audio_vi
  ) as { public_url?: string | null; text_sha256?: string | null } | undefined;

  return {
    id: String(raw.id ?? ''),
    scope:
      raw.scope === 'package' || raw.scope === 'session' ? raw.scope : scope,
    ...(typeof raw.packageId === 'string'
      ? { packageId: raw.packageId }
      : typeof raw.package_id === 'string'
        ? { packageId: raw.package_id }
        : {}),
    ...(typeof raw.sessionId === 'string'
      ? { sessionId: raw.sessionId }
      : typeof raw.session_id === 'string'
        ? { sessionId: raw.session_id }
        : {}),
    targetType: (raw.targetType ??
      raw.target_type ??
      'test_intro') as NarrationTargetType,
    levelOrModeKey:
      (raw.levelOrModeKey as string | null | undefined) ??
      (raw.level_or_mode_key as string | null | undefined) ??
      null,
    enabled: raw.enabled !== false,
    audioSourceMode: (raw.audioSourceMode ??
      raw.audio_source_mode ??
      'tts') as NarrationAudioSourceMode,
    customTextEn: String(raw.customTextEn ?? raw.custom_text_en ?? ''),
    customTextVi: String(raw.customTextVi ?? raw.custom_text_vi ?? ''),
    audioAssetIdEn:
      (raw.audioAssetIdEn as string | null | undefined) ??
      (raw.audio_asset_id_en as string | null | undefined) ??
      null,
    audioUrlEn:
      (raw.audioUrlEn as string | null | undefined) ??
      audioEn?.public_url ??
      null,
    textSha256En:
      (raw.textSha256En as string | null | undefined) ??
      (raw.text_sha256_en as string | null | undefined) ??
      null,
    assetSha256En:
      (raw.assetSha256En as string | null | undefined) ??
      audioEn?.text_sha256 ??
      null,
    audioAssetIdVi:
      (raw.audioAssetIdVi as string | null | undefined) ??
      (raw.audio_asset_id_vi as string | null | undefined) ??
      null,
    audioUrlVi:
      (raw.audioUrlVi as string | null | undefined) ??
      audioVi?.public_url ??
      null,
    textSha256Vi:
      (raw.textSha256Vi as string | null | undefined) ??
      (raw.text_sha256_vi as string | null | undefined) ??
      null,
    assetSha256Vi:
      (raw.assetSha256Vi as string | null | undefined) ??
      audioVi?.text_sha256 ??
      null,
    updatedAt:
      (raw.updatedAt as string | undefined) ??
      (raw.updated_at as string | undefined),
  };
}

function buildAllPreviewPackages(moduleKey?: TestModuleKey): TestPackage[] {
  const modules = moduleKey ? [moduleKey] : ALL_TEST_MODULES;
  const list: TestPackage[] = [];
  for (const setId of ALL_TEST_SETS) {
    for (const mod of modules) {
      list.push(buildPreviewTestPackage(mod, setId));
    }
  }
  return list;
}

interface PreviewNarrationStorage {
  packageConfigs: Record<string, NarrationConfigRecord[]>;
  sessionOverrides: Record<string, NarrationConfigRecord[]>;
}

function readPreviewNarrationStorage(): PreviewNarrationStorage {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PREVIEW_NARRATION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PreviewNarrationStorage>;
        return {
          packageConfigs: parsed.packageConfigs ?? {},
          sessionOverrides: parsed.sessionOverrides ?? {},
        };
      }
    }
  } catch {
    // Ignore storage parse/access errors
  }
  return { packageConfigs: {}, sessionOverrides: {} };
}

function writePreviewNarrationStorage(data: PreviewNarrationStorage): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREVIEW_NARRATION_KEY, JSON.stringify(data));
    }
  } catch {
    // Ignore storage write errors
  }
}

function isMissingColumnError(
  error: { message?: string; code?: string } | null | undefined
): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code : '';
  if (code === '42703' || code === 'PGRST204') return true;
  const msg =
    typeof error.message === 'string' ? error.message.toLowerCase() : '';
  return (
    (msg.includes('column') && msg.includes('does not exist')) ||
    (msg.includes('could not find the') && msg.includes('schema cache'))
  );
}

const LEGACY_SESSION_COLUMNS =
  'id, teacher_id, title, student_ids, started_at, finished_at';
const EXTENDED_SESSION_COLUMNS =
  'id, teacher_id, title, student_ids, started_at, finished_at, module_key, set_id, package_id, test_level, playback_speed';
const LEGACY_ATTEMPT_COLUMNS =
  'id, session_id, teacher_id, student_id, question_number, status, entered_probe_flow, probe_event_count, effective_color, timestamp';
const EXTENDED_ATTEMPT_COLUMNS =
  'id, session_id, teacher_id, student_id, question_number, status, entered_probe_flow, probe_event_count, effective_color, timestamp, test_item_id';

function throwIfError(
  error: { message: string; code?: string; status?: number } | null
): void {
  if (!error) return;
  if (isAuthInvalidError(error)) {
    throw new AuthInvalidError(error.message, error.status);
  }
  throw new Error(error.message);
}

export class SupabaseDataStore implements DataStore {
  readonly mode: SyncBackendMode = 'supabase';
  private sessionQueues = new Map<string, Promise<void>>();
  private createdLiveSessions = new Set<string>();
  private previewNarrationMemory: PreviewNarrationStorage | null = null;
  private supportsExtendedSessionColumns = true;
  private supportsExtendedAttemptColumns = true;
  private teacherPermissionsPreviewFallback = false;

  private getPreviewTeacherPermissions(): Record<string, ModulePermissions> {
    try {
      const raw = localStorage.getItem(PREVIEW_TEACHER_PERMS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<
        string,
        Partial<ModulePermissions>
      >;
      if (!parsed || typeof parsed !== 'object') return {};
      const out: Record<string, ModulePermissions> = {};
      for (const [uid, perms] of Object.entries(parsed)) {
        if (perms && typeof perms === 'object') {
          out[uid] = normalizeModulePermissions('teacher', perms);
        }
      }
      return out;
    } catch {
      return {};
    }
  }

  private savePreviewTeacherPermissions(
    map: Record<string, ModulePermissions>
  ): void {
    try {
      localStorage.setItem(PREVIEW_TEACHER_PERMS_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota / privacy errors in preview fallback
    }
  }

  isTeacherPermissionsPreviewMode(): boolean {
    if (this.teacherPermissionsPreviewFallback) {
      return true;
    }
    return Object.keys(this.getPreviewTeacherPermissions()).length > 0;
  }

  private getPreviewNarrationState(): PreviewNarrationStorage {
    if (!this.previewNarrationMemory) {
      this.previewNarrationMemory = readPreviewNarrationStorage();
    }
    return this.previewNarrationMemory;
  }

  private savePreviewNarrationState(next: PreviewNarrationStorage): void {
    this.previewNarrationMemory = next;
    writePreviewNarrationStorage(next);
  }

  private enqueueSessionOp<T>(
    sessionId: string,
    op: () => Promise<T>
  ): Promise<T> {
    const prev = this.sessionQueues.get(sessionId) ?? Promise.resolve();
    const tail = prev.catch(() => undefined).then(op);
    this.sessionQueues.set(
      sessionId,
      tail.then(
        () => undefined,
        () => undefined
      )
    );
    return tail;
  }

  private async getValidAccessToken(): Promise<string> {
    const { data: sessionData, error: sessionErr } =
      await supabase.auth.getSession();
    if (sessionErr) {
      throw new AuthInvalidError(sessionErr.message, 401);
    }

    let session = sessionData.session;
    if (!session) {
      throw new AuthInvalidError(
        'Your session has expired. Please sign in again.',
        401
      );
    }

    const expiresAtMs = (session.expires_at ?? 0) * 1000;
    if (expiresAtMs > 0 && expiresAtMs - Date.now() < 30_000) {
      const { data: refreshed, error: refreshErr } =
        await supabase.auth.refreshSession();
      if (refreshErr || !refreshed.session) {
        throw new AuthInvalidError(
          refreshErr?.message ??
            'Your session has expired. Please sign in again.',
          401
        );
      }
      session = refreshed.session;
    }

    return session.access_token;
  }

  private async callEdgeFunction<T extends Record<string, unknown>>(
    fnName: 'admin-accounts' | 'admin-narration',
    payload: Record<string, unknown>,
    fallbackErrorMessage: string
  ): Promise<T> {
    const token = await this.getValidAccessToken();
    const res = await fetch(`${supabaseUrl}/functions/v1/${fnName}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });

    let body: (T & { ok?: boolean; error?: string }) | null = null;
    try {
      body = (await res.json()) as T & { ok?: boolean; error?: string };
    } catch {
      body = null;
    }

    if (res.status === 401 || res.status === 403) {
      throw new AuthInvalidError(
        body?.error ?? 'Admin session is unauthorized or inactive.',
        res.status
      );
    }

    if (!res.ok || !body?.ok) {
      throw new Error(body?.error ?? fallbackErrorMessage);
    }

    return body;
  }

  private async callAdminAccounts<T extends Record<string, unknown>>(
    payload: Record<string, unknown>
  ): Promise<T> {
    return this.callEdgeFunction<T>(
      'admin-accounts',
      payload,
      'Admin account operation failed.'
    );
  }

  private async callAdminNarration<T extends Record<string, unknown>>(
    payload: Record<string, unknown>
  ): Promise<T> {
    return this.callEdgeFunction<T>(
      'admin-narration',
      payload,
      'Admin narration operation failed.'
    );
  }

  private async fetchTeacherPermissionsSafely(
    teacherId?: string
  ): Promise<Map<string, ModulePermissions>> {
    const map = new Map<string, ModulePermissions>();
    let dbTableAbsent = false;

    try {
      let query = supabase
        .from('teacher_module_permissions')
        .select('teacher_id, module_key, enabled');
      if (teacherId) {
        query = query.eq('teacher_id', teacherId);
      }
      const { data, error } = await query;
      if (error || !Array.isArray(data)) {
        dbTableAbsent = true;
      } else {
        for (const row of data as TeacherModulePermissionRow[]) {
          const tid = row.teacher_id ?? teacherId;
          if (!tid) continue;
          const current = map.get(tid) ?? {
            ...DEFAULT_TEACHER_MODULE_PERMISSIONS,
          };
          if (
            row.module_key === 'green_test' ||
            row.module_key === 'red_test' ||
            row.module_key === 'blue_test'
          ) {
            current[row.module_key] = row.enabled === true;
          }
          map.set(tid, current);
        }
      }
    } catch {
      dbTableAbsent = true;
    }

    if (dbTableAbsent) {
      this.teacherPermissionsPreviewFallback = true;
    }

    if (dbTableAbsent || this.teacherPermissionsPreviewFallback) {
      const localOverrides = this.getPreviewTeacherPermissions();
      for (const [tid, perms] of Object.entries(localOverrides)) {
        if (teacherId && tid !== teacherId) continue;
        map.set(tid, perms);
      }
    }

    return map;
  }

  async restoreSession(): Promise<UserAccount | null> {
    const { data: sessionData, error: sessionErr } =
      await supabase.auth.getSession();
    if (sessionErr || !sessionData.session) {
      return null;
    }

    const { data: userData, error: userErr } = await supabase.auth.getUser();
    if (userErr || !userData.user) {
      await supabase.auth.signOut({ scope: 'local' });
      return null;
    }

    const { data: profile, error: profileErr } = await supabase
      .from('profiles')
      .select('id, username, display_name, role, status, created_at')
      .eq('id', userData.user.id)
      .maybeSingle<ProfileRow>();

    if (profileErr || !profile || profile.status !== 'active') {
      await supabase.auth.signOut({ scope: 'local' });
      return null;
    }

    if (profile.role === 'admin') {
      return mapProfile(profile, ADMIN_MODULE_PERMISSIONS);
    }

    const permsMap = await this.fetchTeacherPermissionsSafely(profile.id);
    return mapProfile(profile, permsMap.get(profile.id));
  }

  async signIn(username: string, password: string): Promise<UserAccount> {
    const normalized = normalizeUsername(username);
    if (!USERNAME_REGEX.test(normalized) || password.length === 0) {
      throw new Error(
        'Enter a valid username (3–32 chars, letters/numbers/._-, starting with a letter or number) and password.'
      );
    }

    const res = await fetch(`${supabaseUrl}/functions/v1/username-login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${supabaseAnonKey}`,
      },
      body: JSON.stringify({ username: normalized, password }),
    });

    type UsernameLoginPayload = {
      ok?: boolean;
      error?: string;
      session?: { accessToken: string; refreshToken: string };
      profile?: UserAccount;
    };

    let body: UsernameLoginPayload | null = null;

    try {
      body = (await res.json()) as UsernameLoginPayload;
    } catch {
      body = null;
    }

    if (!res.ok || !body?.ok || !body.session || !body.profile) {
      throw new Error(body?.error ?? 'Invalid username or password.');
    }

    if (body.profile.status !== 'active') {
      throw new Error(
        'This account is inactive. Contact an administrator to reactivate access.'
      );
    }

    const { error: setSessionErr } = await supabase.auth.setSession({
      access_token: body.session.accessToken,
      refresh_token: body.session.refreshToken,
    });

    if (setSessionErr) {
      throw new Error(setSessionErr.message);
    }

    const normalizedProfile = normalizeUserAccount(body.profile);
    if (
      normalizedProfile.role === 'teacher' &&
      !body.profile.modulePermissions
    ) {
      const localOverride =
        this.getPreviewTeacherPermissions()[normalizedProfile.id];
      if (localOverride) {
        return {
          ...normalizedProfile,
          modulePermissions: localOverride,
        };
      }
    }
    return normalizedProfile;
  }

  async signOut(): Promise<void> {
    await supabase.auth.signOut({ scope: 'local' });
  }

  async listAccounts(): Promise<UserAccount[]> {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, display_name, role, status, created_at')
      .order('created_at', { ascending: true });

    throwIfError(error);
    const profiles = (data ?? []) as ProfileRow[];
    const permsMap = await this.fetchTeacherPermissionsSafely();

    return profiles.map((row) =>
      mapProfile(
        row,
        row.role === 'admin' ? ADMIN_MODULE_PERMISSIONS : permsMap.get(row.id)
      )
    );
  }

  async listAccountStudentCounts(): Promise<Record<string, number>> {
    const { data, error } = await supabase.rpc(
      'admin_list_account_student_counts'
    );
    throwIfError(error);

    const counts: Record<string, number> = {};
    for (const row of (data ?? []) as AdminStudentCountRow[]) {
      counts[row.teacher_id] = Number(row.student_count) || 0;
    }
    return counts;
  }

  async createAccount(input: CreateAccountInput): Promise<UserAccount> {
    const name = input.name.trim();
    const username = normalizeUsername(input.username);
    const password = input.password;

    if (!name || !username || !password) {
      throw new Error('Full name, username, and password are required.');
    }
    if (!USERNAME_REGEX.test(username)) {
      throw new Error(
        "Username must be 3–32 characters, start with a letter or number, and contain only letters, numbers, '.', '_', or '-'."
      );
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    const res = await this.callAdminAccounts<{ account: UserAccount }>({
      action: 'createAccount',
      username,
      name,
      password,
      role: input.role,
      ...(input.modulePermissions
        ? { modulePermissions: input.modulePermissions }
        : {}),
    });
    return normalizeUserAccount(res.account);
  }

  async toggleAccountStatus(
    userId: string,
    nextStatus?: AccountStatus
  ): Promise<UserAccount> {
    let targetStatus = nextStatus;
    if (!targetStatus) {
      const { data: current, error } = await supabase
        .from('profiles')
        .select('status')
        .eq('id', userId)
        .maybeSingle<{ status: AccountStatus }>();
      throwIfError(error);
      if (!current) {
        throw new Error('Account not found.');
      }
      targetStatus = current.status === 'active' ? 'inactive' : 'active';
    }

    const res = await this.callAdminAccounts<{ account: UserAccount }>({
      action: 'toggleStatus',
      userId,
      status: targetStatus,
    });
    return normalizeUserAccount(res.account);
  }

  async updateModulePermissions(
    userId: string,
    permissions: Partial<ModulePermissions>
  ): Promise<UserAccount> {
    try {
      const res = await this.callAdminAccounts<{ account: UserAccount }>({
        action: 'updateModulePermissions',
        userId,
        modulePermissions: permissions,
      });
      return normalizeUserAccount(res.account);
    } catch (err) {
      if (isAuthInvalidError(err)) {
        throw err;
      }

      // Graceful preview fallback when production admin-accounts Edge Function
      // does not yet support updateModulePermissions (400/404/500/network).
      this.teacherPermissionsPreviewFallback = true;
      const stored = this.getPreviewTeacherPermissions();
      const basePerms = stored[userId] ?? {
        ...DEFAULT_TEACHER_MODULE_PERMISSIONS,
      };
      const mergedPerms = normalizeModulePermissions('teacher', {
        ...basePerms,
        ...permissions,
      });
      stored[userId] = mergedPerms;
      this.savePreviewTeacherPermissions(stored);

      try {
        const { data: profile } = await supabase
          .from('profiles')
          .select('id, username, display_name, role, status, created_at')
          .eq('id', userId)
          .maybeSingle<ProfileRow>();
        if (profile) {
          return mapProfile(
            profile,
            profile.role === 'admin' ? ADMIN_MODULE_PERMISSIONS : mergedPerms
          );
        }
      } catch {
        // Ignore profile lookup errors in preview fallback
      }

      return {
        id: userId,
        username: userId,
        name: 'Teacher',
        role: 'teacher',
        status: 'active',
        createdAt: new Date().toISOString(),
        modulePermissions: mergedPerms,
      };
    }
  }

  async resetPassword(userId: string, newPassword: string): Promise<void> {
    if (newPassword.length < 6) {
      throw new Error('New password must be at least 6 characters.');
    }
    await this.callAdminAccounts<{ ok: true }>({
      action: 'resetPassword',
      userId,
      newPassword,
    });
  }

  async listStudents(teacherId?: string): Promise<Student[]> {
    let query = supabase
      .from('students')
      .select('id, teacher_id, name, created_at');

    if (teacherId) {
      query = query.eq('teacher_id', teacherId);
    }

    const { data, error } = await query.order('created_at', {
      ascending: true,
    });

    throwIfError(error);
    return ((data ?? []) as StudentRow[]).map(mapStudent);
  }

  async createStudent(teacherId: string, name: string): Promise<Student> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Student name is required.');
    }

    const { data, error } = await supabase
      .from('students')
      .insert({ teacher_id: teacherId, name: trimmed })
      .select('id, teacher_id, name, created_at')
      .single<StudentRow>();

    throwIfError(error);
    if (!data) {
      throw new Error('Failed to create student.');
    }
    return mapStudent(data);
  }

  async renameStudent(studentId: string, name: string): Promise<Student> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Student name cannot be empty.');
    }

    const { data, error } = await supabase
      .from('students')
      .update({ name: trimmed })
      .eq('id', studentId)
      .select('id, teacher_id, name, created_at')
      .single<StudentRow>();

    throwIfError(error);
    if (!data) {
      throw new Error('Student not found.');
    }
    return mapStudent(data);
  }

  async deleteStudent(studentId: string): Promise<void> {
    const { error } = await supabase
      .from('students')
      .delete()
      .eq('id', studentId);

    throwIfError(error);
  }

  async listSessions(teacherId?: string): Promise<ObserveSession[]> {
    const PAGE_SIZE = 1000;

    const fetchAllSessions = async (): Promise<SessionRow[]> => {
      const rows: SessionRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const runQuery = async (columns: string) => {
          let query = supabase.from('scoring_sessions').select(columns);
          if (teacherId) {
            query = query.eq('teacher_id', teacherId);
          }
          return query
            .order('started_at', { ascending: false })
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
        };

        let { data, error } = await runQuery(
          this.supportsExtendedSessionColumns
            ? EXTENDED_SESSION_COLUMNS
            : LEGACY_SESSION_COLUMNS
        );
        if (
          error &&
          this.supportsExtendedSessionColumns &&
          isMissingColumnError(error)
        ) {
          this.supportsExtendedSessionColumns = false;
          ({ data, error } = await runQuery(LEGACY_SESSION_COLUMNS));
        }
        throwIfError(error);
        const batch = (data ?? []) as unknown as SessionRow[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }
      return rows;
    };

    const fetchAllAttempts = async (): Promise<AttemptRow[]> => {
      const rows: AttemptRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const runQuery = async (columns: string) => {
          let query = supabase.from('scoring_attempts').select(columns);
          if (teacherId) {
            query = query.eq('teacher_id', teacherId);
          }
          return query
            .order('timestamp', { ascending: true })
            .order('question_number', { ascending: true })
            .order('id', { ascending: true })
            .range(from, from + PAGE_SIZE - 1);
        };

        let { data, error } = await runQuery(
          this.supportsExtendedAttemptColumns
            ? EXTENDED_ATTEMPT_COLUMNS
            : LEGACY_ATTEMPT_COLUMNS
        );
        if (
          error &&
          this.supportsExtendedAttemptColumns &&
          isMissingColumnError(error)
        ) {
          this.supportsExtendedAttemptColumns = false;
          ({ data, error } = await runQuery(LEGACY_ATTEMPT_COLUMNS));
        }
        throwIfError(error);
        const batch = (data ?? []) as unknown as AttemptRow[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }
      return rows;
    };

    const [sessionRows, attemptRows] = await Promise.all([
      fetchAllSessions(),
      fetchAllAttempts(),
    ]);

    const attemptsBySession = new Map<string, Attempt[]>();
    for (const row of attemptRows) {
      const list = attemptsBySession.get(row.session_id) ?? [];
      list.push(mapAttempt(row));
      attemptsBySession.set(row.session_id, list);
    }

    return sessionRows.map((row) => ({
      id: row.id,
      teacherId: row.teacher_id,
      title: row.title,
      studentIds: row.student_ids ?? [],
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      attempts: attemptsBySession.get(row.id) ?? [],
      ...(row.module_key ? { moduleKey: row.module_key } : {}),
      ...(row.set_id ? { setId: row.set_id } : {}),
      ...(row.package_id ? { packageId: row.package_id } : {}),
      ...(typeof row.test_level === 'number'
        ? { testLevel: row.test_level }
        : {}),
      ...(typeof row.playback_speed === 'number'
        ? { playbackSpeed: Number(row.playback_speed) }
        : {}),
    }));
  }

  private buildSessionUpsertPayload(
    sessionMeta: Omit<ObserveSession, 'attempts'>,
    finishedAt: string,
    legacyOnly = !this.supportsExtendedSessionColumns
  ): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      id: sessionMeta.id,
      teacher_id: sessionMeta.teacherId,
      title: sessionMeta.title,
      student_ids: sessionMeta.studentIds,
      started_at: sessionMeta.startedAt,
      finished_at: finishedAt,
    };

    if (!legacyOnly && sessionMeta.moduleKey) {
      payload.module_key = sessionMeta.moduleKey;
      if (sessionMeta.setId) {
        payload.set_id = sessionMeta.setId;
      }
      if (typeof sessionMeta.testLevel === 'number') {
        payload.test_level = sessionMeta.testLevel;
      }
      if (typeof sessionMeta.playbackSpeed === 'number') {
        payload.playback_speed = sessionMeta.playbackSpeed;
      }
      const isPreview =
        sessionMeta.isPreviewFallback === true ||
        isPreviewPackageId(sessionMeta.packageId);
      if (sessionMeta.packageId && !isPreview) {
        payload.package_id = sessionMeta.packageId;
      }
    }

    return payload;
  }

  private buildAttemptUpsertPayload(
    sessionMeta: Pick<
      ObserveSession,
      'id' | 'teacherId' | 'packageId' | 'isPreviewFallback'
    >,
    attempt: Attempt,
    legacyOnly = !this.supportsExtendedAttemptColumns
  ): Record<string, unknown> {
    const isPreview =
      sessionMeta.isPreviewFallback === true ||
      isPreviewPackageId(sessionMeta.packageId);

    const payload: Record<string, unknown> = {
      id: attempt.id,
      session_id: sessionMeta.id,
      teacher_id: sessionMeta.teacherId,
      student_id: attempt.studentId,
      question_number: attempt.questionNumber,
      status: attempt.status,
      entered_probe_flow: attempt.enteredProbeFlow,
      probe_event_count: Math.max(0, attempt.probeEventCount),
      effective_color: attempt.effectiveColor,
      timestamp: attempt.timestamp,
    };

    if (!legacyOnly && attempt.testItemId && !isPreview) {
      payload.test_item_id = attempt.testItemId;
    }

    return payload;
  }

  private async upsertSessionRowWithFallback(
    sessionMeta: Omit<ObserveSession, 'attempts'>,
    finishedAt: string
  ) {
    let { error } = await supabase
      .from('scoring_sessions')
      .upsert(this.buildSessionUpsertPayload(sessionMeta, finishedAt), {
        onConflict: 'id',
      });

    if (
      error &&
      this.supportsExtendedSessionColumns &&
      isMissingColumnError(error)
    ) {
      this.supportsExtendedSessionColumns = false;
      ({ error } = await supabase
        .from('scoring_sessions')
        .upsert(this.buildSessionUpsertPayload(sessionMeta, finishedAt, true), {
          onConflict: 'id',
        }));
    }

    return error;
  }

  private async upsertAttemptRowsWithFallback(
    sessionMeta: Pick<
      ObserveSession,
      'id' | 'teacherId' | 'packageId' | 'isPreviewFallback'
    >,
    attempts: Attempt | Attempt[]
  ) {
    const buildPayload = (legacyOnly: boolean) =>
      Array.isArray(attempts)
        ? attempts.map((a) =>
            this.buildAttemptUpsertPayload(sessionMeta, a, legacyOnly)
          )
        : this.buildAttemptUpsertPayload(sessionMeta, attempts, legacyOnly);

    let { error } = await supabase
      .from('scoring_attempts')
      .upsert(buildPayload(!this.supportsExtendedAttemptColumns), {
        onConflict: 'session_id,student_id,question_number',
      });

    if (
      error &&
      this.supportsExtendedAttemptColumns &&
      isMissingColumnError(error)
    ) {
      this.supportsExtendedAttemptColumns = false;
      ({ error } = await supabase
        .from('scoring_attempts')
        .upsert(buildPayload(true), {
          onConflict: 'session_id,student_id,question_number',
        }));
    }

    return error;
  }

  async saveLiveAttempt(
    sessionMeta: Omit<ObserveSession, 'attempts'>,
    attempt: Attempt
  ): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Offline — result not saved.');
    }

    return this.enqueueSessionOp(sessionMeta.id, async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Offline — result not saved.');
      }

      if (!this.createdLiveSessions.has(sessionMeta.id)) {
        const sessionErr = await this.upsertSessionRowWithFallback(
          sessionMeta,
          new Date().toISOString()
        );

        if (sessionErr) {
          this.createdLiveSessions.delete(sessionMeta.id);
          throwIfError(sessionErr);
        }
        this.createdLiveSessions.add(sessionMeta.id);
      }

      const attemptErr = await this.upsertAttemptRowsWithFallback(
        sessionMeta,
        attempt
      );

      if (attemptErr) {
        this.createdLiveSessions.delete(sessionMeta.id);
        throwIfError(attemptErr);
      }
    });
  }

  async deleteLiveAttempt(
    sessionId: string,
    studentId: string,
    questionNumber: number
  ): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Offline — cancelled probe not synced.');
    }

    return this.enqueueSessionOp(sessionId, async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Offline — cancelled probe not synced.');
      }

      const { error } = await supabase
        .from('scoring_attempts')
        .delete()
        .eq('session_id', sessionId)
        .eq('student_id', studentId)
        .eq('question_number', questionNumber);

      throwIfError(error);
    });
  }

  async saveSession(session: ObserveSession): Promise<ObserveSession> {
    return this.enqueueSessionOp(session.id, async () => {
      const sessionErr = await this.upsertSessionRowWithFallback(
        session,
        session.finishedAt
      );

      if (sessionErr) {
        this.createdLiveSessions.delete(session.id);
        throwIfError(sessionErr);
      }
      this.createdLiveSessions.add(session.id);

      const finalizedAttempts = session.attempts.filter(
        (a) => a.status === 'finalized'
      );

      if (finalizedAttempts.length > 0) {
        const attemptsErr = await this.upsertAttemptRowsWithFallback(
          session,
          finalizedAttempts
        );

        throwIfError(attemptsErr);
      }

      const { error: cleanupErr } = await supabase
        .from('scoring_attempts')
        .delete()
        .eq('session_id', session.id)
        .eq('status', 'probe_open');

      throwIfError(cleanupErr);

      return session;
    });
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('Offline — cannot delete session.');
    }

    return this.enqueueSessionOp(sessionId, async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('Offline — cannot delete session.');
      }

      this.createdLiveSessions.delete(sessionId);
      const { error } = await supabase
        .from('scoring_sessions')
        .delete()
        .eq('id', sessionId);

      throwIfError(error);
    });
  }

  async listTestPackages(moduleKey?: TestModuleKey): Promise<TestPackage[]> {
    try {
      let query = supabase
        .from('test_packages')
        .select('id, set_id, module_key, package_version, title, is_active')
        .eq('is_active', true);

      if (moduleKey) {
        query = query.eq('module_key', moduleKey);
      }

      const { data, error } = await query
        .order('set_id', { ascending: true })
        .order('module_key', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        return (data as TestPackageRow[]).map((row) => ({
          id: row.id,
          setId: row.set_id,
          moduleKey: row.module_key,
          packageVersion: row.package_version,
          title: row.title,
          isActive: row.is_active,
          isPreviewFallback: false,
        }));
      }
    } catch {
      // Fall through cleanly to local preview fallback
    }

    return buildAllPreviewPackages(moduleKey);
  }

  async listTestItems(
    moduleKey: TestModuleKey,
    setId: TestSetId,
    level: number
  ): Promise<{ items: TestItem[]; isPreviewFallback: boolean }> {
    try {
      const { data, error } = await supabase
        .from('test_items')
        .select(
          'id, package_id, set_id, module_key, item_uid, mode, level, order_in_level, cvr_ohm, cci_a, prompt_language, prompt_text_for_tts, sentence_en, sentence_vi, hint_count, hints_json, pause_between_hints_sec, source_green_item_uid, audio_asset_id, audio_asset:test_audio_assets(public_url)'
        )
        .eq('module_key', moduleKey)
        .eq('set_id', setId)
        .eq('level', level)
        .eq('approval_status', 'APPROVED')
        .order('order_in_level', { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        return {
          items: (data as TestItemRow[]).map(mapTestItemRow),
          isPreviewFallback: false,
        };
      }
    } catch {
      // Fall through cleanly to local preview fallback
    }

    return {
      items: getPreviewTestItems(moduleKey, setId, level),
      isPreviewFallback: true,
    };
  }

  async listNarrationConfigs(
    packageId: string
  ): Promise<NarrationConfigRecord[]> {
    if (isPreviewPackageId(packageId)) {
      const preview = this.getPreviewNarrationState();
      return preview.packageConfigs[packageId] ?? [];
    }

    try {
      const { data, error } = await supabase
        .from('test_package_narration_configs')
        .select(
          'id, package_id, target_type, level_or_mode_key, enabled, audio_source_mode, custom_text_en, custom_text_vi, audio_asset_id_en, text_sha256_en, audio_asset_id_vi, text_sha256_vi, updated_at, audio_en:test_audio_assets!audio_asset_id_en(public_url, text_sha256), audio_vi:test_audio_assets!audio_asset_id_vi(public_url, text_sha256)'
        )
        .eq('package_id', packageId);

      if (!error && Array.isArray(data)) {
        return data.map((row) =>
          mapNarrationRecord(row as Record<string, unknown>, 'package')
        );
      }
    } catch {
      // Fallback below
    }

    const preview = this.getPreviewNarrationState();
    return preview.packageConfigs[packageId] ?? [];
  }

  async listSessionNarrationOverrides(
    sessionId: string
  ): Promise<NarrationConfigRecord[]> {
    if (!sessionId) return [];

    const preview = this.getPreviewNarrationState();
    const localOverrides = preview.sessionOverrides[sessionId] ?? [];

    if (sessionId.startsWith('preview-')) {
      return localOverrides;
    }

    try {
      const { data, error } = await supabase
        .from('test_session_narration_overrides')
        .select(
          'id, session_id, target_type, level_or_mode_key, enabled, audio_source_mode, custom_text_en, custom_text_vi, audio_asset_id_en, text_sha256_en, audio_asset_id_vi, text_sha256_vi, updated_at, audio_en:test_audio_assets!audio_asset_id_en(public_url, text_sha256), audio_vi:test_audio_assets!audio_asset_id_vi(public_url, text_sha256)'
        )
        .eq('session_id', sessionId);

      if (!error && Array.isArray(data)) {
        const dbRecords = data.map((row) =>
          mapNarrationRecord(row as Record<string, unknown>, 'session')
        );
        return dbRecords.length > 0 ? dbRecords : localOverrides;
      }
    } catch {
      // Fallback to local preview overrides
    }

    return localOverrides;
  }

  async upsertNarrationConfig(
    input: UpsertNarrationConfigInput
  ): Promise<NarrationConfigRecord> {
    if (isPreviewPackageId(input.packageId)) {
      const textEn = input.customTextEn.trim();
      const textVi = input.customTextVi.trim();
      const [hashEn, hashVi] = await Promise.all([
        textEn ? sha256Hex(textEn) : Promise.resolve(null),
        textVi ? sha256Hex(textVi) : Promise.resolve(null),
      ]);

      const state = this.getPreviewNarrationState();
      const list = [...(state.packageConfigs[input.packageId] ?? [])];
      const normKey = input.levelOrModeKey || null;
      const idx = list.findIndex(
        (r) =>
          r.targetType === input.targetType &&
          (r.levelOrModeKey || null) === normKey
      );
      const record: NarrationConfigRecord = {
        id:
          idx >= 0
            ? list[idx].id
            : `preview-nc-${input.targetType}-${normKey ?? 'root'}`,
        scope: 'package',
        packageId: input.packageId,
        targetType: input.targetType,
        levelOrModeKey: normKey,
        enabled: input.enabled,
        audioSourceMode: input.audioSourceMode,
        customTextEn: input.customTextEn,
        customTextVi: input.customTextVi,
        audioAssetIdEn: input.audioAssetIdEn ?? null,
        audioUrlEn: input.audioUrlEn ?? null,
        textSha256En: hashEn,
        assetSha256En: input.assetSha256En ?? null,
        audioAssetIdVi: input.audioAssetIdVi ?? null,
        audioUrlVi: input.audioUrlVi ?? null,
        textSha256Vi: hashVi,
        assetSha256Vi: input.assetSha256Vi ?? null,
        updatedAt: new Date().toISOString(),
      };
      if (idx >= 0) {
        list[idx] = record;
      } else {
        list.push(record);
      }
      this.savePreviewNarrationState({
        ...state,
        packageConfigs: { ...state.packageConfigs, [input.packageId]: list },
      });
      return record;
    }

    const res = await this.callAdminNarration<{
      config: Record<string, unknown>;
    }>({
      action: 'upsertPackageConfig',
      packageId: input.packageId,
      targetType: input.targetType,
      levelOrModeKey: input.levelOrModeKey,
      enabled: input.enabled,
      audioSourceMode: input.audioSourceMode,
      customTextEn: input.customTextEn,
      customTextVi: input.customTextVi,
      audioAssetIdEn: input.audioAssetIdEn ?? null,
      audioAssetIdVi: input.audioAssetIdVi ?? null,
    });
    return mapNarrationRecord(res.config, 'package');
  }

  async upsertSessionNarrationOverride(
    input: UpsertSessionNarrationOverrideInput
  ): Promise<NarrationConfigRecord> {
    if (input.isPreviewFallback || input.sessionId.startsWith('preview-')) {
      const textEn = input.customTextEn.trim();
      const textVi = input.customTextVi.trim();
      const [hashEn, hashVi] = await Promise.all([
        textEn ? sha256Hex(textEn) : Promise.resolve(null),
        textVi ? sha256Hex(textVi) : Promise.resolve(null),
      ]);

      const state = this.getPreviewNarrationState();
      const list = [...(state.sessionOverrides[input.sessionId] ?? [])];
      const normKey = input.levelOrModeKey || null;
      const idx = list.findIndex(
        (r) =>
          r.targetType === input.targetType &&
          (r.levelOrModeKey || null) === normKey
      );
      const record: NarrationConfigRecord = {
        id:
          idx >= 0
            ? list[idx].id
            : `preview-so-${input.targetType}-${normKey ?? 'root'}`,
        scope: 'session',
        sessionId: input.sessionId,
        targetType: input.targetType,
        levelOrModeKey: normKey,
        enabled: input.enabled,
        audioSourceMode: input.audioSourceMode,
        customTextEn: input.customTextEn,
        customTextVi: input.customTextVi,
        audioAssetIdEn: input.audioAssetIdEn ?? null,
        audioUrlEn: input.audioUrlEn ?? null,
        textSha256En: hashEn,
        assetSha256En: input.assetSha256En ?? null,
        audioAssetIdVi: input.audioAssetIdVi ?? null,
        audioUrlVi: input.audioUrlVi ?? null,
        textSha256Vi: hashVi,
        assetSha256Vi: input.assetSha256Vi ?? null,
        updatedAt: new Date().toISOString(),
      };
      if (idx >= 0) {
        list[idx] = record;
      } else {
        list.push(record);
      }
      this.savePreviewNarrationState({
        ...state,
        sessionOverrides: {
          ...state.sessionOverrides,
          [input.sessionId]: list,
        },
      });
      return record;
    }

    const res = await this.callAdminNarration<{
      override: Record<string, unknown>;
    }>({
      action: 'upsertSessionOverride',
      sessionId: input.sessionId,
      targetType: input.targetType,
      levelOrModeKey: input.levelOrModeKey,
      enabled: input.enabled,
      audioSourceMode: input.audioSourceMode,
      customTextEn: input.customTextEn,
      customTextVi: input.customTextVi,
      audioAssetIdEn: input.audioAssetIdEn ?? null,
      audioAssetIdVi: input.audioAssetIdVi ?? null,
    });
    return mapNarrationRecord(res.override, 'session');
  }

  async uploadCustomNarrationAudio(
    input: UploadCustomNarrationAudioInput
  ): Promise<UploadedNarrationAsset> {
    if (input.isPreviewFallback) {
      const safeMime = input.mimeType || 'audio/mpeg';
      const cleanKey = input.assetKey.replace(/[^a-zA-Z0-9._-]/g, '-');
      return {
        id: `preview-asset-${Date.now()}-${cleanKey}`,
        assetKey: cleanKey,
        publicUrl: `data:${safeMime};base64,${input.base64Data}`,
        language: input.language,
        sourceMode: 'custom_upload',
      };
    }

    const res = await this.callAdminNarration<{
      asset: Record<string, unknown>;
    }>({
      action: 'uploadCustomAudio',
      fileName: input.fileName,
      mimeType: input.mimeType,
      base64Data: input.base64Data,
      language: input.language,
      assetKey: input.assetKey,
    });

    const asset = res.asset ?? {};
    return {
      id: String(asset.id ?? ''),
      assetKey: String(asset.assetKey ?? asset.asset_key ?? input.assetKey),
      publicUrl: String(asset.publicUrl ?? asset.public_url ?? ''),
      language: (asset.language ?? input.language) as 'en' | 'vi' | 'bilingual',
      sourceMode: 'custom_upload',
    };
  }

  getAudioMuted(): boolean {
    try {
      return localStorage.getItem(AUDIO_MUTED_KEY) === 'true';
    } catch {
      return false;
    }
  }

  setAudioMuted(muted: boolean): void {
    try {
      localStorage.setItem(AUDIO_MUTED_KEY, String(muted));
    } catch {
      // Ignore storage errors
    }
  }
}

export const dataStore: DataStore = new SupabaseDataStore();
