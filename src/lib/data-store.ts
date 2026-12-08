import {
  AccountStatus,
  Attempt,
  ObserveSession,
  Student,
  UserAccount,
  UserRole,
} from '../types/scoring';
import { supabase, supabaseAnonKey, supabaseUrl } from './supabase';

export type SyncBackendMode = 'supabase';

export const USERNAME_REGEX = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase();
}

export interface CreateAccountInput {
  username: string;
  name: string;
  password: string;
  role: UserRole;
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
  getAudioMuted(): boolean;
  setAudioMuted(muted: boolean): void;
}

const AUDIO_MUTED_KEY = 'chunks_scoring_v2_audio_muted';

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

interface StudentRow {
  id: string;
  teacher_id: string;
  name: string;
  created_at: string;
}

interface SessionRow {
  id: string;
  teacher_id: string;
  title: string;
  student_ids: string[] | null;
  started_at: string;
  finished_at: string;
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
}

interface AdminStudentCountRow {
  teacher_id: string;
  student_count: number | string;
}

function mapProfile(row: ProfileRow): UserAccount {
  return {
    id: row.id,
    username: row.username,
    name: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapStudent(row: StudentRow): Student {
  return {
    id: row.id,
    teacherId: row.teacher_id,
    name: row.name,
    createdAt: row.created_at,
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
  };
}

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
      throw new AuthInvalidError('Your session has expired. Please sign in again.', 401);
    }

    const expiresAtMs = (session.expires_at ?? 0) * 1000;
    if (expiresAtMs > 0 && expiresAtMs - Date.now() < 30_000) {
      const { data: refreshed, error: refreshErr } =
        await supabase.auth.refreshSession();
      if (refreshErr || !refreshed.session) {
        throw new AuthInvalidError(
          refreshErr?.message ?? 'Your session has expired. Please sign in again.',
          401
        );
      }
      session = refreshed.session;
    }

    return session.access_token;
  }

  private async callAdminAccounts<T extends Record<string, unknown>>(
    payload: Record<string, unknown>
  ): Promise<T> {
    const token = await this.getValidAccessToken();
    const res = await fetch(`${supabaseUrl}/functions/v1/admin-accounts`, {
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
      throw new Error(body?.error ?? 'Admin account operation failed.');
    }

    return body;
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

    return mapProfile(profile);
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

    return body.profile;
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
    return ((data ?? []) as ProfileRow[]).map(mapProfile);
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
    });
    return res.account;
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
    return res.account;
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
        let query = supabase
          .from('scoring_sessions')
          .select('id, teacher_id, title, student_ids, started_at, finished_at');
        if (teacherId) {
          query = query.eq('teacher_id', teacherId);
        }
        const { data, error } = await query
          .order('started_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        throwIfError(error);
        const batch = (data ?? []) as SessionRow[];
        rows.push(...batch);
        if (batch.length < PAGE_SIZE) break;
      }
      return rows;
    };

    const fetchAllAttempts = async (): Promise<AttemptRow[]> => {
      const rows: AttemptRow[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        let query = supabase
          .from('scoring_attempts')
          .select(
            'id, session_id, teacher_id, student_id, question_number, status, entered_probe_flow, probe_event_count, effective_color, timestamp'
          );
        if (teacherId) {
          query = query.eq('teacher_id', teacherId);
        }
        const { data, error } = await query
          .order('timestamp', { ascending: true })
          .order('question_number', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        throwIfError(error);
        const batch = (data ?? []) as AttemptRow[];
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
    }));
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
        const { error: sessionErr } = await supabase
          .from('scoring_sessions')
          .upsert(
            {
              id: sessionMeta.id,
              teacher_id: sessionMeta.teacherId,
              title: sessionMeta.title,
              student_ids: sessionMeta.studentIds,
              started_at: sessionMeta.startedAt,
              finished_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
          );

        if (sessionErr) {
          this.createdLiveSessions.delete(sessionMeta.id);
          throwIfError(sessionErr);
        }
        this.createdLiveSessions.add(sessionMeta.id);
      }

      const { error: attemptErr } = await supabase
        .from('scoring_attempts')
        .upsert(
          {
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
          },
          { onConflict: 'session_id,student_id,question_number' }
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
      const { error: sessionErr } = await supabase
        .from('scoring_sessions')
        .upsert(
          {
            id: session.id,
            teacher_id: session.teacherId,
            title: session.title,
            student_ids: session.studentIds,
            started_at: session.startedAt,
            finished_at: session.finishedAt,
          },
          { onConflict: 'id' }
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
        const attemptRows = finalizedAttempts.map((a) => ({
          id: a.id,
          session_id: session.id,
          teacher_id: session.teacherId,
          student_id: a.studentId,
          question_number: a.questionNumber,
          status: a.status,
          entered_probe_flow: a.enteredProbeFlow,
          probe_event_count: Math.max(0, a.probeEventCount),
          effective_color: a.effectiveColor,
          timestamp: a.timestamp,
        }));

        const { error: attemptsErr } = await supabase
          .from('scoring_attempts')
          .upsert(attemptRows, {
            onConflict: 'session_id,student_id,question_number',
          });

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
