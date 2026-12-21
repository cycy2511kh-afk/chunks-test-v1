import type { ActiveLiveSession } from '../components/LiveObserveBoard';
import { Attempt, PrimaryColor, SpectrumColor } from '../types/scoring';
import { SPECTRUM_META } from './metrics';

export type HitSavePhase = 'idle' | 'saving' | 'saved' | 'not-saved';

export interface StudentSaveFeedback {
  phase: HitSavePhase;
  questionNumber: number | null;
  color: SpectrumColor | null;
  attemptStatus: Attempt['status'] | null;
  message: string;
  errorDetail?: string;
  hitSeq: number;
  unsavedAttemptsByQ: Record<number, Attempt>;
  latestHitSeqByQ: Record<number, number>;
}

export type SaveFeedbackAction =
  | {
      type: 'HIT_STARTED';
      hitSeq?: number;
      questionNumber: number;
      color: SpectrumColor;
      attemptStatus: Attempt['status'];
    }
  | {
      type: 'HIT_SUCCEEDED';
      hitSeq: number;
      attempt: Attempt;
    }
  | {
      type: 'HIT_FAILED';
      hitSeq: number;
      attempt: Attempt;
      isOffline?: boolean;
      errorDetail?: string;
    }
  | {
      type: 'PROBE_CANCELLED';
      hitSeq?: number;
      questionNumber: number;
    }
  | {
      type: 'RESET_FEEDBACK';
    };

export function createInitialSaveFeedback(): StudentSaveFeedback {
  return {
    phase: 'idle',
    questionNumber: null,
    color: null,
    attemptStatus: null,
    message: 'Ready',
    hitSeq: 0,
    unsavedAttemptsByQ: {},
    latestHitSeqByQ: {},
  };
}

export function getColorDisplayLabel(color: SpectrumColor): string {
  return SPECTRUM_META[color].label;
}

export function getUnsavedAttemptsSorted(
  feedback: StudentSaveFeedback
): Attempt[] {
  return Object.values(feedback.unsavedAttemptsByQ).sort(
    (a, b) => a.questionNumber - b.questionNumber
  );
}

export function saveFeedbackReducer(
  state: StudentSaveFeedback,
  action: SaveFeedbackAction
): StudentSaveFeedback {
  switch (action.type) {
    case 'HIT_STARTED': {
      const nextHitSeq = action.hitSeq ?? state.hitSeq + 1;
      return {
        ...state,
        phase: 'saving',
        questionNumber: action.questionNumber,
        color: action.color,
        attemptStatus: action.attemptStatus,
        message: `Saving Q${action.questionNumber}...`,
        errorDetail: undefined,
        hitSeq: nextHitSeq,
        latestHitSeqByQ: {
          ...state.latestHitSeqByQ,
          [action.questionNumber]: Math.max(
            state.latestHitSeqByQ[action.questionNumber] ?? 0,
            nextHitSeq
          ),
        },
      };
    }

    case 'HIT_SUCCEEDED': {
      const qNum = action.attempt.questionNumber;
      const existingUnsaved = state.unsavedAttemptsByQ[qNum];
      const nextUnsaved = { ...state.unsavedAttemptsByQ };
      const latestForQ = state.latestHitSeqByQ[qNum] ?? 0;

      if (
        existingUnsaved &&
        (action.hitSeq >= latestForQ ||
          (existingUnsaved.id === action.attempt.id &&
            existingUnsaved.timestamp === action.attempt.timestamp))
      ) {
        delete nextUnsaved[qNum];
      }

      if (action.hitSeq !== state.hitSeq) {
        if (existingUnsaved && !(qNum in nextUnsaved)) {
          return {
            ...state,
            unsavedAttemptsByQ: nextUnsaved,
          };
        }
        return state;
      }

      const remainingCount = Object.keys(nextUnsaved).length;
      if (remainingCount > 0) {
        return {
          ...state,
          phase: 'not-saved',
          questionNumber: qNum,
          color: action.attempt.effectiveColor,
          attemptStatus: action.attempt.status,
          message: `Saved Q${qNum} · ${remainingCount} unsaved`,
          errorDetail: undefined,
          unsavedAttemptsByQ: nextUnsaved,
        };
      }

      const label = getColorDisplayLabel(action.attempt.effectiveColor);
      const message =
        action.attempt.status === 'finalized'
          ? `Saved · Q${qNum} ${label}`
          : `Saved · Q${qNum} Probe n=${action.attempt.probeEventCount + 1}`;

      return {
        ...state,
        phase: 'saved',
        questionNumber: qNum,
        color: action.attempt.effectiveColor,
        attemptStatus: action.attempt.status,
        message,
        errorDetail: undefined,
        unsavedAttemptsByQ: nextUnsaved,
      };
    }

    case 'HIT_FAILED': {
      const qNum = action.attempt.questionNumber;
      const latestForQ = state.latestHitSeqByQ[qNum] ?? 0;

      // Ignore a stale pre-cancel or superseded failure for the same question.
      if (action.hitSeq < latestForQ) {
        return state;
      }

      const nextUnsaved = {
        ...state.unsavedAttemptsByQ,
        [qNum]: action.attempt,
      };

      const shouldUpdateStatus =
        action.hitSeq === state.hitSeq || state.phase !== 'saving';

      if (!shouldUpdateStatus) {
        return {
          ...state,
          unsavedAttemptsByQ: nextUnsaved,
        };
      }

      return {
        ...state,
        phase: 'not-saved',
        questionNumber: qNum,
        color: action.attempt.effectiveColor,
        attemptStatus: action.attempt.status,
        message: action.isOffline
          ? 'Not saved · Offline'
          : 'Not saved · Sync failed',
        errorDetail: action.errorDetail,
        unsavedAttemptsByQ: nextUnsaved,
      };
    }

    case 'PROBE_CANCELLED': {
      const nextHitSeq = action.hitSeq ?? state.hitSeq + 1;
      const nextUnsaved = { ...state.unsavedAttemptsByQ };
      delete nextUnsaved[action.questionNumber];
      const remainingCount = Object.keys(nextUnsaved).length;

      return {
        ...state,
        phase: 'not-saved',
        questionNumber: action.questionNumber,
        color: null,
        attemptStatus: null,
        message:
          remainingCount > 0
            ? `Cancelled Q${action.questionNumber} · ${remainingCount} unsaved`
            : `Cancelled · Q${action.questionNumber} not saved`,
        errorDetail: undefined,
        hitSeq: nextHitSeq,
        unsavedAttemptsByQ: nextUnsaved,
        latestHitSeqByQ: {
          ...state.latestHitSeqByQ,
          [action.questionNumber]: Math.max(
            state.latestHitSeqByQ[action.questionNumber] ?? 0,
            nextHitSeq
          ),
        },
      };
    }

    case 'RESET_FEEDBACK':
      return createInitialSaveFeedback();
  }
}

