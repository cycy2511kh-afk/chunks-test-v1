import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActiveLiveSession } from '../components/LiveObserveBoard';
import { Attempt, ObserveSession } from '../types/scoring';
import {
  applyPrimaryScoreTransition,
  applyProbeActionTransition,
  computePositiveStreak,
  createInitialSaveFeedback,
  getColorDisplayLabel,
  getUnsavedAttemptsSorted,
  saveFeedbackReducer,
} from './live-save';

const mockSupabaseFrom = vi.fn();

vi.mock('./supabase', () => ({
  supabaseUrl: 'https://example.supabase.co',
  supabaseAnonKey: 'test-anon-key',
  supabase: {
    from: (...args: unknown[]) => mockSupabaseFrom(...args),
    auth: {
      getSession: vi.fn(),
      refreshSession: vi.fn(),
      getUser: vi.fn(),
      signOut: vi.fn(),
      setSession: vi.fn(),
    },
    rpc: vi.fn(),
  },
}));

import { SupabaseDataStore } from './data-store';

function makeSession(overrides?: Partial<ActiveLiveSession>): ActiveLiveSession {
  return {
    id: 'ses-1',
    teacherId: 'teacher-1',
    title: 'Day 1',
    studentIds: ['stu-1', 'stu-2'],
    startedAt: '2026-12-08T10:00:00.000Z',
    attempts: [],
    activeStudentIndex: 0,
    currentQuestionByStudent: { 'stu-1': 1, 'stu-2': 1 },
    maxQuestionByStudent: { 'stu-1': 1, 'stu-2': 1 },
    ...overrides,
  };
}

function makeAttempt(overrides?: Partial<Attempt>): Attempt {
  return {
    id: 'att-1',
    sessionId: 'ses-1',
    studentId: 'stu-1',
    questionNumber: 1,
    status: 'finalized',
    enteredProbeFlow: false,
    probeEventCount: 0,
    effectiveColor: 'purple',
    timestamp: '2026-12-08T10:00:01.000Z',
    ...overrides,
  };
}

