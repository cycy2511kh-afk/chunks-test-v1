/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  AdminNavView,
  Attempt,
  LaunchTestSessionInput,
  ModulePermissions,
  ObserveSession,
  Student,
  TeacherNavView,
  TestModuleKey,
  TestSetId,
  TimeScope,
  UserAccount,
  WorkspaceRole,
} from './types/scoring';
import {
  CreateAccountInput,
  dataStore,
  isAuthInvalidError,
} from './lib/data-store';
import {
  isObserveAnalysisSession,
  isTestResultSession,
  partitionSessionsByScope,
} from './lib/session-scope';
import {
  clampAudioRate,
  hasAnyTestModuleAccess,
  hasModuleAccess,
} from './lib/test-catalog-preview';
import { generateRedShareToken } from './lib/red-sync';
import { LoginScreen } from './components/LoginScreen';
import { Topbar } from './components/Topbar';
import { Sidebar } from './components/Sidebar';
import {
  MobileBottomWorkspaceBar,
  MobileSubNavBar,
} from './components/MobileNavBars';
import { AdminAccountsView } from './components/AdminAccountsView';
import { AdminNarrationView } from './components/AdminNarrationView';
import { MyStudentsView } from './components/MyStudentsView';
import { SessionLauncher } from './components/SessionLauncher';
import {
  ActiveLiveSession,
  LiveObserveBoard,
} from './components/LiveObserveBoard';
import { AnalysisView } from './components/AnalysisView';
import { TestResultsView } from './components/TestResultsView';
import { RedSecondaryScreenView } from './components/RedSecondaryScreenView';

interface ParsedRoute {
  workspace: WorkspaceRole;
  adminView: AdminNavView;
  teacherView: TeacherNavView;
  studentId?: string;
  sessionId?: string;
  moduleFilter?: 'all' | TestModuleKey;
  setFilter?: 'all' | TestSetId;
}

interface SharedRedRoute {
  runId: string;
  shareToken: string;
}

const TEACHER_VIEW_TO_MODULE: Partial<Record<TeacherNavView, TestModuleKey>> = {
  test_green: 'green_test',
  test_red: 'red_test',
  test_blue: 'blue_test',
};

const MODULE_LABELS: Record<TestModuleKey, string> = {
  green_test: 'Green Test (Focus)',
  red_test: 'Red Test (Improv)',
  blue_test: 'Blue Test (Observe)',
};

function parseSharedRedRoute(
  pathname: string,
  search: string
): SharedRedRoute | null {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const match = cleanPath.match(/^\/shared\/red\/([^/]+)$/);
  if (!match) return null;
  let runId = match[1];
  try {
    runId = decodeURIComponent(runId);
  } catch {
    // Keep raw segment if malformed percent encoding
  }
  const params = new URLSearchParams(search);
  const shareToken = params.get('token') ?? '';
  return { runId, shareToken };
}

function parseTestModuleSegment(segment: string): TeacherNavView | null {
  switch (segment.toLowerCase()) {
    case 'green':
    case 'green_test':
      return 'test_green';
    case 'red':
    case 'red_test':
      return 'test_red';
    case 'blue':
    case 'blue_test':
      return 'test_blue';
    default:
      return null;
  }
}

function parseModuleParam(value: string | null): 'all' | TestModuleKey {
  if (value === 'green_test' || value === 'red_test' || value === 'blue_test') {
    return value;
  }
  return 'all';
}

function parseSetParam(value: string | null): 'all' | TestSetId {
  if (value === 'Set 1' || value === 'Set 2' || value === 'Set 3') {
    return value;
  }
  return 'all';
}

function parseAppRoute(
  pathname: string,
  search: string,
  isAdminUser: boolean
): ParsedRoute {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const studentParam = params.get('student') || undefined;
  const sessionParam = params.get('session') || undefined;

  if (cleanPath === '/admin/narration') {
    if (isAdminUser) {
      return { workspace: 'admin', adminView: 'narration', teacherView: 'students' };
    }
    return { workspace: 'teacher', adminView: 'accounts', teacherView: 'students' };
  }

  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    if (isAdminUser) {
      return { workspace: 'admin', adminView: 'accounts', teacherView: 'students' };
    }
    return { workspace: 'teacher', adminView: 'accounts', teacherView: 'students' };
  }

  const testMatch = cleanPath.match(/^\/teacher\/tests\/([^/]+)$/);
  if (testMatch) {
    const testView = parseTestModuleSegment(testMatch[1]);
    if (testView) {
      return { workspace: 'teacher', adminView: 'accounts', teacherView: testView };
    }
  }

  if (cleanPath === '/teacher/live' || cleanPath === '/teacher/observe' || cleanPath === '/live') {
    return { workspace: 'teacher', adminView: 'accounts', teacherView: 'live' };
  }

  if (cleanPath === '/teacher/results' || cleanPath === '/results') {
    return {
      workspace: 'teacher',
      adminView: 'accounts',
      teacherView: 'results',
      studentId: studentParam,
      sessionId: sessionParam,
      moduleFilter: parseModuleParam(params.get('module')),
      setFilter: parseSetParam(params.get('set')),
    };
  }

  if (cleanPath === '/teacher/analysis' || cleanPath === '/analysis') {
    return {
      workspace: 'teacher',
      adminView: 'accounts',
      teacherView: 'analysis',
      studentId: studentParam,
      sessionId: sessionParam,
    };
  }

  if (cleanPath === '/teacher' || cleanPath === '/teacher/students' || cleanPath === '/students') {
    return { workspace: 'teacher', adminView: 'accounts', teacherView: 'students' };
  }

  return {
    workspace: isAdminUser ? 'admin' : 'teacher',
    adminView: 'accounts',
    teacherView: 'students',
  };
}