export interface PrimaryScoreTransitionResult {
  session: ActiveLiveSession;
  attempt: Attempt;
  questionNumber: number;
}

export function applyPrimaryScoreTransition(
  session: ActiveLiveSession,
  studentId: string,
  color: PrimaryColor,
  options?: { nowIso?: string; generateId?: () => string; testItemId?: string }
): PrimaryScoreTransitionResult {
  const idx = session.studentIds.indexOf(studentId);
  const qNum = session.currentQuestionByStudent[studentId] ?? 1;
  const existingIdx = session.attempts.findIndex(
    (a) => a.studentId === studentId && a.questionNumber === qNum
  );
  const timestamp = options?.nowIso ?? new Date().toISOString();
  const attemptId =
    existingIdx >= 0
      ? session.attempts[existingIdx].id
      : options?.generateId?.() ?? crypto.randomUUID();
  const resolvedTestItemId =
    options?.testItemId ??
    (existingIdx >= 0 ? session.attempts[existingIdx].testItemId : undefined);

  const nextAttempt: Attempt =
    color === 'green'
      ? {
          id: attemptId,
          sessionId: session.id,
          studentId,
          questionNumber: qNum,
          status: 'probe_open',
          enteredProbeFlow: true,
          probeEventCount: 0,
          effectiveColor: 'green',
          timestamp,
          ...(resolvedTestItemId ? { testItemId: resolvedTestItemId } : {}),
        }
      : {
          id: attemptId,
          sessionId: session.id,
          studentId,
          questionNumber: qNum,
          status: 'finalized',
          enteredProbeFlow: false,
          probeEventCount: 0,
          effectiveColor: color,
          timestamp,
          ...(resolvedTestItemId ? { testItemId: resolvedTestItemId } : {}),
        };

  const nextAttempts = [...session.attempts];
  if (existingIdx >= 0) {
    nextAttempts[existingIdx] = nextAttempt;
  } else {
    nextAttempts.push(nextAttempt);
  }

  const nextQ = color === 'green' ? qNum : qNum + 1;
  const nextMax = Math.max(session.maxQuestionByStudent[studentId] ?? 1, nextQ);

  return {
    session: {
      ...session,
      activeStudentIndex: idx >= 0 ? idx : session.activeStudentIndex,
      attempts: nextAttempts,
      currentQuestionByStudent: {
        ...session.currentQuestionByStudent,
        [studentId]: nextQ,
      },
      maxQuestionByStudent: {
        ...session.maxQuestionByStudent,
        [studentId]: nextMax,
      },
    },
    attempt: nextAttempt,
    questionNumber: qNum,
  };
}