describe('live-save feedback reducer', () => {
  it('creates idle initial feedback and resolves color display labels', () => {
    const initial = createInitialSaveFeedback();
    expect(initial).toEqual({
      phase: 'idle',
      questionNumber: null,
      color: null,
      attemptStatus: null,
      message: 'Ready',
      hitSeq: 0,
      unsavedAttemptsByQ: {},
      latestHitSeqByQ: {},
    });
    expect(getColorDisplayLabel('purple')).toBe('Purple');
    expect(getColorDisplayLabel('indigo')).toBe('Indigo');
    expect(getColorDisplayLabel('yellow')).toBe('Yellow');
  });

  it('transitions idle -> saving -> saved for finalized and probe attempts', () => {
    const q1 = makeAttempt({ questionNumber: 1, effectiveColor: 'purple' });
    let state = createInitialSaveFeedback();

    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'purple',
      attemptStatus: 'finalized',
    });
    expect(state.phase).toBe('saving');
    expect(state.hitSeq).toBe(1);
    expect(state.message).toBe('Saving Q1...');

    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 1,
      attempt: q1,
    });
    expect(state.phase).toBe('saved');
    expect(state.message).toBe('Saved · Q1 Purple');
    expect(state.unsavedAttemptsByQ).toEqual({});

    const q2Probe = makeAttempt({
      id: 'att-2',
      questionNumber: 2,
      status: 'probe_open',
      enteredProbeFlow: true,
      probeEventCount: 1,
      effectiveColor: 'green',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'blue',
      attemptStatus: 'probe_open',
    });
    expect(state.hitSeq).toBe(2);
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 2,
      attempt: q2Probe,
    });
    expect(state.phase).toBe('saved');
    expect(state.message).toBe('Saved · Q2 Probe n=2');
  });

  it('transitions idle -> saving -> not-saved for offline and server failures', () => {
    const q1 = makeAttempt({ questionNumber: 1, effectiveColor: 'red' });
    let state = createInitialSaveFeedback();

    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'red',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1,
      isOffline: true,
      errorDetail: 'Offline — result not saved.',
    });
    expect(state.phase).toBe('not-saved');
    expect(state.message).toBe('Not saved · Offline');
    expect(state.errorDetail).toBe('Offline — result not saved.');
    expect(state.unsavedAttemptsByQ[1]).toEqual(q1);

    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'red',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 2,
      attempt: q1,
      isOffline: false,
      errorDetail: 'HTTP 500',
    });
    expect(state.phase).toBe('not-saved');
    expect(state.message).toBe('Not saved · Sync failed');
    expect(state.errorDetail).toBe('HTTP 500');
  });

  it('preserves unsaved Q1 across Q2 success and clears after retry', () => {
    const q1 = makeAttempt({ id: 'att-1', questionNumber: 1, effectiveColor: 'red' });
    const q2 = makeAttempt({ id: 'att-2', questionNumber: 2, effectiveColor: 'purple' });
    let state = createInitialSaveFeedback();

    // Q1 fails
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'red',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1,
      isOffline: false,
      errorDetail: 'Server 500',
    });

    // Q2 succeeds
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'purple',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 2,
      attempt: q2,
    });

    expect(state.phase).toBe('not-saved');
    expect(state.message).toBe('Saved Q2 · 1 unsaved');
    expect(getUnsavedAttemptsSorted(state)).toEqual([q1]);

    // Retry Q1 succeeds
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: q1.effectiveColor,
      attemptStatus: q1.status,
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 3,
      attempt: q1,
    });

    expect(state.phase).toBe('saved');
    expect(state.message).toBe('Saved · Q1 Red');
    expect(state.unsavedAttemptsByQ).toEqual({});
  });

  it('guards against stale hitSeq outcomes', () => {
    const q1 = makeAttempt({ id: 'att-1', questionNumber: 1, effectiveColor: 'orange' });
    const q2 = makeAttempt({ id: 'att-2', questionNumber: 2, effectiveColor: 'purple' });
    let state = createInitialSaveFeedback();

    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'orange',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'purple',
      attemptStatus: 'finalized',
    });
    expect(state.hitSeq).toBe(2);

    // Stale Q1 success arrives while Q2 is saving -> ignored
    const afterStaleSuccess = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 1,
      attempt: q1,
    });
    expect(afterStaleSuccess.phase).toBe('saving');
    expect(afterStaleSuccess.message).toBe('Saving Q2...');

    // Stale Q1 failure arrives while Q2 is saving -> records Q1 unsaved, keeps Q2 saving
    const afterStaleFail = saveFeedbackReducer(afterStaleSuccess, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1,
      isOffline: false,
      errorDetail: 'Timeout',
    });
    expect(afterStaleFail.phase).toBe('saving');
    expect(afterStaleFail.unsavedAttemptsByQ[1]).toEqual(q1);

    // When Q2 finishes, Q1 unsaved surfaces immediately
    const afterQ2Success = saveFeedbackReducer(afterStaleFail, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 2,
      attempt: q2,
    });
    expect(afterQ2Success.phase).toBe('not-saved');
    expect(afterQ2Success.message).toBe('Saved Q2 · 1 unsaved');
  });

  it('handles Esc probe cancellation and preserves unrelated unsaved questions', () => {
    const q1 = makeAttempt({ id: 'att-1', questionNumber: 1, effectiveColor: 'red' });
    const q2Probe = makeAttempt({
      id: 'att-2',
      questionNumber: 2,
      status: 'probe_open',
      enteredProbeFlow: true,
      effectiveColor: 'green',
    });

    let state = createInitialSaveFeedback();
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'green',
      attemptStatus: 'probe_open',
    });
    state = saveFeedbackReducer(state, {
      type: 'PROBE_CANCELLED',
      questionNumber: 2,
    });
    expect(state.phase).toBe('not-saved');
    expect(state.message).toBe('Cancelled · Q2 not saved');
    expect(state.hitSeq).toBe(2);

    // Late failure for cancelled pre-cancel probe does not re-add to unsavedAttemptsByQ
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q2Probe,
      errorDetail: 'Late error',
    });
    expect(state.unsavedAttemptsByQ).toEqual({});

    // If Q1 was unsaved and Q2 probe is cancelled, Q1 remains unsaved
    state = saveFeedbackReducer(createInitialSaveFeedback(), {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'red',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1,
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'green',
      attemptStatus: 'probe_open',
    });
    state = saveFeedbackReducer(state, {
      type: 'PROBE_CANCELLED',
      questionNumber: 2,
    });
    expect(state.phase).toBe('not-saved');
    expect(state.message).toBe('Cancelled Q2 · 1 unsaved');
    expect(state.unsavedAttemptsByQ[1]).toEqual(q1);

    // RESET_FEEDBACK restores idle
    state = saveFeedbackReducer(state, { type: 'RESET_FEEDBACK' });
    expect(state).toEqual(createInitialSaveFeedback());
  });
});