function buildAppUrl(args: {
  signedIn: boolean;
  workspace: WorkspaceRole;
  adminView: AdminNavView;
  teacherView: TeacherNavView;
  isObserving: boolean;
  analysisStudentId: string | 'all';
  analysisTimeScope: TimeScope;
  analysisSessionId: string;
  resultsStudentId: string | 'all';
  resultsSessionId: string;
  resultsModuleFilter: 'all' | TestModuleKey;
  resultsSetFilter: 'all' | TestSetId;
}): string {
  if (!args.signedIn) return '/login';
  if (args.workspace === 'admin') {
    return args.adminView === 'narration'
      ? '/admin/narration'
      : '/admin/accounts';
  }
  if (args.isObserving) return '/teacher/observe';
  if (args.teacherView === 'live') return '/teacher/live';
  if (args.teacherView === 'test_green') return '/teacher/tests/green';
  if (args.teacherView === 'test_red') return '/teacher/tests/red';
  if (args.teacherView === 'test_blue') return '/teacher/tests/blue';
  if (args.teacherView === 'results') {
    const params = new URLSearchParams();
    if (args.resultsStudentId && args.resultsStudentId !== 'all') {
      params.set('student', args.resultsStudentId);
    }
    if (args.resultsSessionId) {
      params.set('session', args.resultsSessionId);
    }
    if (args.resultsModuleFilter && args.resultsModuleFilter !== 'all') {
      params.set('module', args.resultsModuleFilter);
    }
    if (args.resultsSetFilter && args.resultsSetFilter !== 'all') {
      params.set('set', args.resultsSetFilter);
    }
    const qs = params.toString();
    return qs ? `/teacher/results?${qs}` : '/teacher/results';
  }
  if (args.teacherView === 'analysis') {
    const params = new URLSearchParams();
    if (args.analysisStudentId && args.analysisStudentId !== 'all') {
      params.set('student', args.analysisStudentId);
    }
    if (args.analysisTimeScope === 'single' && args.analysisSessionId) {
      params.set('session', args.analysisSessionId);
    }
    const qs = params.toString();
    return qs ? `/teacher/analysis?${qs}` : '/teacher/analysis';
  }
  return '/teacher/students';
}

