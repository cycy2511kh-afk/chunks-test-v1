import { ObserveSession } from '../types/scoring';

export interface SessionScopePartition {
  testResultSessions: ObserveSession[];
  observeSessions: ObserveSession[];
}

export function isTestResultSession(
  session: Pick<ObserveSession, 'moduleKey'>
): boolean {
  return Boolean(session.moduleKey);
}

export function isObserveAnalysisSession(
  session: Pick<ObserveSession, 'moduleKey'>
): boolean {
  return !session.moduleKey;
}

export function partitionSessionsByScope(
  sessions: ObserveSession[]
): SessionScopePartition {
  const testResultSessions: ObserveSession[] = [];
  const observeSessions: ObserveSession[] = [];

  for (const session of sessions) {
    if (isTestResultSession(session)) {
      testResultSessions.push(session);
    } else {
      observeSessions.push(session);
    }
  }

  return { testResultSessions, observeSessions };
}
