import { expect, test } from '@playwright/test';
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  assertHiddenMetricsAbsent,
  assertLiveBoardFitsViewport,
  assertNoHorizontalOverflow,
  assertStudentMutationGuarded,
  attemptLoginExpectError,
  backToOverview,
  createStudent,
  createTeacherAccount,
  deactivateAccountsAsAdmin,
  deleteSessionInAnalysis,
  deleteStudent,
  getAccountRow,
  getAttemptHistorySection,
  getBySessionSummaryRow,
  getKpiCard,
  getStudentCard,
  gotoLogin,
  launchLiveSession,
  loginAs,
  openAttemptHistory,
  renameStudent,
  resetAccountPassword,
  saveSessionViaSummary,
  scorePrimary,
  scoreProbe,
  signOutMobile,
  switchMobileSection,
  switchMobileWorkspace,
  toggleAccountStatus,
  uniqueId,
  uniqueLabel,
} from './helpers';

test.describe('Tier 1 — Core Feature Happy Paths (390x844 Mobile)', () => {
  const createdAccounts: string[] = [];

  test.afterEach(async ({ page }) => {
    if (createdAccounts.length > 0) {
      await deactivateAccountsAsAdmin(page, createdAccounts.splice(0));
    }
  });

  // =========================================================================
  // F-A: Short-Username Auth & Session Lifecycle (5)
  // =========================================================================
  test.describe('F-A: Short-Username Auth & Session Lifecycle', () => {
    test('admin signs in with short username and password without email input', async ({ page }) => {
      await gotoLogin(page);

      await expect(page.locator('input[type="email"]')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /admin demo|teacher demo/i })).toHaveCount(0);
      await expect(page.getByText('Supabase', { exact: true })).toBeVisible();

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toBeVisible();
      await expect(page.getByRole('banner').getByText('Supabase')).toBeVisible();
    });

    test('mobile account menu opens and signs out cleanly', async ({ page }) => {
      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);

      const menuBtn = page.getByRole('banner').locator('button[aria-haspopup="menu"]');
      await expect(menuBtn).toBeVisible();
      await menuBtn.click();

      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      await expect(menu).toContainText(ADMIN_USERNAME);
      await expect(menu).not.toContainText('@');

      await menu.getByRole('menuitem', { name: 'Sign Out' }).click();
      await expect(page.getByLabel(/username/i)).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toBeHidden();
    });

    test('authenticated session persists across page.reload', async ({ page }) => {
      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await switchMobileWorkspace(page, 'Teacher');
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();

      await page.reload();
      await expect(
        page.getByRole('heading', { name: /staff accounts|my students/i }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('button', { name: /^sign in$/i })).toHaveCount(0);
      await expect(page.locator('#login-username')).toHaveCount(0);
    });

    test('teacher login lands directly in My Students without Admin workspace tab', async ({ page }) => {
      const username = uniqueId('fa_teach');
      const password = 'TeachPass123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, {
        name: 'Teacher FA',
        username,
        password,
        role: 'teacher',
      });
      await signOutMobile(page);

      await loginAs(page, username, password);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toHaveCount(0);

      const workspaceNav = page.getByRole('navigation', { name: 'Mobile workspace switcher' });
      await expect(workspaceNav.getByRole('button', { name: 'Teacher', exact: true })).toBeVisible();
      await expect(workspaceNav.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);
    });

    test('password visibility toggle switches between masked and visible text', async ({ page }) => {
      await gotoLogin(page);
      const pwdInput = page.getByLabel(/^password$/i);
      await pwdInput.fill('SecretMask99!');
      await expect(pwdInput).toHaveAttribute('type', 'password');

      await page.getByRole('button', { name: 'Show password' }).click();
      await expect(pwdInput).toHaveAttribute('type', 'text');

      await page.getByRole('button', { name: 'Hide password' }).click();
      await expect(pwdInput).toHaveAttribute('type', 'password');
    });
  });

  // =========================================================================
  // F-B: Admin Account Management (5)
  // =========================================================================
  test.describe('F-B: Admin Account Management', () => {
    test('create new teacher account with short username and immediately log in', async ({ page }) => {
      const username = uniqueId('fb_teach');
      const password = 'FreshTeach123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, {
        name: 'Marcus Lin',
        username,
        password,
        role: 'teacher',
      });

      const row = getAccountRow(page, username);
      await expect(row).toContainText('Marcus Lin');
      await expect(row).toContainText('teacher');
      await expect(row).toContainText('Active');

      await signOutMobile(page);
      await loginAs(page, username, password);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    });

    test('create second admin account and verify Admin workspace access', async ({ page }) => {
      const admin2 = uniqueId('fb_adm2');
      const password = 'SecondAdmin123!';
      createdAccounts.push(admin2);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, {
        name: 'Second Admin',
        username: admin2,
        password,
        role: 'admin',
      });

      const row = getAccountRow(page, admin2);
      await expect(row).toContainText('admin');
      await signOutMobile(page);

      await loginAs(page, admin2, password);
      await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toBeVisible();
      const workspaceNav = page.getByRole('navigation', { name: 'Mobile workspace switcher' });
      await expect(workspaceNav.getByRole('button', { name: 'Admin', exact: true })).toBeVisible();
      await expect(workspaceNav.getByRole('button', { name: 'Teacher', exact: true })).toBeVisible();
    });

    test('toggle teacher account inactive and back to active', async ({ page }) => {
      const username = uniqueId('fb_tog');
      const password = 'TogglePass123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, {
        name: 'Toggle Teacher',
        username,
        password,
        role: 'teacher',
      });

      const statusAfterOff = await toggleAccountStatus(page, username);
      expect(statusAfterOff).toBe('inactive');
      await expect(getAccountRow(page, username)).toContainText('Inactive');

      await signOutMobile(page);
      await attemptLoginExpectError(page, username, password);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      const statusAfterOn = await toggleAccountStatus(page, username);
      expect(statusAfterOn).toBe('active');
      await expect(getAccountRow(page, username)).toContainText('Active');

      await signOutMobile(page);
      await loginAs(page, username, password);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    });

    test('reset teacher password directly from Admin and log in with new password', async ({ page }) => {
      const username = uniqueId('fb_rst');
      const oldPassword = 'OldPassword123!';
      const newPassword = 'NewPassword456!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, {
        name: 'Reset Teacher',
        username,
        password: oldPassword,
        role: 'teacher',
      });

      await resetAccountPassword(page, username, newPassword);
      await signOutMobile(page);

      await loginAs(page, username, newPassword);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    });

    test('staff account table metrics and student count update accurately', async ({ page }) => {
      const username = uniqueId('fb_cnt');
      const password = 'CountPass123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, {
        name: 'Count Teacher',
        username,
        password,
        role: 'teacher',
      });
      await signOutMobile(page);

      const stu1 = uniqueLabel('CountStuA');
      const stu2 = uniqueLabel('CountStuB');
      await loginAs(page, username, password);
      await createStudent(page, stu1);
      await createStudent(page, stu2);
      await signOutMobile(page);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      const row = getAccountRow(page, username);
      await expect(row).toBeVisible();
      await expect(row.getByRole('cell').nth(4)).toHaveText('2');
      await expect(page.getByText(/\d+\s+total\s*·\s*\d+\s+active\s*·\s*\d+\s+teachers/i)).toBeVisible();

      // Cleanup teacher students
      await signOutMobile(page);
      await loginAs(page, username, password);
      await deleteStudent(page, stu1);
      await deleteStudent(page, stu2);
    });
  });

  // =========================================================================
  // F-C: Teacher Isolation (RLS), Workspace Guard & Reload Persistence (5)
  // =========================================================================
  test.describe('F-C: Teacher Isolation (RLS), Workspace Guard & Reload Persistence', () => {
    test('Teacher A students are hidden from Teacher B', async ({ page }) => {
      const teacherA = uniqueId('fc_ta');
      const teacherB = uniqueId('fc_tb');
      const pass = 'IsoPass123!';
      const stuA = uniqueLabel('PrivateStuA');
      createdAccounts.push(teacherA, teacherB);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Teacher A', username: teacherA, password: pass });
      await createTeacherAccount(page, { name: 'Teacher B', username: teacherB, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await createStudent(page, stuA);
      await signOutMobile(page);

      await loginAs(page, teacherB, pass);
      await expect(page.locator('#students-teacher-select')).toHaveCount(0);
      await expect(page.getByText('0 students')).toBeVisible();
      await expect(page.getByText('No students in your roster yet')).toBeVisible();
      await expect(page.getByText(stuA)).toHaveCount(0);

      await switchMobileSection(page, 'Live Session');
      await expect(page.getByText(stuA)).toHaveCount(0);

      await switchMobileSection(page, 'Analysis');
      await expect(page.locator('#analysis-teacher-select')).toHaveCount(0);
      await expect(page.getByText(stuA)).toHaveCount(0);

      await signOutMobile(page);
      await loginAs(page, teacherA, pass);
      await deleteStudent(page, stuA);
    });

    test('Teacher A sessions and analysis telemetry are hidden from Teacher B', async ({ page }) => {
      const teacherA = uniqueId('fc_sa');
      const teacherB = uniqueId('fc_sb');
      const pass = 'IsoPass123!';
      const stuA = uniqueLabel('IsoStuA');
      const sessTitle = uniqueLabel('IsoSession');
      createdAccounts.push(teacherA, teacherB);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Sess Teacher A', username: teacherA, password: pass });
      await createTeacherAccount(page, { name: 'Sess Teacher B', username: teacherB, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await createStudent(page, stuA);
      await launchLiveSession(page, [stuA], sessTitle);
      await scorePrimary(page, stuA, 'Purple');
      await saveSessionViaSummary(page);
      await expect(getBySessionSummaryRow(page, sessTitle)).toBeVisible();
      await signOutMobile(page);

      await loginAs(page, teacherB, pass);
      await switchMobileSection(page, 'Analysis');
      await expect(page.getByRole('heading', { name: 'No finalized attempts in this view' })).toBeVisible();
      await expect(page.getByText(sessTitle)).toHaveCount(0);

      await signOutMobile(page);
      await loginAs(page, teacherA, pass);
      await switchMobileSection(page, 'Analysis');
      await deleteSessionInAnalysis(page, sessTitle);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stuA);
    });

    test('teacher cannot switch to or view Admin workspace', async ({ page }) => {
      const teacher = uniqueId('fc_grd');
      const pass = 'GuardPass123!';
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Guard Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      const workspaceNav = page.getByRole('navigation', { name: 'Mobile workspace switcher' });
      await expect(workspaceNav.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0);
      await expect(workspaceNav.getByRole('button', { name: 'Teacher', exact: true })).toBeVisible();

      const sectionNav = page.getByRole('navigation', { name: 'Mobile section navigation' });
      await expect(sectionNav.getByRole('button', { name: /Accounts/i })).toHaveCount(0);
      await expect(sectionNav.getByRole('button', { name: /My Students/i })).toBeVisible();
      await expect(sectionNav.getByRole('button', { name: /Live Session/i })).toBeVisible();
      await expect(sectionNav.getByRole('button', { name: /Analysis/i })).toBeVisible();
    });

    test('students and sessions persist in Supabase across page.reload and fresh browser context', async ({
      page,
      browser,
      baseURL,
    }) => {
      const teacher = uniqueId('fc_per');
      const pass = 'Persist123!';
      const stu = uniqueLabel('PersistStu');
      const sessTitle = uniqueLabel('PersistSess');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Persist Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], sessTitle);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      await page.reload();
      await expect(page.getByRole('heading', { name: /my students|analysis/i })).toBeVisible({
        timeout: 20_000,
      });

      const freshContext = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const freshPage = await freshContext.newPage();
      try {
        await loginAs(freshPage, teacher, pass);
        await expect(getStudentCard(freshPage, stu)).toBeVisible();
        await switchMobileSection(freshPage, 'Analysis');
        await expect(getBySessionSummaryRow(freshPage, sessTitle)).toBeVisible();
        await deleteSessionInAnalysis(freshPage, sessTitle);
        await switchMobileSection(freshPage, 'My Students');
        await deleteStudent(freshPage, stu);
      } finally {
        await freshContext.close();
      }
    });

    test('Admin sees and filters Teacher A students in My Students & Analysis without mutating or leaking into Live Session', async ({
      page,
    }) => {
      const teacherA = uniqueId('fc_adm');
      const teacherEmpty = uniqueId('fc_emp');
      const pass = 'AdminIso123!';
      const stuA = uniqueLabel('TeacherOnlyStu');
      const sessA = uniqueLabel('TeacherOnlySess');
      createdAccounts.push(teacherA, teacherEmpty);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Isolated Teacher', username: teacherA, password: pass });
      await createTeacherAccount(page, { name: 'Empty Teacher', username: teacherEmpty, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await createStudent(page, stuA);
      await launchLiveSession(page, [stuA], sessA);
      await scorePrimary(page, stuA, 'Purple');
      await saveSessionViaSummary(page);
      await signOutMobile(page);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await switchMobileWorkspace(page, 'Teacher');
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();

      const stuTeacherFilter = page.locator('#students-teacher-select');
      await expect(stuTeacherFilter).toBeVisible();
      const card = getStudentCard(page, stuA);
      await expect(card).toBeVisible();
      await expect(card).toContainText('Isolated Teacher');
      await assertStudentMutationGuarded(card, stuA);

      // Filter by Teacher A vs Empty Teacher vs All Teachers
      const teacherAOptVal = await stuTeacherFilter.locator('option', { hasText: teacherA }).getAttribute('value');
      await stuTeacherFilter.selectOption(teacherAOptVal!);
      await expect(getStudentCard(page, stuA)).toBeVisible();

      const emptyOptVal = await stuTeacherFilter.locator('option', { hasText: teacherEmpty }).getAttribute('value');
      await stuTeacherFilter.selectOption(emptyOptVal!);
      await expect(page.getByText(stuA)).toHaveCount(0);

      await stuTeacherFilter.selectOption('all');
      await expect(getStudentCard(page, stuA)).toBeVisible();

      // Admin's Live Session launcher remains scoped strictly to Admin's own students
      await switchMobileSection(page, 'Live Session');
      await expect(page.getByText(stuA)).toHaveCount(0);

      // Admin Analysis view shows Teacher filter and Teacher A's session (read-only, no Delete)
      await switchMobileSection(page, 'Analysis');
      const anaTeacherFilter = page.locator('#analysis-teacher-select');
      await expect(anaTeacherFilter).toBeVisible();
      const anaTeacherOpt = await anaTeacherFilter.locator('option', { hasText: teacherA }).getAttribute('value');
      await anaTeacherFilter.selectOption(anaTeacherOpt!);
      const sessRow = getBySessionSummaryRow(page, sessA);
      await expect(sessRow).toBeVisible();
      await expect(sessRow.getByRole('button', { name: `Delete ${sessA}`, exact: true })).toHaveCount(0);

      await signOutMobile(page);
      await loginAs(page, teacherA, pass);
      await switchMobileSection(page, 'Analysis');
      await deleteSessionInAnalysis(page, sessA);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stuA);
    });
  });

  // =========================================================================
  // F-D: My Students CRUD (5)
  // =========================================================================
  test.describe('F-D: My Students CRUD', () => {
    test('add student and verify roster card and count increment', async ({ page }) => {
      const teacher = uniqueId('fd_add');
      const pass = 'StudPass123!';
      const stuName = uniqueLabel('Alice Chen');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Student Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await expect(page.getByText('0 students')).toBeVisible();
      await createStudent(page, stuName);

      await expect(page.getByText('1 student')).toBeVisible();
      const card = getStudentCard(page, stuName);
      await expect(card).toContainText('0 sessions · 0 finalized');
      await expect(card).toContainText('RFC —');
      await expect(card).toContainText('%c —');

      await deleteStudent(page, stuName);
    });

    test('rename student via inline edit and persist across reload', async ({ page }) => {
      const teacher = uniqueId('fd_ren');
      const pass = 'StudPass123!';
      const oldName = uniqueLabel('BeforeRename');
      const newName = uniqueLabel('AfterRename');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Rename Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, oldName);
      await renameStudent(page, oldName, newName);

      await expect(getStudentCard(page, oldName)).toHaveCount(0);
      await expect(getStudentCard(page, newName)).toBeVisible();

      await page.reload();
      await expect(getStudentCard(page, newName)).toBeVisible({ timeout: 20_000 });
      await expect(getStudentCard(page, oldName)).toHaveCount(0);

      await deleteStudent(page, newName);
    });

    test('delete student via two-step Confirm Delete', async ({ page }) => {
      const teacher = uniqueId('fd_del');
      const pass = 'StudPass123!';
      const stuName = uniqueLabel('DeleteMe');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Delete Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stuName);
      await expect(page.getByText('1 student')).toBeVisible();

      await page.getByRole('button', { name: `Delete ${stuName}`, exact: true }).click();
      await expect(page.getByRole('button', { name: 'Confirm Delete', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Confirm Delete', exact: true }).click();

      await expect(page.getByText('0 students')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText('No students in your roster yet')).toBeVisible();
    });

    test('launch Score Live directly from student card', async ({ page }) => {
      const teacher = uniqueId('fd_live');
      const pass = 'StudPass123!';
      const stuName = uniqueLabel('CardLive');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Card Live Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stuName);
      await getStudentCard(page, stuName).getByRole('button', { name: 'Score Live' }).click();

      await expect(page.locator('.observe-root')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('heading', { name: stuName })).toBeVisible();
      await expect(page.getByLabel(`${stuName} primary scoring dock`)).toBeVisible();

      await page.getByRole('button', { name: 'Exit live session' }).click();
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
      await deleteStudent(page, stuName);
    });

    test('open Analysis directly from student card with student filter selected', async ({ page }) => {
      const teacher = uniqueId('fd_ana');
      const pass = 'StudPass123!';
      const stuTarget = uniqueLabel('CardTarget');
      const stuOther = uniqueLabel('CardOther');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Card Analysis Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stuTarget);
      await createStudent(page, stuOther);
      await getStudentCard(page, stuTarget).getByRole('button', { name: 'Analysis' }).click();

      await expect(page.getByRole('heading', { name: `Analysis · ${stuTarget}` })).toBeVisible();
      const select = page.getByLabel('Select Student');
      await expect(select.locator('option:checked')).toHaveText(stuTarget);

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stuTarget);
      await deleteStudent(page, stuOther);
    });
  });

  // =========================================================================
  // F-E: Live Session Launcher, Scoring & Green Probe Flow at 390x844 (5)
  // =========================================================================
  test.describe('F-E: Live Session Launcher, Scoring & Green Probe Flow (390x844)', () => {
    test('single-student launch and primary scoring Red, Orange, Purple', async ({ page }) => {
      const teacher = uniqueId('fe_pri');
      const pass = 'LivePass123!';
      const stu = uniqueLabel('SinglePrimary');
      const title = uniqueLabel('PrimarySession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Live Primary Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);

      await expect(page.getByRole('button', { name: /^Q1\/1$/ })).toBeVisible();
      await scorePrimary(page, stu, 'Red');
      await expect(page.getByRole('button', { name: /^Q2\/2$/ })).toBeVisible();
      await scorePrimary(page, stu, 'Orange');
      await expect(page.getByRole('button', { name: /^Q3\/3$/ })).toBeVisible();
      await scorePrimary(page, stu, 'Purple');
      await expect(page.getByRole('button', { name: /^Q4\/4$/ })).toBeVisible();

      await page.getByRole('button', { name: /^Map(\s*H)?$/i }).click();
      const mapDialog = page.getByRole('dialog');
      await expect(mapDialog.getByRole('heading', { name: 'Question Map' })).toBeVisible();
      await expect(mapDialog).toContainText('3/4 done');
      await mapDialog.getByRole('button', { name: 'Close modal' }).click();

      await saveSessionViaSummary(page);
      await expect(page.getByText(/3 finalized\s*·\s*N_total = 3/i)).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('66.7%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('39.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('—');
      await assertHiddenMetricsAbsent(page);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Green probe flow increments CHUNKS NUMBER with Blue and finalizes with Indigo and Yellow', async ({
      page,
    }) => {
      const teacher = uniqueId('fe_prb');
      const pass = 'LivePass123!';
      const stu = uniqueLabel('ProbeStu');
      const title = uniqueLabel('ProbeSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Probe Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);

      // Q1: Green -> Blue -> Indigo (depth n = 3)
      await scorePrimary(page, stu, 'Green');
      const probeDock = page.getByLabel(`${stu} probe scoring dock`);
      await expect(probeDock).toBeVisible();
      await expect(page.getByText('CHUNKS NUMBER')).toBeVisible();
      await expect(probeDock.locator('..')).toContainText('1');

      await scoreProbe(page, stu, 'Blue');
      await expect(probeDock).toBeVisible();
      await expect(probeDock.locator('..')).toContainText('2');
      await expect(page.getByRole('button', { name: /^Q1\/1$/ })).toBeVisible();

      await scoreProbe(page, stu, 'Indigo');
      await expect(page.getByLabel(`${stu} primary scoring dock`)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Q2\/2$/ })).toBeVisible();

      // Q2: Green -> Yellow (depth n = 1)
      await scorePrimary(page, stu, 'Green');
      await scoreProbe(page, stu, 'Yellow');
      await expect(page.getByRole('button', { name: /^Q3\/3$/ })).toBeVisible();

      await saveSessionViaSummary(page);
      await expect(getKpiCard(page, 'Chunks Count (n_count)')).toContainText('2');
      await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('3');
      await expect(getKpiCard(page, '%R1')).toContainText('100.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('66.7%');
      await expect(getKpiCard(page, 'n mean')).toContainText('2.00');
      // Overview is active by default — Attempt History is not in DOM until opened
      await expect(getAttemptHistorySection(page)).toHaveCount(0);

      const historySection = await openAttemptHistory(page);
      await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Indigo/)).toBeVisible();
      await expect(historySection.getByText(/Green\s*→\s*Yellow/)).toBeVisible();
      await backToOverview(page);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('two-student split-screen launch fits 100dvh at 390x844 with independent scoring docks', async ({
      page,
    }) => {
      const teacher = uniqueId('fe_spl');
      const pass = 'LivePass123!';
      const stu1 = uniqueLabel('SplitAlpha');
      const stu2 = uniqueLabel('SplitBeta');
      const title = uniqueLabel('SplitSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Split Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu1);
      await createStudent(page, stu2);
      await launchLiveSession(page, [stu1, stu2], title);

      await assertLiveBoardFitsViewport(page);

      const dock1 = page.getByLabel(`${stu1} primary scoring dock`);
      const dock2 = page.getByLabel(`${stu2} primary scoring dock`);
      await expect(dock1).toBeVisible();
      await expect(dock2).toBeVisible();

      await scorePrimary(page, stu1, 'Purple');
      await scorePrimary(page, stu2, 'Green');
      await scoreProbe(page, stu2, 'Blue');
      await scoreProbe(page, stu2, 'Indigo');

      await assertLiveBoardFitsViewport(page);
      await saveSessionViaSummary(page);

      const row = getBySessionSummaryRow(page, title);
      await expect(row).toContainText(stu1);
      await expect(row).toContainText(stu2);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu1);
      await deleteStudent(page, stu2);
    });

    test('Question Map, Mobile Learner Map drawer, and Heatmap jump and re-score', async ({ page }) => {
      const teacher = uniqueId('fe_nav');
      const pass = 'LivePass123!';
      const stu = uniqueLabel('JumpStu');
      const title = uniqueLabel('JumpSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Jump Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);

      await scorePrimary(page, stu, 'Red');
      await scorePrimary(page, stu, 'Purple');

      // Mobile Learner Map drawer toggle
      await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
      await expect(page.getByText('Learner Map')).toBeVisible();
      await page.getByRole('button', { name: 'Close learner rail' }).click();

      // Question Map jump to Q1 & re-score
      await page.getByRole('button', { name: /^Q3\/3$/ }).click();
      const mapDialog = page.getByRole('dialog');
      await expect(mapDialog.getByRole('heading', { name: 'Question Map' })).toBeVisible();
      await mapDialog.getByRole('button', { name: /^Q1\b/ }).click();
      await expect(page.getByRole('button', { name: /^Q1\/3$/ })).toBeVisible();
      await scorePrimary(page, stu, 'Purple');

      // Heatmap jump to Q2 & re-score
      await page.getByRole('button', { name: `Open ${stu} heatmap` }).click();
      const heatmapDialog = page.getByRole('dialog');
      await expect(heatmapDialog.getByRole('heading', { name: `${stu} — Observe Heatmap` })).toBeVisible();
      await heatmapDialog.getByRole('button', { name: /^Q2\b/ }).click();
      await expect(page.getByRole('button', { name: /^Q2\/3$/ })).toBeVisible();
      await scorePrimary(page, stu, 'Orange');

      await saveSessionViaSummary(page);
      await expect(page.getByText(/2 finalized\s*·\s*N_total = 2/i)).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('50.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('58.5%');
      await expect(getKpiCard(page, '%R1')).toContainText('50.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('—');
      await assertHiddenMetricsAbsent(page);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Finish & Save via Session Summary modal redirects to Analysis single-session view', async ({
      page,
    }) => {
      const teacher = uniqueId('fe_sum');
      const pass = 'LivePass123!';
      const stu = uniqueLabel('SummaryStu');
      const title = 'Guided Day 7';
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Summary Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);

      await scorePrimary(page, stu, 'Purple');
      await scorePrimary(page, stu, 'Red');

      await page.getByRole('button', { name: 'Finish & Save' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading', { name: 'Session Summary' })).toBeVisible();
      await expect(dialog).toContainText(`${title} · ${stu}`);
      await expect(dialog).toContainText('0.50 · 50.0%');

      await dialog.getByRole('button', { name: 'Finish & Save' }).click();
      await expect(page.getByRole('heading', { name: /^Analysis\s*·/i })).toBeVisible({ timeout: 25_000 });
      const sessionSelect = page.getByLabel('Select session');
      await expect(sessionSelect).toBeVisible();
      await expect(sessionSelect.locator('option:checked')).toContainText(title);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });
  });

  // =========================================================================
  // F-F: Analysis KPIs, Charts, Overview/History Split & Session Delete (5)
  // =========================================================================
  test.describe('F-F: Analysis KPIs, Charts, Overview/History Split & Session Delete', () => {
    test('all 8 kept KPI cards render with RFC as %, Overview Metrics toggle (8/8), and 6 unwanted metrics hidden', async ({ page }) => {
      const teacher = uniqueId('ff_kpi');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('KpiStu');
      const title = uniqueLabel('KpiSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'KPI Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);

      // Q1 Red (0), Q2 Green->Blue->Indigo (50,67,84; n=3), Q3 Purple (100)
      await scorePrimary(page, stu, 'Red');
      await scorePrimary(page, stu, 'Green');
      await scoreProbe(page, stu, 'Blue');
      await scoreProbe(page, stu, 'Indigo');
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      await expect(page.getByText(/3 finalized\s*·\s*N_total = 5/i)).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('20.0%');
      await expect(getKpiCard(page, 'RFC')).not.toContainText('0.200');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('60.2%');
      await expect(getKpiCard(page, 'Chunks Count (n_count)')).toContainText('1');
      await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('3');
      await expect(getKpiCard(page, 'Avg Chunks (n_depth_avg)')).toContainText('3.00');
      await expect(getKpiCard(page, '%R1')).toContainText('66.7%');
      await expect(getKpiCard(page, '%R2')).toContainText('100.0%');
      await expect(getKpiCard(page, 'n mean')).toContainText('1.50');
      await expect(getBySessionSummaryRow(page, title)).toContainText('20.0%');

      // Overview Metrics visibility picker (8/8) & toggling %R1, %R2, n mean
      await expect(page.getByRole('button', { name: /Overview Metrics/i })).toContainText('(8/8)');
      await page.getByRole('button', { name: 'Show / Hide metrics', exact: true }).click();
      const pickerGroup = page.getByRole('group', { name: 'Toggle overview metrics visibility' });
      await expect(pickerGroup.getByRole('button', { name: '%R1', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(pickerGroup.getByRole('button', { name: '%R2', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(pickerGroup.getByRole('button', { name: 'n mean', exact: true })).toHaveAttribute('aria-pressed', 'true');

      await pickerGroup.getByRole('button', { name: '%R1', exact: true }).click();
      await pickerGroup.getByRole('button', { name: '%R2', exact: true }).click();
      await pickerGroup.getByRole('button', { name: 'n mean', exact: true }).click();
      await expect(page.getByRole('button', { name: /Overview Metrics/i })).toContainText('(5/8)');
      await expect(getKpiCard(page, '%R1')).toHaveCount(0);
      await expect(getKpiCard(page, '%R2')).toHaveCount(0);
      await expect(getKpiCard(page, 'n mean')).toHaveCount(0);

      await page.getByRole('button', { name: 'Show all', exact: true }).click();
      await expect(page.getByRole('button', { name: /Overview Metrics/i })).toContainText('(8/8)');
      await expect(getKpiCard(page, '%R1')).toContainText('66.7%');
      await expect(getKpiCard(page, '%R2')).toContainText('100.0%');
      await expect(getKpiCard(page, 'n mean')).toContainText('1.50');
      await page.getByRole('button', { name: 'Hide controls', exact: true }).click();

      await assertHiddenMetricsAbsent(page);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('student filter switches between All My Students and specific student', async ({ page }) => {
      const teacher = uniqueId('ff_stu');
      const pass = 'AnaPass123!';
      const stuA = uniqueLabel('FilterAlpha');
      const stuB = uniqueLabel('FilterBeta');
      const title = uniqueLabel('FilterSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Filter Stu Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stuA);
      await createStudent(page, stuB);
      await launchLiveSession(page, [stuA, stuB], title);

      await scorePrimary(page, stuA, 'Purple');
      await scorePrimary(page, stuB, 'Red');
      await saveSessionViaSummary(page);

      const stuSelect = page.getByLabel('Select Student');
      await stuSelect.selectOption({ label: stuA });
      await expect(page.getByRole('heading', { name: `Analysis · ${stuA}` })).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('100.0%');
      await expect(getKpiCard(page, '%R1')).toContainText('100.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('—');

      await stuSelect.selectOption({ label: stuB });
      await expect(page.getByRole('heading', { name: `Analysis · ${stuB}` })).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('100.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('0.0%');
      await expect(getKpiCard(page, '%R1')).toContainText('0.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('—');

      await stuSelect.selectOption('all');
      await expect(page.getByRole('heading', { name: 'Analysis · All My Students' })).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('50.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('50.0%');
      await expect(getKpiCard(page, '%R1')).toContainText('50.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('—');

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stuA);
      await deleteStudent(page, stuB);
    });

    test('time scope filter switches between All Sessions, Single Session, and Date Range', async ({
      page,
    }) => {
      const teacher = uniqueId('ff_tms');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('ScopeStu');
      const s1 = uniqueLabel('ScopeOne');
      const s2 = uniqueLabel('ScopeTwo');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Scope Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);

      await launchLiveSession(page, [stu], s1);
      await scorePrimary(page, stu, 'Red');
      await saveSessionViaSummary(page);

      await launchLiveSession(page, [stu], s2);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      const scopeGroup = page.getByRole('group', { name: 'Time scope filter' });
      await scopeGroup.getByRole('button', { name: 'All Sessions' }).click();
      await expect(getKpiCard(page, 'RFC')).toContainText('50.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('50.0%');

      await scopeGroup.getByRole('button', { name: 'Single Session' }).click();
      const sessionSelect = page.getByLabel('Select session');
      const optS1 = await sessionSelect.locator('option', { hasText: s1 }).getAttribute('value');
      await sessionSelect.selectOption(optS1!);
      await expect(getKpiCard(page, 'RFC')).toContainText('100.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('0.0%');

      await scopeGroup.getByRole('button', { name: 'Date Range' }).click();
      await expect(page.getByLabel('Start date')).toBeVisible();
      await expect(page.getByLabel('End date')).toBeVisible();
      await expect(getKpiCard(page, 'RFC')).toContainText('50.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('50.0%');

      await scopeGroup.getByRole('button', { name: 'All Sessions' }).click();
      await deleteSessionInAnalysis(page, s1);
      await deleteSessionInAnalysis(page, s2);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('restored Chunks-LMS charts + Probe Outcome Distribution render with interactive controls and zero mobile overflow', async ({
      page,
    }) => {
      const teacher = uniqueId('ff_cht');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('ChartStu');
      const title = uniqueLabel('ChartSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Charts Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);

      await scorePrimary(page, stu, 'Purple');
      await scorePrimary(page, stu, 'Green');
      await scoreProbe(page, stu, 'Blue');
      await scoreProbe(page, stu, 'Indigo');
      await scorePrimary(page, stu, 'Green');
      await scoreProbe(page, stu, 'Yellow');
      await saveSessionViaSummary(page);

      await expect(page.getByRole('heading', { name: '7-Color Spectrum Distribution' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Spectrum Donut' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Probe Outcome Distribution (Indigo vs Yellow)' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Question Record Tube Chart' })).toBeVisible();
      await expect(page.getByRole('heading', { name: '7-Color Record Mix by Session' })).toBeVisible();
      await expect(page.getByRole('heading', { name: '%c by Session' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Result Color Distribution' })).toBeVisible();

      // Switch %c by Session view modes (Bar -> Line -> List -> Bar)
      await page.getByRole('button', { name: 'Line chart', exact: true }).click();
      await page.getByRole('button', { name: 'List view', exact: true }).click();
      await expect(page.getByRole('table').filter({ hasText: '%c' }).first()).toBeVisible();
      await page.getByRole('button', { name: 'Bar chart', exact: true }).click();

      await assertNoHorizontalOverflow(page);
      await assertHiddenMetricsAbsent(page);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Overview hides Attempt History until requested, supports History filters, Back to Overview, Open & 2-step delete', async ({
      page,
    }) => {
      const teacher = uniqueId('ff_del');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('HistStu');
      const sessKeep = uniqueLabel('SessKeep');
      const sessDrop = uniqueLabel('SessDrop');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'History Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);

      await launchLiveSession(page, [stu], sessKeep);
      await scorePrimary(page, stu, 'Red');
      await saveSessionViaSummary(page);

      await launchLiveSession(page, [stu], sessDrop);
      await scorePrimary(page, stu, 'Green');
      await scoreProbe(page, stu, 'Blue');
      await scoreProbe(page, stu, 'Indigo');
      await saveSessionViaSummary(page);

      await page.getByRole('group', { name: 'Time scope filter' }).getByRole('button', { name: 'All Sessions' }).click();
      // Overview active by default — Attempt History NOT mounted
      await expect(getAttemptHistorySection(page)).toHaveCount(0);

      // Reveal Attempt History on demand & test filter pills
      const historySection = await openAttemptHistory(page);
      await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Indigo/)).toBeVisible();
      await expect(historySection.getByText('n=3')).toBeVisible();

      await historySection.getByRole('button', { name: /^Probed Only/i }).click();
      await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Indigo/)).toBeVisible();
      await historySection.getByRole('button', { name: /^Warm/i }).click();
      await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Indigo/)).toHaveCount(0);
      await historySection.getByRole('button', { name: /^All/i }).click();

      // Return to Overview -> Attempt History unmounts again
      await backToOverview(page);

      const dropRow = getBySessionSummaryRow(page, sessDrop);
      await dropRow.getByRole('button', { name: 'Open' }).click();
      await expect(page.getByLabel('Select session').locator('option:checked')).toContainText(sessDrop);

      await page.getByRole('group', { name: 'Time scope filter' }).getByRole('button', { name: 'All Sessions' }).click();
      await deleteSessionInAnalysis(page, sessDrop);
      await expect(getBySessionSummaryRow(page, sessKeep)).toBeVisible();

      await deleteSessionInAnalysis(page, sessKeep);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });
  });
});