export default function App() {
  const [sharedRedRoute, setSharedRedRoute] = useState<SharedRedRoute | null>(
    () => parseSharedRedRoute(window.location.pathname, window.location.search)
  );
  const [isInitializing, setIsInitializing] = useState(() => !sharedRedRoute);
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
  const isPopStateRef = useRef(false);
  const hasSyncedInitialUrlRef = useRef(false);

  // Active full-screen Dark Live Observe session
  const [activeSession, setActiveSession] = useState<ActiveLiveSession | null>(
    null
  );
  const dirtyLiveSessionIdsRef = useRef<Set<string>>(new Set());

  // Analysis, Results & teacher filter state
  const [selectedTeacherId, setSelectedTeacherId] = useState<string | 'all'>(
    'all'
  );
  const [analysisStudentId, setAnalysisStudentId] = useState<string | 'all'>(
    'all'
  );
  const [analysisTimeScope, setAnalysisTimeScope] = useState<TimeScope>('all');
  const [analysisSessionId, setAnalysisSessionId] = useState<string>('');
  const [resultsStudentId, setResultsStudentId] = useState<string | 'all'>(
    'all'
  );
  const [resultsSessionId, setResultsSessionId] = useState<string>('');
  const [resultsModuleFilter, setResultsModuleFilter] = useState<
    'all' | TestModuleKey
  >('all');
  const [resultsSetFilter, setResultsSetFilter] = useState<'all' | TestSetId>(
    'all'
  );

  const resetSessionState = useCallback(() => {
    dirtyLiveSessionIdsRef.current.clear();
    setCurrentUser(null);
    setAccounts([]);
    setAccountStudentCounts({});
    setAllStudents([]);
    setAllSessions([]);
    setActiveSession(null);
    setWorkspace('teacher');
    setAdminView('accounts');
    setTeacherView('students');
    setSelectedTeacherId('all');
    setAnalysisStudentId('all');
    setAnalysisTimeScope('all');
    setAnalysisSessionId('');
    setResultsStudentId('all');
    setResultsSessionId('');
    setResultsModuleFilter('all');
    setResultsSetFilter('all');
  }, []);

  const hydrateUserWorkspace = useCallback(async (user: UserAccount) => {
    const isAdminUser = user.role === 'admin';
    const [students, sessions, adminData] = await Promise.all([
      isAdminUser
        ? dataStore.listStudents()
        : dataStore.listStudents(user.id),
      isAdminUser
        ? dataStore.listSessions()
        : dataStore.listSessions(user.id),
      isAdminUser
        ? Promise.all([
            dataStore.listAccounts(),
            dataStore.listAccountStudentCounts(),
          ])
        : Promise.resolve([[], {}] as [UserAccount[], Record<string, number>]),
    ]);

    const initialRoute = parseAppRoute(
      window.location.pathname,
      window.location.search,
      isAdminUser
    );
    const validStudentId =
      initialRoute.studentId &&
      students.some((s) => s.id === initialRoute.studentId)
        ? initialRoute.studentId
        : 'all';
    const testSessions = sessions.filter(isTestResultSession);
    const observeOnlySessions = sessions.filter(isObserveAnalysisSession);
    const validResultSessionId =
      initialRoute.teacherView === 'results' &&
      initialRoute.sessionId &&
      testSessions.some((s) => s.id === initialRoute.sessionId)
        ? initialRoute.sessionId
        : '';
    const validAnalysisSessionId =
      initialRoute.teacherView === 'analysis' &&
      initialRoute.sessionId &&
      observeOnlySessions.some((s) => s.id === initialRoute.sessionId)
        ? initialRoute.sessionId
        : '';

    setCurrentUser(user);
    setAllStudents(students);
    setAllSessions(sessions);
    setAccounts(adminData[0]);
    setAccountStudentCounts(adminData[1]);
    setWorkspace(initialRoute.workspace);
    setAdminView(initialRoute.adminView);
    setTeacherView(initialRoute.teacherView);
    setSelectedTeacherId('all');
    if (initialRoute.teacherView === 'results') {
      if (hasAnyTestModuleAccess(user)) {
        setResultsStudentId(validStudentId);
        setResultsSessionId(validResultSessionId);
        setResultsModuleFilter(initialRoute.moduleFilter ?? 'all');
        setResultsSetFilter(initialRoute.setFilter ?? 'all');
      } else {
        setResultsStudentId('all');
        setResultsSessionId('');
        setResultsModuleFilter('all');
        setResultsSetFilter('all');
      }
      setAnalysisStudentId('all');
      setAnalysisTimeScope('all');
      setAnalysisSessionId('');
    } else if (initialRoute.teacherView === 'analysis') {
      setAnalysisStudentId(validStudentId);
      setAnalysisTimeScope(validAnalysisSessionId ? 'single' : 'all');
      setAnalysisSessionId(validAnalysisSessionId);
      setResultsStudentId('all');
      setResultsSessionId('');
      setResultsModuleFilter('all');
      setResultsSetFilter('all');
    } else {
      setAnalysisStudentId('all');
      setAnalysisTimeScope('all');
      setAnalysisSessionId('');
      setResultsStudentId('all');
      setResultsSessionId('');
      setResultsModuleFilter('all');
      setResultsSetFilter('all');
    }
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
    if (sharedRedRoute) {
      setIsInitializing(false);
      return;
    }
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
  }, [hydrateUserWorkspace, resetSessionState, sharedRedRoute]);

  const isAdmin = currentUser?.role === 'admin';

  // Sync URL bar with navigation state (exempt /shared/red/:runId public companion link)
  useEffect(() => {
    if (isInitializing || sharedRedRoute) return;
    const targetUrl = buildAppUrl({
      signedIn: Boolean(currentUser),
      workspace,
      adminView,
      teacherView,
      isObserving: Boolean(activeSession),
      analysisStudentId,
      analysisTimeScope,
      analysisSessionId,
      resultsStudentId,
      resultsSessionId,
      resultsModuleFilter,
      resultsSetFilter,
    });
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== targetUrl) {
      if (isPopStateRef.current || !hasSyncedInitialUrlRef.current) {
        window.history.replaceState(null, '', targetUrl);
      } else {
        window.history.pushState(null, '', targetUrl);
      }
    }
    hasSyncedInitialUrlRef.current = true;
    isPopStateRef.current = false;
  }, [
    activeSession,
    adminView,
    analysisSessionId,
    analysisStudentId,
    analysisTimeScope,
    currentUser,
    isInitializing,
    resultsModuleFilter,
    resultsSessionId,
    resultsSetFilter,
    resultsStudentId,
    sharedRedRoute,
    teacherView,
    workspace,
  ]);

  // Support browser Back / Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const nextShared = parseSharedRedRoute(
        window.location.pathname,
        window.location.search
      );
      setSharedRedRoute(nextShared);
      if (nextShared) return;

      if (!currentUser) return;
      isPopStateRef.current = true;
      const parsed = parseAppRoute(
        window.location.pathname,
        window.location.search,
        currentUser.role === 'admin'
      );
      setWorkspace(parsed.workspace);
      setAdminView(parsed.adminView);
      setTeacherView(parsed.teacherView);
      if (
        parsed.teacherView !== 'live' &&
        !TEACHER_VIEW_TO_MODULE[parsed.teacherView] &&
        activeSession
      ) {
        setActiveSession(null);
      }
      if (parsed.teacherView === 'results') {
        if (hasAnyTestModuleAccess(currentUser)) {
          const validStudent =
            parsed.studentId && allStudents.some((s) => s.id === parsed.studentId)
              ? parsed.studentId
              : 'all';
          const validSession =
            parsed.sessionId &&
            allSessions
              .filter(isTestResultSession)
              .some((s) => s.id === parsed.sessionId)
              ? parsed.sessionId
              : '';
          setResultsStudentId(validStudent);
          setResultsSessionId(validSession);
          setResultsModuleFilter(parsed.moduleFilter ?? 'all');
          setResultsSetFilter(parsed.setFilter ?? 'all');
        } else {
          setResultsStudentId('all');
          setResultsSessionId('');
          setResultsModuleFilter('all');
          setResultsSetFilter('all');
        }
      } else if (parsed.teacherView === 'analysis') {
        const validStudent =
          parsed.studentId && allStudents.some((s) => s.id === parsed.studentId)
            ? parsed.studentId
            : 'all';
        const validSession =
          parsed.sessionId &&
          allSessions
            .filter(isObserveAnalysisSession)
            .some((s) => s.id === parsed.sessionId)
            ? parsed.sessionId
            : '';
        setAnalysisStudentId(validStudent);
        setAnalysisSessionId(validSession);
        setAnalysisTimeScope(validSession ? 'single' : 'all');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [activeSession, allSessions, allStudents, currentUser]);

  // Strictly current-user-owned data for Live Observe & SessionLauncher
  const ownStudents = useMemo(() => {
    if (!currentUser) return [];
    return allStudents.filter((s) => s.teacherId === currentUser.id);
  }, [allStudents, currentUser]);

  const ownSessions = useMemo(() => {
    if (!currentUser) return [];
    return allSessions.filter((s) => s.teacherId === currentUser.id);
  }, [allSessions, currentUser]);

  // Deterministic teacher filter options for Admin: every teacher account OR any account owning >= 1 student or session
  const filterableTeachers = useMemo(() => {
    if (!currentUser || currentUser.role !== 'admin') return [];
    const ownerIds = new Set<string>();
    for (const student of allStudents) ownerIds.add(student.teacherId);
    for (const session of allSessions) ownerIds.add(session.teacherId);
    return accounts.filter(
      (acc) => acc.role === 'teacher' || ownerIds.has(acc.id)
    );
  }, [accounts, allSessions, allStudents, currentUser]);

  const teacherStudentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const student of allStudents) {
      counts[student.teacherId] = (counts[student.teacherId] ?? 0) + 1;
    }
    return counts;
  }, [allStudents]);

  const effectiveSelectedTeacherId: string | 'all' = useMemo(() => {
    if (!isAdmin || selectedTeacherId === 'all') return 'all';
    return filterableTeachers.some((t) => t.id === selectedTeacherId)
      ? selectedTeacherId
      : 'all';
  }, [filterableTeachers, isAdmin, selectedTeacherId]);

  useEffect(() => {
    if (!isAdmin || selectedTeacherId === 'all') return;
    if (!filterableTeachers.some((t) => t.id === selectedTeacherId)) {
      setSelectedTeacherId('all');
      setAnalysisSessionId('');
      setResultsSessionId('');
      setAnalysisStudentId((prev) =>
        prev === 'all' || allStudents.some((s) => s.id === prev) ? prev : 'all'
      );
      setResultsStudentId((prev) =>
        prev === 'all' || allStudents.some((s) => s.id === prev) ? prev : 'all'
      );
    }
  }, [allStudents, filterableTeachers, isAdmin, selectedTeacherId]);

  const effectiveTeacherId = isAdmin ? effectiveSelectedTeacherId : currentUser?.id;

  // Role- & filter-scoped data for MyStudentsView, TestResultsView, AnalysisView, and navigation badges
  const visibleStudents = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return allStudents.filter((s) => s.teacherId === currentUser.id);
    }
    if (effectiveTeacherId === 'all') return allStudents;
    return allStudents.filter((s) => s.teacherId === effectiveTeacherId);
  }, [allStudents, currentUser, effectiveTeacherId]);

  const visibleSessions = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') {
      return allSessions.filter((s) => s.teacherId === currentUser.id);
    }
    if (effectiveTeacherId === 'all') return allSessions;
    return allSessions.filter((s) => s.teacherId === effectiveTeacherId);
  }, [allSessions, currentUser, effectiveTeacherId]);

  const { testResultSessions, observeSessions } = useMemo(
    () => partitionSessionsByScope(visibleSessions),
    [visibleSessions]
  );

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

  const handleUpdateModulePermissions = useCallback(
    async (
      accountId: string,
      permissions: Partial<ModulePermissions>
    ): Promise<
      { ok: true; account: UserAccount } | { ok: false; error: string }
    > => {
      try {
        const updated = await dataStore.updateModulePermissions(
          accountId,
          permissions
        );
        setAccounts((prev) =>
          prev.map((acc) => (acc.id === updated.id ? updated : acc))
        );
        return { ok: true, account: updated };
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to update module permissions.',
        };
      }
    },
    [verifyOrEvictOnAuthError]
  );

  // Student handlers (preserve Admin read-all scope on refresh)
  const handleCreateStudent = useCallback(
    async (name: string): Promise<Student | null> => {
      if (!currentUser || !name.trim()) return null;
      const listScopeId =
        currentUser.role === 'admin' ? undefined : currentUser.id;
      try {
        const created = await dataStore.createStudent(currentUser.id, name);
        const nextStudents = await dataStore.listStudents(listScopeId);
        setAllStudents(nextStudents);
        if (currentUser.role === 'admin') {
          setSelectedTeacherId((prev) =>
            prev !== 'all' && prev !== currentUser.id ? currentUser.id : prev
          );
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
      const listScopeId =
        currentUser.role === 'admin' ? undefined : currentUser.id;
      try {
        await dataStore.renameStudent(studentId, newName);
        const nextStudents = await dataStore.listStudents(listScopeId);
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
      const listScopeId =
        currentUser.role === 'admin' ? undefined : currentUser.id;
      try {
        await dataStore.deleteStudent(studentId);
        const [nextStudents, nextSessions] = await Promise.all([
          dataStore.listStudents(listScopeId),
          dataStore.listSessions(listScopeId),
        ]);
        setAllStudents(nextStudents);
        setAllSessions(nextSessions);
        setAnalysisStudentId((prev) => (prev === studentId ? 'all' : prev));
        setAnalysisSessionId((prev) =>
          prev && nextSessions.some((s) => s.id === prev) ? prev : ''
        );
        setResultsStudentId((prev) => (prev === studentId ? 'all' : prev));
        setResultsSessionId((prev) =>
          prev && nextSessions.some((s) => s.id === prev) ? prev : ''
        );
        if (currentUser.role === 'admin') {
          const ownerIdsAfterDelete = new Set<string>();
          for (const s of nextStudents) ownerIdsAfterDelete.add(s.teacherId);
          for (const sess of nextSessions) ownerIdsAfterDelete.add(sess.teacherId);
          setSelectedTeacherId((prev) => {
            if (prev === 'all') return prev;
            const stillFilterable = accounts.some(
              (acc) =>
                acc.id === prev &&
                (acc.role === 'teacher' || ownerIdsAfterDelete.has(acc.id))
            );
            return stillFilterable ? prev : 'all';
          });
          void refreshAdminSnapshot().catch(() => undefined);
        }
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        throw err;
      }
    },
    [accounts, currentUser, refreshAdminSnapshot, verifyOrEvictOnAuthError]
  );

  // Start full-screen Dark Live Observe (always restricted to current user's own students)
  const handleStartSession = useCallback(
    (studentIds: string[], title: string) => {
      if (!currentUser || studentIds.length === 0) return;
      const ownedIds = studentIds.filter((id) =>
        ownStudents.some((s) => s.id === id)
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
        title: title.trim() || `Day ${ownSessions.length + 1}`,
        studentIds: ownedIds,
        startedAt: new Date().toISOString(),
        attempts: [],
        activeStudentIndex: 0,
        currentQuestionByStudent: initialQuestions,
        maxQuestionByStudent: initialMaxQuestions,
      });
    },
    [currentUser, ownSessions.length, ownStudents]
  );

  const handleStartTestSession = useCallback(
    (input: LaunchTestSessionInput) => {
      if (!currentUser) return;
      if (!hasModuleAccess(currentUser, input.moduleKey)) return;
      const student = ownStudents.find((s) => s.id === input.studentId);
      if (!student) return;

      const speed = clampAudioRate(input.runnerOptions.playbackSpeed);
      setActiveSession({
        id: crypto.randomUUID(),
        teacherId: currentUser.id,
        title:
          input.title.trim() ||
          `${input.setId} · L${input.level} — ${student.name}`,
        studentIds: [student.id],
        startedAt: new Date().toISOString(),
        attempts: [],
        activeStudentIndex: 0,
        currentQuestionByStudent: { [student.id]: 1 },
        maxQuestionByStudent: {
          [student.id]: Math.max(1, input.items.length),
        },
        moduleKey: input.moduleKey,
        setId: input.setId,
        packageId: input.packageId,
        testLevel: input.level,
        playbackSpeed: speed,
        isPreviewFallback: input.isPreviewFallback,
        testItems: input.items,
        runnerOptions: {
          ...input.runnerOptions,
          playbackSpeed: speed,
        },
        shareToken:
          input.moduleKey === 'red_test' ? generateRedShareToken() : undefined,
      });
    },
    [currentUser, ownStudents]
  );

  const handleScoreLiveSingleStudent = useCallback(
    (studentId: string) => {
      const student = ownStudents.find((s) => s.id === studentId);
      if (!student) return;
      handleStartSession(
        [student.id],
        `Day ${ownSessions.length + 1} — ${student.name}`
      );
    },
    [handleStartSession, ownSessions.length, ownStudents]
  );

  const handleSelectTeacherId = useCallback(
    (nextTeacherId: string | 'all') => {
      setSelectedTeacherId(nextTeacherId);
      setAnalysisSessionId('');
      setResultsSessionId('');
      setAnalysisStudentId((prev) => {
        if (prev === 'all' || nextTeacherId === 'all') return prev;
        const student = allStudents.find((s) => s.id === prev);
        return student && student.teacherId === nextTeacherId ? prev : 'all';
      });
      setResultsStudentId((prev) => {
        if (prev === 'all' || nextTeacherId === 'all') return prev;
        const student = allStudents.find((s) => s.id === prev);
        return student && student.teacherId === nextTeacherId ? prev : 'all';
      });
    },
    [allStudents]
  );

  const handleOpenStudentAnalysis = useCallback(
    (studentId: string) => {
      const student = allStudents.find((s) => s.id === studentId);
      if (currentUser?.role === 'admin' && student) {
        setSelectedTeacherId((prev) =>
          prev !== 'all' && prev !== student.teacherId ? student.teacherId : prev
        );
      }
      setWorkspace('teacher');
      setTeacherView('analysis');
      setAnalysisStudentId(studentId);
      setAnalysisTimeScope('all');
      setAnalysisSessionId('');
    },
    [allStudents, currentUser?.role]
  );

  const handleOpenStudentResults = useCallback(
    (studentId: string) => {
      if (!hasAnyTestModuleAccess(currentUser)) return;
      const student = allStudents.find((s) => s.id === studentId);
      if (currentUser?.role === 'admin' && student) {
        setSelectedTeacherId((prev) =>
          prev !== 'all' && prev !== student.teacherId ? student.teacherId : prev
        );
      }
      setWorkspace('teacher');
      setTeacherView('results');
      setResultsStudentId(studentId);
      setResultsModuleFilter('all');
      setResultsSetFilter('all');
      setResultsSessionId('');
    },
    [allStudents, currentUser]
  );

  const handleUpdateActiveSession = useCallback(
    (updater: (prev: ActiveLiveSession) => ActiveLiveSession) => {
      setActiveSession((prev) => (prev ? updater(prev) : prev));
    },
    []
  );

  const handleLiveAttemptSave = useCallback(
    async (sessionMeta: Omit<ObserveSession, 'attempts'>, attempt: Attempt) => {
      dirtyLiveSessionIdsRef.current.add(sessionMeta.id);
      await dataStore.saveLiveAttempt(sessionMeta, attempt);
    },
    []
  );

  const handleLiveAttemptDelete = useCallback(
    async (sessionId: string, studentId: string, questionNumber: number) => {
      await dataStore.deleteLiveAttempt(sessionId, studentId, questionNumber);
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
      ...(activeSession.moduleKey ? { moduleKey: activeSession.moduleKey } : {}),
      ...(activeSession.setId ? { setId: activeSession.setId } : {}),
      ...(activeSession.packageId ? { packageId: activeSession.packageId } : {}),
      ...(typeof activeSession.testLevel === 'number'
        ? { testLevel: activeSession.testLevel }
        : {}),
      ...(typeof activeSession.playbackSpeed === 'number'
        ? { playbackSpeed: activeSession.playbackSpeed }
        : {}),
      ...(activeSession.isPreviewFallback !== undefined
        ? { isPreviewFallback: activeSession.isPreviewFallback }
        : {}),
    };

    const listScopeId =
      currentUser.role === 'admin' ? undefined : currentUser.id;
    try {
      await dataStore.saveSession(savedSession);
      dirtyLiveSessionIdsRef.current.delete(savedSession.id);
      const nextSessions = await dataStore.listSessions(listScopeId);
      setAllSessions(nextSessions);

      if (currentUser.role === 'admin') {
        setSelectedTeacherId((prev) =>
          prev !== 'all' && prev !== currentUser.id ? currentUser.id : prev
        );
      }

      const targetStudentId =
        activeSession.studentIds.length === 1
          ? activeSession.studentIds[0]
          : activeSession.studentIds[activeSession.activeStudentIndex] ??
            activeSession.studentIds[0] ??
            'all';

      setWorkspace('teacher');
      if (activeSession.moduleKey) {
        setTeacherView('results');
        setResultsStudentId(targetStudentId);
        setResultsModuleFilter('all');
        setResultsSetFilter('all');
        setResultsSessionId(savedSession.id);
      } else {
        setTeacherView('analysis');
        setAnalysisStudentId(targetStudentId);
        setAnalysisTimeScope('single');
        setAnalysisSessionId(savedSession.id);
      }
      setActiveSession(null);
    } catch (err) {
      await verifyOrEvictOnAuthError(err);
      throw err;
    }
  }, [activeSession, currentUser, verifyOrEvictOnAuthError]);

  const handleDiscardSession = useCallback(async () => {
    if (!activeSession) return;
    const sessionId = activeSession.id;
    if (
      dirtyLiveSessionIdsRef.current.has(sessionId) ||
      activeSession.attempts.length > 0
    ) {
      await dataStore.deleteSession(sessionId).catch(() => undefined);
    }
    dirtyLiveSessionIdsRef.current.delete(sessionId);
    setActiveSession(null);
  }, [activeSession]);

  const handleDeleteSession = useCallback(
    async (sessionId: string) => {
      if (!currentUser) return;
      const listScopeId =
        currentUser.role === 'admin' ? undefined : currentUser.id;
      try {
        await dataStore.deleteSession(sessionId);
        const nextSessions = await dataStore.listSessions(listScopeId);
        setAllSessions(nextSessions);
        setAnalysisSessionId((prev) => (prev === sessionId ? '' : prev));
        setResultsSessionId((prev) => (prev === sessionId ? '' : prev));
        if (currentUser.role === 'admin') {
          const ownerIdsAfterDelete = new Set<string>();
          for (const s of allStudents) ownerIdsAfterDelete.add(s.teacherId);
          for (const sess of nextSessions) ownerIdsAfterDelete.add(sess.teacherId);
          setSelectedTeacherId((prev) => {
            if (prev === 'all') return prev;
            const stillFilterable = accounts.some(
              (acc) =>
                acc.id === prev &&
                (acc.role === 'teacher' || ownerIdsAfterDelete.has(acc.id))
            );
            return stillFilterable ? prev : 'all';
          });
        }
      } catch (err) {
        await verifyOrEvictOnAuthError(err);
        throw err;
      }
    },
    [accounts, allStudents, currentUser, verifyOrEvictOnAuthError]
  );

  const handleToggleAudioMuted = useCallback(() => {
    setAudioMuted((prev) => {
      const next = !prev;
      dataStore.setAudioMuted(next);
      return next;
    });
  }, []);

  // Public read-only Red Secondary Screen route (exempt from auth gate & URL redirect)
  if (sharedRedRoute) {
    return (
      <RedSecondaryScreenView
        runId={sharedRedRoute.runId}
        shareToken={sharedRedRoute.shareToken}
      />
    );
  }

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
        students={ownStudents}
        audioMuted={audioMuted}
        onToggleAudioMuted={handleToggleAudioMuted}
        onUpdateSession={handleUpdateActiveSession}
        onSaveLiveAttempt={handleLiveAttemptSave}
        onDeleteLiveAttempt={handleLiveAttemptDelete}
        onFinishAndSave={handleFinishAndSave}
        onDiscardSession={handleDiscardSession}
      />
    );
  }

  const effectiveWorkspace: WorkspaceRole =
    currentUser.role === 'admin' ? workspace : 'teacher';
  const lockedModuleKey = TEACHER_VIEW_TO_MODULE[teacherView] ?? null;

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
        currentUser={currentUser}
        workspace={effectiveWorkspace}
        adminView={adminView}
        teacherView={teacherView}
        onSelectAdminView={setAdminView}
        onSelectTeacherView={setTeacherView}
        accountCount={accounts.length}
        studentCount={visibleStudents.length}
        sessionCount={observeSessions.length}
        resultSessionCount={testResultSessions.length}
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
          studentCount={visibleStudents.length}
          sessionCount={observeSessions.length}
          resultSessionCount={testResultSessions.length}
        />

        {effectiveWorkspace === 'admin' ? (
          adminView === 'narration' ? (
            <AdminNarrationView sessions={allSessions} />
          ) : (
            <AdminAccountsView
              currentUser={currentUser}
              accounts={accounts}
              accountStudentCounts={accountStudentCounts}
              onCreateAccount={handleCreateAccount}
              onToggleAccountStatus={handleToggleAccountStatus}
              onUpdateModulePermissions={handleUpdateModulePermissions}
              onResetPassword={handleResetPassword}
            />
          )
        ) : teacherView === 'students' ? (
          <MyStudentsView
            currentUserId={currentUser.id}
            isAdmin={isAdmin}
            teachers={filterableTeachers}
            totalStudentCount={allStudents.length}
            teacherStudentCounts={teacherStudentCounts}
            selectedTeacherId={effectiveSelectedTeacherId}
            onSelectTeacherId={handleSelectTeacherId}
            students={visibleStudents}
            sessions={visibleSessions}
            onCreateStudent={handleCreateStudent}
            onRenameStudent={handleRenameStudent}
            onDeleteStudent={handleDeleteStudent}
            onScoreLiveStudent={handleScoreLiveSingleStudent}
            onOpenStudentAnalysis={handleOpenStudentAnalysis}
            onOpenStudentResults={
              hasAnyTestModuleAccess(currentUser)
                ? handleOpenStudentResults
                : undefined
            }
          />
        ) : lockedModuleKey ? (
          hasModuleAccess(currentUser, lockedModuleKey) ? (
            <SessionLauncher
              currentUser={currentUser}
              lockedModuleKey={lockedModuleKey}
              students={ownStudents}
              sessions={ownSessions}
              onAddStudent={handleCreateStudent}
              onStartSession={handleStartSession}
              onStartTestSession={handleStartTestSession}
            />
          ) : (
            <div className="flex-1 overflow-y-auto bg-slate-50 p-6 flex items-center justify-center">
              <div
                role="alert"
                data-testid="module-access-denied"
                className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm text-center space-y-3"
              >
                <div className="h-11 w-11 rounded-2xl bg-red-50 border border-red-100 text-red-700 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <h1 className="font-display text-base font-bold text-slate-900">
                  Access Denied · {MODULE_LABELS[lockedModuleKey]}
                </h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  You do not currently have permission to launch{' '}
                  <strong>{MODULE_LABELS[lockedModuleKey]}</strong>. Ask an
                  administrator to enable this module on your account.
                </p>
                <button
                  type="button"
                  onClick={() => setTeacherView('students')}
                  className="inline-flex items-center justify-center rounded-xl bg-red-700 hover:bg-red-800 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Back to My Students
                </button>
              </div>
            </div>
          )
        ) : teacherView === 'live' ? (
          <SessionLauncher
            currentUser={currentUser}
            lockedModuleKey={null}
            students={ownStudents}
            sessions={ownSessions}
            onAddStudent={handleCreateStudent}
            onStartSession={handleStartSession}
            onStartTestSession={handleStartTestSession}
          />
        ) : teacherView === 'results' ? (
          hasAnyTestModuleAccess(currentUser) ? (
            <TestResultsView
              currentUserId={currentUser.id}
              isAdmin={isAdmin}
              teachers={filterableTeachers}
              teacherStudentCounts={teacherStudentCounts}
              selectedTeacherId={effectiveSelectedTeacherId}
              onSelectTeacherId={handleSelectTeacherId}
              students={visibleStudents}
              sessions={testResultSessions}
              selectedStudentId={resultsStudentId}
              onSelectStudentId={setResultsStudentId}
              selectedModuleFilter={resultsModuleFilter}
              onChangeModuleFilter={setResultsModuleFilter}
              selectedSetFilter={resultsSetFilter}
              onChangeSetFilter={setResultsSetFilter}
              selectedSessionId={resultsSessionId}
              onSelectSessionId={setResultsSessionId}
              onDeleteSession={handleDeleteSession}
              onNavigateToTest={(moduleKey) =>
                setTeacherView(
                  moduleKey === 'green_test'
                    ? 'test_green'
                    : moduleKey === 'red_test'
                      ? 'test_red'
                      : 'test_blue'
                )
              }
              onNavigateToLive={() => setTeacherView('live')}
              canAccessModule={(moduleKey) =>
                hasModuleAccess(currentUser, moduleKey)
              }
            />
          ) : (
            <div className="flex-1 overflow-y-auto bg-slate-50 p-6 flex items-center justify-center">
              <div
                role="alert"
                data-testid="results-access-denied"
                className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 shadow-sm text-center space-y-3"
              >
                <div className="h-11 w-11 rounded-2xl bg-red-50 border border-red-100 text-red-700 flex items-center justify-center mx-auto">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <h1 className="font-display text-base font-bold text-slate-900">
                  Access Denied · Test Results
                </h1>
                <p className="text-xs text-slate-600 leading-relaxed">
                  You do not currently have any diagnostic test modules assigned
                  to your account. Ask an administrator to enable at least one
                  test module to view Test Results.
                </p>
                <button
                  type="button"
                  onClick={() => setTeacherView('students')}
                  className="inline-flex items-center justify-center rounded-xl bg-red-700 hover:bg-red-800 px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  Back to My Students
                </button>
              </div>
            </div>
          )
        ) : (
          <AnalysisView
            currentUserId={currentUser.id}
            isAdmin={isAdmin}
            teachers={filterableTeachers}
            teacherStudentCounts={teacherStudentCounts}
            selectedTeacherId={effectiveSelectedTeacherId}
            onSelectTeacherId={handleSelectTeacherId}
            students={visibleStudents}
            sessions={observeSessions}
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