export type ProbeAction = 'fail' | 'continue' | 'done' | 'cancel';

export interface ProbeActionTransitionResult {
  session: ActiveLiveSession;
  attempt: Attempt | null;
  cancelledAttempt: Attempt | null;
  questionNumber: number;
  color: SpectrumColor | null;
}

export function applyProbeActionTransition(
  session: ActiveLiveSession,
  studentId: string,
  action: ProbeAction,
  options?: { nowIso?: string }
): ProbeActionTransitionResult | null {
  const idx = session.studentIds.indexOf(studentId);
  const qNum = session.currentQuestionByStudent[studentId] ?? 1;
  const existingIdx = session.attempts.findIndex(
    (a) => a.studentId === studentId && a.questionNumber === qNum
  );
  if (existingIdx < 0) return null;

  const current = session.attempts[existingIdx];
  if (current.status !== 'probe_open') return null;

  if (action === 'cancel') {
    const nextAttempts = session.attempts.filter((_, i) => i !== existingIdx);
    return {
      session: {
        ...session,
        activeStudentIndex: idx >= 0 ? idx : session.activeStudentIndex,
        attempts: nextAttempts,
      },
      attempt: null,
      cancelledAttempt: current,
      questionNumber: qNum,
      color: null,
    };
  }

  const timestamp = options?.nowIso ?? new Date().toISOString();
  const nextAttempts = [...session.attempts];

  if (action === 'fail') {
    const nextAttempt: Attempt = {
      ...current,
      status: 'finalized',
      effectiveColor: 'yellow',
      timestamp,
    };
    nextAttempts[existingIdx] = nextAttempt;
    const nextQ = qNum + 1;
    return {
      session: {
        ...session,
        activeStudentIndex: idx >= 0 ? idx : session.activeStudentIndex,
        attempts: nextAttempts,
        currentQuestionByStudent: {
          ...session.currentQuestionByStudent,
          [studentId]: nextQ,
        },
        maxQuestionByStudent: {
          ...session.maxQuestionByStudent,
          [studentId]: Math.max(
            session.maxQuestionByStudent[studentId] ?? 1,
            nextQ
          ),
        },
      },
      attempt: nextAttempt,
      cancelledAttempt: null,
      questionNumber: qNum,
      color: 'yellow',
    };
  }

  if (action === 'continue') {
    const nextAttempt: Attempt = {
      ...current,
      probeEventCount: current.probeEventCount + 1,
      timestamp,
    };
    nextAttempts[existingIdx] = nextAttempt;
    return {
      session: {
        ...session,
        activeStudentIndex: idx >= 0 ? idx : session.activeStudentIndex,
        attempts: nextAttempts,
      },
      attempt: nextAttempt,
      cancelledAttempt: null,
      questionNumber: qNum,
      color: 'blue',
    };
  }

  // action === 'done'
  const nextAttempt: Attempt = {
    ...current,
    status: 'finalized',
    probeEventCount: current.probeEventCount + 1,
    effectiveColor: 'indigo',
    timestamp,
  };
  nextAttempts[existingIdx] = nextAttempt;
  const nextQ = qNum + 1;

  return {
    session: {
      ...session,
      activeStudentIndex: idx >= 0 ? idx : session.activeStudentIndex,
      attempts: nextAttempts,
      currentQuestionByStudent: {
        ...session.currentQuestionByStudent,
        [studentId]: nextQ,
      },
      maxQuestionByStudent: {
        ...session.maxQuestionByStudent,
        [studentId]: Math.max(
          session.maxQuestionByStudent[studentId] ?? 1,
          nextQ
        ),
      },
    },
    attempt: nextAttempt,
    cancelledAttempt: null,
    questionNumber: qNum,
    color: 'indigo',
  };
}

export function computePositiveStreak(
  attempts: Attempt[],
  studentId: string
): number {
  const finalized = attempts
    .filter((a) => a.studentId === studentId && a.status === 'finalized')
    .sort((a, b) => {
      if (a.questionNumber !== b.questionNumber) {
        return a.questionNumber - b.questionNumber;
      }
      const timeA = Date.parse(a.timestamp);
      const timeB = Date.parse(b.timestamp);
      if (Number.isFinite(timeA) && Number.isFinite(timeB) && timeA !== timeB) {
        return timeA - timeB;
      }
      return 0;
    });

  let streak = 0;
  for (const attempt of finalized) {
    if (
      attempt.effectiveColor === 'indigo' ||
      attempt.effectiveColor === 'purple'
    ) {
      streak += 1;
    } else if (
      attempt.effectiveColor === 'red' ||
      attempt.effectiveColor === 'orange' ||
      attempt.effectiveColor === 'yellow'
    ) {
      streak = 0;
    }
  }
  return streak;
}