describe('pure scoring transition helpers & streak calculation', () => {
  it('applies primary finalized and probe_open transitions without mutating input', () => {
    const initial = makeSession();
    const res1 = applyPrimaryScoreTransition(initial, 'stu-1', 'purple', {
      nowIso: '2026-12-08T10:00:01.000Z',
      generateId: () => 'id-1',
    });

    expect(initial.attempts).toHaveLength(0);
    expect(res1.attempt).toMatchObject({
      id: 'id-1',
      questionNumber: 1,
      status: 'finalized',
      enteredProbeFlow: false,
      probeEventCount: 0,
      effectiveColor: 'purple',
    });
    expect(res1.session.currentQuestionByStudent['stu-1']).toBe(2);
    expect(res1.session.maxQuestionByStudent['stu-1']).toBe(2);

    // Rapid sequence: Green -> Blue Continue -> Indigo Done on Q2
    const resGreen = applyPrimaryScoreTransition(res1.session, 'stu-1', 'green', {
      nowIso: '2026-12-08T10:00:02.000Z',
      generateId: () => 'id-2',
    });
    expect(resGreen.attempt.status).toBe('probe_open');
    expect(resGreen.session.currentQuestionByStudent['stu-1']).toBe(2);

    const resContinue = applyProbeActionTransition(
      resGreen.session,
      'stu-1',
      'continue',
      { nowIso: '2026-12-08T10:00:03.000Z' }
    );
    expect(resContinue?.attempt?.probeEventCount).toBe(1);
    expect(resContinue?.attempt?.status).toBe('probe_open');
    expect(resContinue?.color).toBe('blue');

    const resDone = applyProbeActionTransition(
      resContinue!.session,
      'stu-1',
      'done',
      { nowIso: '2026-12-08T10:00:04.000Z' }
    );
    expect(resDone?.attempt).toMatchObject({
      id: 'id-2',
      status: 'finalized',
      probeEventCount: 2,
      effectiveColor: 'indigo',
    });
    expect(resDone?.session.currentQuestionByStudent['stu-1']).toBe(3);
  });

  it('handles probe fail and cancel transitions cleanly', () => {
    const s0 = makeSession();
    const sGreen = applyPrimaryScoreTransition(s0, 'stu-2', 'green', {
      generateId: () => 'id-probe',
    }).session;

    const resFail = applyProbeActionTransition(sGreen, 'stu-2', 'fail');
    expect(resFail?.attempt?.effectiveColor).toBe('yellow');
    expect(resFail?.attempt?.status).toBe('finalized');
    expect(resFail?.attempt?.probeEventCount).toBe(0);
    expect(resFail?.session.currentQuestionByStudent['stu-2']).toBe(2);

    const sGreen2 = applyPrimaryScoreTransition(resFail!.session, 'stu-2', 'green', {
      generateId: () => 'id-probe-2',
    }).session;
    const resCancel = applyProbeActionTransition(sGreen2, 'stu-2', 'cancel');
    expect(resCancel?.attempt).toBeNull();
    expect(resCancel?.cancelledAttempt?.id).toBe('id-probe-2');
    expect(resCancel?.session.attempts).toHaveLength(1);
    expect(resCancel?.session.currentQuestionByStudent['stu-2']).toBe(2);
    expect(applyProbeActionTransition(resCancel!.session, 'stu-2', 'done')).toBeNull();
  });

  it('computes positive finalized streak sorted by questionNumber ascending', () => {
    const attempts: Attempt[] = [
      // Out of order questions for stu-1: Q1 purple, Q2 red (reset), Q3 indigo, Q4 purple -> streak = 2
      makeAttempt({ id: 'a4', studentId: 'stu-1', questionNumber: 4, effectiveColor: 'purple' }),
      makeAttempt({ id: 'a2', studentId: 'stu-1', questionNumber: 2, effectiveColor: 'red' }),
      makeAttempt({ id: 'a3', studentId: 'stu-1', questionNumber: 3, effectiveColor: 'indigo', enteredProbeFlow: true, probeEventCount: 1 }),
      makeAttempt({ id: 'a1', studentId: 'stu-1', questionNumber: 1, effectiveColor: 'purple' }),
      // Open probe at Q5 should NOT affect finalized streak
      makeAttempt({ id: 'a5', studentId: 'stu-1', questionNumber: 5, status: 'probe_open', enteredProbeFlow: true, effectiveColor: 'green' }),
      // Unrelated student
      makeAttempt({ id: 'b1', studentId: 'stu-2', questionNumber: 1, effectiveColor: 'yellow' }),
    ];

    expect(computePositiveStreak(attempts, 'stu-1')).toBe(2);
    expect(computePositiveStreak(attempts, 'stu-2')).toBe(0);
  });
});

