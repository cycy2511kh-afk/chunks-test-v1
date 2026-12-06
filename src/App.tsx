/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminNavView,
  ObserveSession,
  Student,
  TeacherNavView,
  TimeScope,
  UserAccount,
  WorkspaceRole,
} from './types/scoring';
import {
  CreateAccountInput,
  dataStore,
  isAuthInvalidError,
} from './lib/data-store';
import { LoginScreen } from './components/LoginScreen';
import { Topbar } from './components/Topbar';
import { Sidebar } from './components/Sidebar';
import {
  MobileBottomWorkspaceBar,
  MobileSubNavBar,
} from './components/MobileNavBars';
import { AdminAccountsView } from './components/AdminAccountsView';
import { MyStudentsView } from './components/MyStudentsView';
import { SessionLauncher } from './components/SessionLauncher';
import {
  ActiveLiveSession,
  LiveObserveBoard,
} from './components/LiveObserveBoard';
import { AnalysisView } from './components/AnalysisView';

export default function App() {
  const [isInitializing, setIsInitializing] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [accountStudentCounts, setAccountStudentCounts] = useState<
    Record<string, number>
  >({});
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [allSessions, setAllSessions] = useState<ObserveSession[]>([]);
  const [audioMuted, setAudioMuted] = useState<boolean>(() =>
    dataStore.getAudioMuted()
  );

  // Navigation state
  const [workspace, setWorkspace] = useState<WorkspaceRole>('teacher');
  const [adminView, setAdminView] = useState<AdminNavView>('accounts');
  const [teacherView, setTeacherView] = useState<TeacherNavView>('students');

  // Active full-screen Dark Live Observe session
  const [activeSession, setActiveSession] = useState<ActiveLiveSession | null>(
    null
  );

  // Analysis filter state
  const [analysisStudentId, setAnalysisStudentId] = useState<string | 'all'>(
    'all'
  );
  const [analysisTimeScope, setAnalysisTimeScope] = useState<TimeScope>('all');
  const [analysisSessionId, setAnalysisSessionId] = useState<string>('');

  const resetSessionState = useCallback(() => {
    setCurrentUser(null);
    setAccounts([]);
    setAccountStudentCounts({});
    setAllStudents([]);
    setAllSessions([]);
    setActiveSession(null);
    setWorkspace('teacher');
    setAdminView('accounts');
    setTeacherView('students');
    setAnalysisStudentId('all');
    setAnalysisTimeScope('all');
    setAnalysisSessionId('');
  }, []);

  const hydrateUserWorkspace = useCallback(async (user: UserAccount) => {
    const [students, sessions, adminData] = await Promise.all([
      dataStore.listStudents(user.id),
      dataStore.listSessions(user.id),
      user.role === 'admin'
        ? Promise.all([
            dataStore.listAccounts(),
            dataStore.listAccountStudentCounts(),
          ])
        : Promise.resolve([[], {}] as [UserAccount[], Record<string, number>]),
    ]);

    setCurrentUser(user);
    setAllStudents(students);
    setAllSessions(sessions);
    setAccounts(adminData[0]);
    setAccountStudentCounts(adminData[1]);
    setWorkspace(user.role === 'admin' ? 'admin' : 'teacher');
    setAdminView('accounts');
    setTeacherView('students');
    setAnalysisStudentId('all');
    setAnalysisTimeScope('all');
    setAnalysisSessionId('');
    setActiveSession(null);
  }, []);

  const verifyOrEvictOnAuthError = useCallback(
    async (err: unknown) => {
      if (!isAuthInvalidError(err)) return;
      const active = await dataStore.restoreSession().catch(() => null);
      if (!active) {
        await dataStore.signOut().catch(() => undefined);
        resetSessionState();
      }
    },
    [resetSessionState]
  );

  const refreshAdminSnapshot = useCallback(async () => {
    const [nextAccounts, nextCounts] = await Promise.all([
      dataStore.listAccounts(),
      dataStore.listAccountStudentCounts(),
    ]);
    setAccounts(nextAccounts);
    setAccountStudentCounts(nextCounts);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const user = await dataStore.restoreSession();
        if (!active) return;
        if (user) {
          await hydrateUserWorkspace(user);
        } else {
          resetSessionState();
        }
      } catch {
        if (!active) return;
        await dataStore.signOut().catch(() => undefined);
        resetSessionState();
      } finally {
        if (active) {
          setIsInitializing(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [hydrateUserWorkspace, resetSessionState]);

  // Teacher-scoped data strictly filtered by currentUser.id
  const teacherStudents = useMemo(() => {
    if (!currentUser) return [];
    return allStudents.filter((s) => s.teacherId === currentUser.id);
  }, [allStudents, currentUser]);

  const teacherSessions = useMemo(() => {
    if (!currentUser) return [];
    return allSessions.filter((s) => s.teacherId === currentUser.id);
  }, [allSessions, currentUser]);

  const handleSignIn = useCallback(
    async (
      username: string,
      password: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        const user = await dataStore.signIn(username, password);
        await hydrateUserWorkspace(user);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Unable to sign in. Please try again.',
        };
      }
    },
    [hydrateUserWorkspace]
  );

  const handleSignOut = useCallback(async () => {
    await dataStore.signOut().catch(() => undefined);
    resetSessionState();
  }, [resetSessionState]);

  const handleSelectWorkspace = useCallback(
    (next: WorkspaceRole) => {
      if (next === 'admin' && currentUser?.role !== 'admin') return;
      setWorkspace(next);
      if (next === 'admin' && currentUser?.role === 'admin') {
        void refreshAdminSnapshot().catch((err) => {
          void verifyOrEvictOnAuthError(err);
        });
      }
    },
    [currentUser, refreshAdminSnapshot, verifyOrEvictOnAuthError]
  );

  // Admin account handlers
  const handleCreateAccount = useCallback(
    async (
      input: CreateAccountInput
    ): Promise<
      { ok: true; account: UserAccount } | { ok: false; error: string }
    > => {
      try {
        const created = await dataStore.createAccount(input);
        await refreshAdminSnapshot();
        return { ok: true, account: created };
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Failed to create account.',
        };
      }
    },
    [refreshAdminSnapshot, verifyOrEvictOnAuthError]
  );

  const handleToggleAccountStatus = useCallback(
    async (
      accountId: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        const target = accounts.find((a) => a.id === accountId);
        const nextStatus =
          target?.status === 'active'
            ? ('inactive' as const)
            : ('active' as const);
        const updated = await dataStore.toggleAccountStatus(
          accountId,
          nextStatus
        );
        setAccounts((prev) =>
          prev.map((acc) => (acc.id === updated.id ? updated : acc))
        );
        return { ok: true };
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to update account status.',
        };
      }
    },
    [accounts, verifyOrEvictOnAuthError]
  );

  const handleResetPassword = useCallback(
    async (
      accountId: string,
      newPassword: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        await dataStore.resetPassword(accountId, newPassword);
        return { ok: true };
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        return {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Failed to reset password.',
        };
      }
    },
    [verifyOrEvictOnAuthError]
  );

  // Teacher-scoped student handlers
  const handleCreateStudent = useCallback(
    async (name: string): Promise<Student | null> => {
      if (!currentUser || !name.trim()) return null;
      try {
        const created = await dataStore.createStudent(currentUser.id, name);
        const nextStudents = await dataStore.listStudents(currentUser.id);
        setAllStudents(nextStudents);
        if (currentUser.role === 'admin') {
          void refreshAdminSnapshot().catch(() => undefined);
        }
        return created;
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        throw err;
      }
    },
    [currentUser, refreshAdminSnapshot, verifyOrEvictOnAuthError]
  );

  const handleRenameStudent = useCallback(
    async (studentId: string, newName: string) => {
      if (!currentUser) return;
      try {
        await dataStore.renameStudent(studentId, newName);
        const nextStudents = await dataStore.listStudents(currentUser.id);
        setAllStudents(nextStudents);
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        throw err;
      }
    },
    [currentUser, verifyOrEvictOnAuthError]
  );

  const handleDeleteStudent = useCallback(
    async (studentId: string) => {
      if (!currentUser) return;
      try {
        await dataStore.deleteStudent(studentId);
        const [nextStudents, nextSessions] = await Promise.all([
          dataStore.listStudents(currentUser.id),
          dataStore.listSessions(currentUser.id),
        ]);
        setAllStudents(nextStudents);
        setAllSessions(nextSessions);
        setAnalysisStudentId((prev) => (prev === studentId ? 'all' : prev));
        if (currentUser.role === 'admin') {
          void refreshAdminSnapshot().catch(() => undefined);
        }
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        throw err;
      }
    },
    [currentUser, refreshAdminSnapshot, verifyOrEvictOnAuthError]
  );

  // Start full-screen Dark Live Observe
  const handleStartSession = useCallback(
    (studentIds: string[], title: string) => {
      if (!currentUser || studentIds.length === 0) return;
      const ownedIds = studentIds.filter((id) =>
        teacherStudents.some((s) => s.id === id)
      );
      if (ownedIds.length === 0) return;

      const initialQuestions: Record<string, number> = {};
      const initialMaxQuestions: Record<string, number> = {};
      for (const id of ownedIds) {
        initialQuestions[id] = 1;
        initialMaxQuestions[id] = 1;
      }

      setActiveSession({
        id: crypto.randomUUID(),
        teacherId: currentUser.id,
        title: title.trim() || `Day ${teacherSessions.length + 1}`,
        studentIds: ownedIds,
        startedAt: new Date().toISOString(),
        attempts: [],
        activeStudentIndex: 0,
        currentQuestionByStudent: initialQuestions,
        maxQuestionByStudent: initialMaxQuestions,
      });
    },
    [currentUser, teacherSessions.length, teacherStudents]
  );

  const handleScoreLiveSingleStudent = useCallback(
    (studentId: string) => {
      const student = teacherStudents.find((s) => s.id === studentId);
      if (!student) return;
      handleStartSession(
        [student.id],
        `Day ${teacherSessions.length + 1} — ${student.name}`
      );
    },
    [handleStartSession, teacherSessions.length, teacherStudents]
  );

  const handleOpenStudentAnalysis = useCallback((studentId: string) => {
    setWorkspace('teacher');
    setTeacherView('analysis');
    setAnalysisStudentId(studentId);
    setAnalysisTimeScope('all');
    setAnalysisSessionId('');
  }, []);

  const handleUpdateActiveSession = useCallback(
    (updater: (prev: ActiveLiveSession) => ActiveLiveSession) => {
      setActiveSession((prev) => (prev ? updater(prev) : prev));
    },
    []
  );

  const handleFinishAndSave = useCallback(async () => {
    if (!activeSession || !currentUser) return;
    const finalizedAttempts = activeSession.attempts.filter(
      (a) => a.status === 'finalized'
    );
    if (finalizedAttempts.length === 0) return;

    const savedSession: ObserveSession = {
      id: activeSession.id,
      teacherId: activeSession.teacherId,
      title: activeSession.title,
      studentIds: activeSession.studentIds,
      startedAt: activeSession.startedAt,
      finishedAt: new Date().toISOString(),
      attempts: finalizedAttempts,
    };

    try {
      await dataStore.saveSession(savedSession);
      const nextSessions = await dataStore.listSessions(currentUser.id);
      setAllSessions(nextSessions);

      const targetStudentId =
        activeSession.studentIds.length === 1
          ? activeSession.studentIds[0]
          : activeSession.studentIds[activeSession.activeStudentIndex] ??
            activeSession.studentIds[0] ??
            'all';

      setWorkspace('teacher');
      setTeacherView('analysis');
      setAnalysisStudentId(targetStudentId);
      setAnalysisTimeScope('single');
      setAnalysisSessionId(savedSession.id);
      setActiveSession(null);
    } catch (err) {
      await verifyOrEvictOnAuthError(err);
      throw err;
    }
  }, [activeSession, currentUser, verifyOrEvictOnAuthError]);

  const handleDiscardSession = useCallback(() => {
    setActiveSession(null);
  }, []);

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (!currentUser) return;
      try {
        await dataStore.deleteSession(sessionId);
        const nextSessions = await dataStore.listSessions(currentUser.id);
        setAllSessions(nextSessions);
        setAnalysisSessionId((prev) => (prev === sessionId ? '' : prev));
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        throw err;
      }
    },
    [currentUser, verifyOrEvictOnAuthError]
  );

  const handleToggleAudioMuted = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      dataStore.setAudioMuted(next);
      return next;
    });
  }, []);

  // Session restoration guard (prevents login screen flash on reload)
  if (isInitializing) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen w-full bg-slate-50 flex flex-col items-center justify-center gap-3 px-4"
      >
        <div className="h-10 w-10 rounded-xl bg-red-700 font-display text-sm font-bold text-white flex items-center justify-center shadow-sm animate-pulse">
          C
        </div>
        <div className="text-xs font-medium text-slate-500">
          Restoring session...
        </div>
      </div>
    );
  }

  // Unauthenticated -> Login Screen
  if (!currentUser) {
    return <LoginScreen syncMode={dataStore.mode} onSignIn={handleSignIn} />;
  }

  // Active Live Observe -> Full-Screen DARK Focus Mode (hides Topbar & Sidebar completely)
  if (activeSession) {
    return (
      <LiveObserveBoard
        session={activeSession}
        students={teacherStudents}
        audioMuted={audioMuted}
        onToggleAudioMuted={handleToggleAudioMuted}
        onUpdateSession={handleUpdateActiveSession}
        onFinishAndSave={handleFinishAndSave}
        onDiscardSession={handleDiscardSession}
      />
    );
  }

  const effectiveWorkspace: WorkspaceRole =
    currentUser.role === 'admin' ? workspace : 'teacher';

  return (
    <div className="min-h-screen h-[100dvh] w-full bg-slate-50 text-slate-900 flex flex-col overflow-hidden">
      <Topbar
        currentUser={currentUser}
        workspace={effectiveWorkspace}
        onSelectWorkspace={handleSelectWorkspace}
        syncMode={dataStore.mode}
        onSignOut={() => void handleSignOut()}
      />

      <MobileSubNavBar
        workspace={effectiveWorkspace}
        adminView={adminView}
        teacherView={teacherView}
        onSelectAdminView={setAdminView}
        onSelectTeacherView={setTeacherView}
        accountCount={accounts.length}
        studentCount={teacherStudents.length}
        sessionCount={teacherSessions.length}
      />

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <Sidebar
          currentUser={currentUser}
          workspace={effectiveWorkspace}
          adminView={adminView}
          teacherView={teacherView}
          onSelectAdminView={setAdminView}
          onSelectTeacherView={setTeacherView}
          accountCount={accounts.length}
          studentCount={teacherStudents.length}
          sessionCount={teacherSessions.length}
        />

        {effectiveWorkspace === 'admin' ? (
          <AdminAccountsView
            currentUser={currentUser}
            accounts={accounts}
            accountStudentCounts={accountStudentCounts}
            onCreateAccount={handleCreateAccount}
            onToggleAccountStatus={handleToggleAccountStatus}
            onResetPassword={handleResetPassword}
          />
        ) : teacherView === 'students' ? (
          <MyStudentsView
            students={teacherStudents}
            sessions={teacherSessions}
            onCreateStudent={handleCreateStudent}
            onRenameStudent={handleRenameStudent}
            onDeleteStudent={handleDeleteStudent}
            onScoreLiveStudent={handleScoreLiveSingleStudent}
            onOpenStudentAnalysis={handleOpenStudentAnalysis}
          />
        ) : teacherView === 'live' ? (
          <SessionLauncher
            students={teacherStudents}
            sessions={teacherSessions}
            onAddStudent={handleCreateStudent}
            onStartSession={handleStartSession}
          />
        ) : (
          <AnalysisView
            students={teacherStudents}
            sessions={teacherSessions}
            selectedStudentId={analysisStudentId}
            onSelectStudentId={setAnalysisStudentId}
            timeScope={analysisTimeScope}
            onChangeTimeScope={setAnalysisTimeScope}
            selectedSessionId={analysisSessionId}
            onSelectSessionId={setAnalysisSessionId}
            onDeleteSession={handleDeleteSession}
            onNavigateToObserve={() => setTeacherView('live')}
          />
        )}
      </div>

      <MobileBottomWorkspaceBar
        currentUser={currentUser}
        workspace={effectiveWorkspace}
        onSelectWorkspace={handleSelectWorkspace}
      />
    </div>
  );
}