describe('SupabaseDataStore live-save queue & offline behavior', () => {
  const originalNavigator = globalThis.navigator;

  beforeEach(() => {
    mockSupabaseFrom.mockReset();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
    });
  });

  function setOnlineStatus(onLine: boolean) {
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine },
      configurable: true,
    });
  }

  it('fails fast when offline in saveLiveAttempt and deleteSession', async () => {
    setOnlineStatus(false);
    const store = new SupabaseDataStore();
    const meta: Omit<ObserveSession, 'attempts'> = {
      id: 'ses-offline',
      teacherId: 'teacher-1',
      title: 'Day 1',
      studentIds: ['stu-1'],
      startedAt: '2026-12-08T10:00:00.000Z',
      finishedAt: '2026-12-08T10:00:00.000Z',
    };

    await expect(
      store.saveLiveAttempt(meta, makeAttempt({ sessionId: meta.id }))
    ).rejects.toThrow('Offline');

    await expect(store.deleteSession(meta.id)).rejects.toThrow('Offline');
    expect(mockSupabaseFrom).not.toHaveBeenCalled();
  });

  it('isolates per-session queue errors and upserts session once until error or delete', async () => {
    setOnlineStatus(true);
    const store = new SupabaseDataStore();
    const meta: Omit<ObserveSession, 'attempts'> = {
      id: 'ses-q',
      teacherId: 'teacher-1',
      title: 'Day 1',
      studentIds: ['stu-1'],
      startedAt: '2026-12-08T10:00:00.000Z',
      finishedAt: '2026-12-08T10:00:00.000Z',
    };

    const sessionUpserts: unknown[] = [];
    const attemptUpserts: unknown[] = [];
    let failFirstAttempt = true;

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'scoring_sessions') {
        return {
          upsert: vi.fn(async (payload: unknown) => {
            sessionUpserts.push(payload);
            return { error: null };
          }),
          delete: vi.fn(() => ({
            eq: vi.fn(async () => ({ error: null })),
          })),
        };
      }
      if (table === 'scoring_attempts') {
        return {
          upsert: vi.fn(async (payload: unknown) => {
            attemptUpserts.push(payload);
            if (failFirstAttempt) {
              failFirstAttempt = false;
              return { error: { message: 'Internal Server Error', status: 500 } };
            }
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

    const a1 = makeAttempt({ id: 'a1', sessionId: meta.id, questionNumber: 1 });
    const a2 = makeAttempt({ id: 'a2', sessionId: meta.id, questionNumber: 2 });

    // First write fails; queue remains healthy for second write and retry
    await expect(store.saveLiveAttempt(meta, a1)).rejects.toThrow(
      'Internal Server Error'
    );
    await expect(store.saveLiveAttempt(meta, a2)).resolves.toBeUndefined();
    await expect(store.saveLiveAttempt(meta, a1)).resolves.toBeUndefined();

    // First failure reset createdLiveSessions, second succeeded (1 session upsert), third skipped session upsert
    expect(sessionUpserts).toHaveLength(2);
    expect(attemptUpserts).toHaveLength(3);

    // Delete resets createdLiveSessions so a subsequent write upserts scoring_sessions again
    await expect(store.deleteSession(meta.id)).resolves.toBeUndefined();
    await expect(store.saveLiveAttempt(meta, a2)).resolves.toBeUndefined();
    expect(sessionUpserts).toHaveLength(3);
  });

  it('makes saveSession upsert-safe and deletes lingering probe_open attempts', async () => {
    setOnlineStatus(true);
    const store = new SupabaseDataStore();
    const deleteEqCalls: Array<[string, string]> = [];

    mockSupabaseFrom.mockImplementation((table: string) => {
      if (table === 'scoring_sessions') {
        return {
          upsert: vi.fn(async () => ({ error: null })),
        };
      }
      if (table === 'scoring_attempts') {
        return {
          upsert: vi.fn(async (rows: unknown[]) => {
            expect(rows).toHaveLength(1);
            return { error: null };
          }),
          delete: vi.fn(() => {
            const chain = {
              eq: vi.fn((col: string, val: string) => {
                deleteEqCalls.push([col, val]);
                return chain;
              }),
              then: (resolve: (val: { error: null }) => void) =>
                Promise.resolve({ error: null }).then(resolve),
            };
            return chain;
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const session: ObserveSession = {
      id: 'ses-save',
      teacherId: 'teacher-1',
      title: 'Day 1',
      studentIds: ['stu-1'],
      startedAt: '2026-12-08T10:00:00.000Z',
      finishedAt: '2026-12-08T10:05:00.000Z',
      attempts: [
        makeAttempt({ id: 'a1', sessionId: 'ses-save', questionNumber: 1, status: 'finalized' }),
        makeAttempt({ id: 'a2', sessionId: 'ses-save', questionNumber: 2, status: 'probe_open', effectiveColor: 'green', enteredProbeFlow: true }),
      ],
    };

    await expect(store.saveSession(session)).resolves.toEqual(session);
    expect(deleteEqCalls).toEqual([
      ['session_id', 'ses-save'],
      ['status', 'probe_open'],
    ]);
  });
});

describe('regression probes: saveFeedbackReducer stale/re-score edge cases', () => {
  it('clears unsaved Q1 when Q1 is re-scored and succeeds before Q2 settles', () => {
    const q1Red = makeAttempt({
      id: 'att-1',
      questionNumber: 1,
      effectiveColor: 'red',
      timestamp: '2026-12-08T10:00:01.000Z',
    });
    const q1Purple = makeAttempt({
      id: 'att-1',
      questionNumber: 1,
      effectiveColor: 'purple',
      timestamp: '2026-12-08T10:00:02.000Z',
    });
    const q2Orange = makeAttempt({
      id: 'att-2',
      questionNumber: 2,
      effectiveColor: 'orange',
      timestamp: '2026-12-08T10:00:03.000Z',
    });

    let state = createInitialSaveFeedback();
    // Q1 Red fails
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'red',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1Red,
      errorDetail: 'HTTP 500',
    });

    // User goes back to Q1, re-scores Purple (hitSeq 2), then scores Q2 Orange (hitSeq 3) before hitSeq 2 settles
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'purple',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'orange',
      attemptStatus: 'finalized',
    });

    // FIFO queue settles hitSeq 2 (Q1 Purple) then hitSeq 3 (Q2 Orange)
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 2,
      attempt: q1Purple,
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 3,
      attempt: q2Orange,
    });

    expect(state.unsavedAttemptsByQ).toEqual({});
    expect(state.phase).toBe('saved');
    expect(state.message).toBe('Saved · Q2 Orange');
  });

  it('surfaces not-saved when an earlier question fails after a newer question already saved', () => {
    const q1 = makeAttempt({ id: 'att-1', questionNumber: 1, effectiveColor: 'red' });
    const q2 = makeAttempt({ id: 'att-2', questionNumber: 2, effectiveColor: 'purple' });

    let state = createInitialSaveFeedback();
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'red',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 2,
      color: 'purple',
      attemptStatus: 'finalized',
    });

    // Q2 settles first as saved
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 2,
      attempt: q2,
    });
    // Q1 fails afterwards
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1,
      errorDetail: 'HTTP 500',
    });

    expect(state.unsavedAttemptsByQ[1]).toEqual(q1);
    expect(state.phase).toBe('not-saved');
  });

  it('ignores late HIT_FAILED from a cancelled probe after the same question was re-scored', () => {
    const q1Green = makeAttempt({
      id: 'att-1',
      questionNumber: 1,
      status: 'probe_open',
      enteredProbeFlow: true,
      effectiveColor: 'green',
      timestamp: '2026-12-08T10:00:01.000Z',
    });
    const q1Purple = makeAttempt({
      id: 'att-1-new',
      questionNumber: 1,
      status: 'finalized',
      enteredProbeFlow: false,
      effectiveColor: 'purple',
      timestamp: '2026-12-08T10:00:02.000Z',
    });

    let state = createInitialSaveFeedback();
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'green',
      attemptStatus: 'probe_open',
    });
    state = saveFeedbackReducer(state, {
      type: 'PROBE_CANCELLED',
      questionNumber: 1,
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_STARTED',
      questionNumber: 1,
      color: 'purple',
      attemptStatus: 'finalized',
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_SUCCEEDED',
      hitSeq: 3,
      attempt: q1Purple,
    });
    state = saveFeedbackReducer(state, {
      type: 'HIT_FAILED',
      hitSeq: 1,
      attempt: q1Green,
      errorDetail: 'Late timeout',
    });

    expect(state.unsavedAttemptsByQ).toEqual({});
    expect(state.phase).toBe('saved');
  });
});
