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
  getAttemptHistorySection,
  getBySessionSummaryRow,
  getKpiCard,
  getStudentCard,
  gotoLogin,
  launchLiveSession,
  loginAs,
  openAttemptHistory,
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

test.describe('Tier 4 — Real-World Classroom Scenarios (390x844 Mobile)', () => {
  const createdAccounts: string[] = [];

  test.afterEach(async ({ page }) => {
    if (createdAccounts.length > 0) {
      await deactivateAccountsAsAdmin(page, createdAccounts.splice(0));
    }
  });

  test('Scenario 1: Full New Teacher Onboarding & Single-Student Guided Fluency Class', async ({
    page,
  }) => {
    const teacher = uniqueId('s1_teach');
    const pass = 'Onboard123!';
    const student = uniqueLabel('Sophia Patel');
    const title = 'Day 1 — Guided Fluency';
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, {
      name: 'Ms. Elena Vance',
      username: teacher,
      password: pass,
    });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await assertNoHorizontalOverflow(page);
    await createStudent(page, student);
    await launchLiveSession(page, [student], title);
    await assertLiveBoardFitsViewport(page);

    // 5-question guided fluency session
    await scorePrimary(page, student, 'Red'); // Q1
    await scorePrimary(page, student, 'Orange'); // Q2
    await scorePrimary(page, student, 'Green'); // Q3
    await scoreProbe(page, student, 'Blue');
    await scoreProbe(page, student, 'Indigo');
    await scorePrimary(page, student, 'Purple'); // Q4
    await scorePrimary(page, student, 'Green'); // Q5
    await scoreProbe(page, student, 'Yellow');

    await saveSessionViaSummary(page);
    await assertNoHorizontalOverflow(page);

    await expect(page.getByText(/5 finalized\s*·\s*N_total = 8/i)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('37.5%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('50.3%');
    await expect(getKpiCard(page, 'Chunks Count (n_count)')).toContainText('2');
    await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('3');
    await expect(getKpiCard(page, 'Avg Chunks (n_depth_avg)')).toContainText('2.00');
    await expect(getKpiCard(page, '%R1')).toContainText('60.0%');
    await expect(getKpiCard(page, '%R2')).toContainText('66.7%');
    await expect(getKpiCard(page, 'n mean')).toContainText('1.33');
    await expect(page.getByRole('heading', { name: 'Probe Outcome Distribution (Indigo vs Yellow)' })).toBeVisible();
    await assertHiddenMetricsAbsent(page);
    await expect(getAttemptHistorySection(page)).toHaveCount(0);

    const historySection = await openAttemptHistory(page);
    await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Indigo/)).toBeVisible();
    await expect(historySection.getByText(/Green\s*→\s*Yellow/)).toBeVisible();
    await backToOverview(page);

    await page.reload();
    await expect(
      page.getByRole('heading', { name: /my students|analysis/i }),
    ).toBeVisible({ timeout: 20_000 });

    await switchMobileSection(page, 'Analysis');
    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, student);
  });

  test('Scenario 2: Split-Screen Dual-Student Classroom Observation with Probes, Drawer Jump & Heatmap Re-score', async ({
    page,
  }) => {
    const teacher = uniqueId('s2_split');
    const pass = 'SplitClass123!';
    const s1 = uniqueLabel('Liam Ross');
    const s2 = uniqueLabel('Maya Lin');
    const title = 'Day 2 — Split Pair';
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'Split Observer', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, s1);
    await createStudent(page, s2);
    await launchLiveSession(page, [s1, s2], title);
    await assertLiveBoardFitsViewport(page);

    // Student 1: Red -> Purple
    await scorePrimary(page, s1, 'Red');
    await scorePrimary(page, s1, 'Purple');

    // Student 2: Green -> Blue -> Blue -> Indigo
    await scorePrimary(page, s2, 'Green');
    await scoreProbe(page, s2, 'Blue');
    await scoreProbe(page, s2, 'Blue');
    await scoreProbe(page, s2, 'Indigo');

    // Open Mobile Learner Map drawer and jump Student 1 back to Q1
    await page.getByRole('button', { name: 'Toggle learner map drawer' }).click();
    await expect(page.getByText('Learner Map')).toBeVisible();
    await page.getByRole('button', { name: 'Close learner rail' }).click();

    // Open Student 1 Heatmap and re-score Q1 from Red to Purple
    await page.getByRole('button', { name: `Open ${s1} heatmap` }).click();
    const heatmap = page.getByRole('dialog');
    await expect(heatmap.getByRole('heading', { name: `${s1} — Observe Heatmap` })).toBeVisible();
    await heatmap.getByRole('button', { name: /^Q1\b/ }).click();
    await scorePrimary(page, s1, 'Purple');

    await saveSessionViaSummary(page);
    await page.getByLabel('Select Student').selectOption('all');
    await expect(page.getByText(/3 finalized\s*·\s*N_total = 6/i)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('78.0%');
    await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('4');
    await expect(getKpiCard(page, '%R2')).toContainText('100.0%');
    await expect(page.getByRole('heading', { name: 'Question Record Tube Chart' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Probe Outcome Distribution (Indigo vs Yellow)' })).toBeVisible();
    await assertHiddenMetricsAbsent(page);
    await assertNoHorizontalOverflow(page);

    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, s1);
    await deleteStudent(page, s2);
  });

  test('Scenario 3: Multi-Session Longitudinal Student Tracking, Restored Chunks-LMS Charts & Overview/History Split', async ({
    page,
  }) => {
    const teacher = uniqueId('s3_long');
    const pass = 'LongTrack123!';
    const student = uniqueLabel('Noah Kim');
    const sess1 = uniqueLabel('Day 1 Baseline');
    const sess2 = uniqueLabel('Day 2 Progress');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'Longitudinal Teacher', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, student);

    // Session 1: Red + Orange
    await launchLiveSession(page, [student], sess1);
    await scorePrimary(page, student, 'Red');
    await scorePrimary(page, student, 'Orange');
    await saveSessionViaSummary(page);

    // Session 2: Green -> Blue -> Indigo + Purple
    await launchLiveSession(page, [student], sess2);
    await scorePrimary(page, student, 'Green');
    await scoreProbe(page, student, 'Blue');
    await scoreProbe(page, student, 'Indigo');
    await scorePrimary(page, student, 'Purple');
    await saveSessionViaSummary(page);

    const scopeGroup = page.getByRole('group', { name: 'Time scope filter' });
    await scopeGroup.getByRole('button', { name: 'All Sessions' }).click();

    await expect(page.getByRole('heading', { name: 'Question Record Tube Chart' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '7-Color Record Mix by Session' })).toBeVisible();
    await expect(page.getByRole('heading', { name: '%c by Session' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Result Color Distribution' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Probe Outcome Distribution (Indigo vs Yellow)' })).toBeVisible();
    await expect(getBySessionSummaryRow(page, sess1)).toContainText('100.0%');
    await expect(getBySessionSummaryRow(page, sess2)).toContainText('0.0%');
    await assertHiddenMetricsAbsent(page);
    await assertNoHorizontalOverflow(page);

    // Interactive %c by Session grouping & view mode controls
    await page.locator('#charts-group-mode').selectOption('session');
    await page.getByRole('button', { name: 'Line chart', exact: true }).click();
    await page.getByRole('button', { name: 'List view', exact: true }).click();
    await expect(page.getByRole('table').filter({ hasText: '%c' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Bar chart', exact: true }).click();

    // Overview vs Attempt History on-demand split
    await expect(getAttemptHistorySection(page)).toHaveCount(0);
    const historySection = await openAttemptHistory(page);
    await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Indigo/)).toBeVisible();
    await backToOverview(page);

    // Single session vs Date Range
    await scopeGroup.getByRole('button', { name: 'Single Session' }).click();
    const sessionSelect = page.getByLabel('Select session');
    const opt1 = await sessionSelect.locator('option', { hasText: sess1 }).getAttribute('value');
    await sessionSelect.selectOption(opt1!);
    await expect(getKpiCard(page, 'RFC')).toContainText('100.0%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('8.5%');
    await expect(getKpiCard(page, '%R2')).toContainText('—');

    await scopeGroup.getByRole('button', { name: 'Date Range' }).click();
    await expect(page.getByText(/4 finalized\s*·\s*N_total = 6/i)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('33.3%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('53.0%');
    await expect(getKpiCard(page, '%R2')).toContainText('100.0%');

    await scopeGroup.getByRole('button', { name: 'All Sessions' }).click();
    await deleteSessionInAnalysis(page, sess1);
    await expect(getBySessionSummaryRow(page, sess2)).toBeVisible();

    await deleteSessionInAnalysis(page, sess2);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, student);
  });

  test('Scenario 4: Multi-Teacher School Isolation & Concurrent Cross-Browser Verification', async ({
    page,
    browser,
  }) => {
    const teacherA = uniqueId('s4_ta');
    const teacherB = uniqueId('s4_tb');
    const pass = 'SchoolIso123!';
    const stuA = uniqueLabel('AlphaSchoolStu');
    const stuB = uniqueLabel('BetaSchoolStu');
    const sessA = uniqueLabel('AlphaSchoolSess');
    const sessB = uniqueLabel('BetaSchoolSess');
    createdAccounts.push(teacherA, teacherB);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'School Teacher A', username: teacherA, password: pass });
    await createTeacherAccount(page, { name: 'School Teacher B', username: teacherB, password: pass });
    await signOutMobile(page);

    const ctxA = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const ctxB = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });

    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginAs(pageA, teacherA, pass);
      await loginAs(pageB, teacherB, pass);

      await createStudent(pageA, stuA);
      await createStudent(pageB, stuB);

      await expect(pageA.getByText(stuB)).toHaveCount(0);
      await expect(pageB.getByText(stuA)).toHaveCount(0);

      await launchLiveSession(pageA, [stuA], sessA);
      await scorePrimary(pageA, stuA, 'Purple');
      await saveSessionViaSummary(pageA);

      await launchLiveSession(pageB, [stuB], sessB);
      await scorePrimary(pageB, stuB, 'Red');
      await saveSessionViaSummary(pageB);

      await pageA.reload();
      await pageB.reload();

      await switchMobileSection(pageA, 'Analysis');
      await expect(getBySessionSummaryRow(pageA, sessA)).toBeVisible();
      await expect(pageA.getByText(sessB)).toHaveCount(0);

      await switchMobileSection(pageB, 'Analysis');
      await expect(getBySessionSummaryRow(pageB, sessB)).toBeVisible();
      await expect(pageB.getByText(sessA)).toHaveCount(0);

      await deleteSessionInAnalysis(pageA, sessA);
      await switchMobileSection(pageA, 'My Students');
      await deleteStudent(pageA, stuA);

      await deleteSessionInAnalysis(pageB, sessB);
      await switchMobileSection(pageB, 'My Students');
      await deleteStudent(pageB, stuB);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('Scenario 5: Staff Offboarding, Credential Rotation & Reactivation Workflow', async ({
    page,
  }) => {
    const teacher = uniqueId('s5_off');
    const passOld = 'StaffInitial123!';
    const passNew = 'StaffRotated456!';
    const stu = uniqueLabel('OffboardStu');
    const sess = uniqueLabel('OffboardSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'Offboard Staff', username: teacher, password: passOld });
    await signOutMobile(page);

    await loginAs(page, teacher, passOld);
    await createStudent(page, stu);
    await launchLiveSession(page, [stu], sess);
    await scorePrimary(page, stu, 'Purple');
    await saveSessionViaSummary(page);
    await signOutMobile(page);

    // Admin offboards teacher
    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    const offStatus = await toggleAccountStatus(page, teacher);
    expect(offStatus).toBe('inactive');
    await signOutMobile(page);

    await attemptLoginExpectError(page, teacher, passOld);

    // Admin rotates password + reactivates
    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await resetAccountPassword(page, teacher, passNew);
    const onStatus = await toggleAccountStatus(page, teacher);
    expect(onStatus).toBe('active');
    await signOutMobile(page);

    await attemptLoginExpectError(page, teacher, passOld);
    await loginAs(page, teacher, passNew);
    await expect(getStudentCard(page, stu)).toBeVisible();
    await switchMobileSection(page, 'Analysis');
    await expect(getBySessionSummaryRow(page, sess)).toBeVisible();

    await deleteSessionInAnalysis(page, sess);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu);
  });

  test('Scenario 6: Mobile 390x844 Zero-Overlap Layout & Full Navigation Walkthrough', async ({
    page,
  }) => {
    const stu = uniqueLabel('WalkStu');
    const sess = uniqueLabel('WalkSess');

    // 1. LoginScreen
    await gotoLogin(page);
    await assertNoHorizontalOverflow(page);

    // 2. Admin Accounts
    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 3. Teacher Workspace -> My Students
    await switchMobileWorkspace(page, 'Teacher');
    await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await createStudent(page, stu);
    await assertNoHorizontalOverflow(page);

    // 4. SessionLauncher
    await switchMobileSection(page, 'Live Session');
    await expect(page.getByRole('heading', { name: 'Live Session Launcher' })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 5. LiveObserveBoard + SessionSummary
    await launchLiveSession(page, [stu], sess);
    await assertLiveBoardFitsViewport(page);
    await assertNoHorizontalOverflow(page);
    await scorePrimary(page, stu, 'Purple');

    await page.getByRole('button', { name: 'Finish & Save' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Session Summary' })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await dialog.getByRole('button', { name: 'Finish & Save' }).click();

    // 6. AnalysisView
    await expect(page.getByRole('heading', { name: /^Analysis\s*·/i })).toBeVisible({ timeout: 25_000 });
    await assertNoHorizontalOverflow(page);

    // Cleanup & 7. Sign Out
    await deleteSessionInAnalysis(page, sess);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu);
    await signOutMobile(page);
    await assertNoHorizontalOverflow(page);
  });

  test('Scenario 7: Admin Cross-Teacher Roster & Analysis Filtering with Strict Teacher Scoping', async ({
    page,
  }) => {
    test.slow();
    const teacherA = uniqueId('s7_ta');
    const teacherB = uniqueId('s7_tb');
    const pass = 'RoleAccess123!';
    const stuA = uniqueLabel('RoleStuA');
    const stuB = uniqueLabel('RoleStuB');
    const sessA = uniqueLabel('RoleSessA');
    const sessB = uniqueLabel('RoleSessB');
    createdAccounts.push(teacherA, teacherB);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'Role Teacher A', username: teacherA, password: pass });
    await createTeacherAccount(page, { name: 'Role Teacher B', username: teacherB, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacherA, pass);
    await expect(page.locator('#students-teacher-select')).toHaveCount(0);
    await createStudent(page, stuA);
    await launchLiveSession(page, [stuA], sessA);
    await scorePrimary(page, stuA, 'Green');
    await scoreProbe(page, stuA, 'Blue');
    await scoreProbe(page, stuA, 'Indigo');
    await saveSessionViaSummary(page);
    await expect(page.locator('#analysis-teacher-select')).toHaveCount(0);
    await signOutMobile(page);

    await loginAs(page, teacherB, pass);
    await expect(page.getByText(stuA)).toHaveCount(0);
    await createStudent(page, stuB);
    await launchLiveSession(page, [stuB], sessB);
    await scorePrimary(page, stuB, 'Red');
    await saveSessionViaSummary(page);
    await expect(page.getByText(sessA)).toHaveCount(0);
    await signOutMobile(page);

    // Admin views both teachers' students and sessions and filters by teacher
    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await switchMobileWorkspace(page, 'Teacher');

    const stuFilter = page.locator('#students-teacher-select');
    await expect(stuFilter).toBeVisible();
    await expect(getStudentCard(page, stuA)).toBeVisible();
    await expect(getStudentCard(page, stuB)).toBeVisible();
    await assertStudentMutationGuarded(getStudentCard(page, stuA), stuA);
    await assertStudentMutationGuarded(getStudentCard(page, stuB), stuB);

    const optTA = await stuFilter.locator('option', { hasText: teacherA }).getAttribute('value');
    await stuFilter.selectOption(optTA!);
    await expect(getStudentCard(page, stuA)).toBeVisible();
    await expect(page.getByText(stuB)).toHaveCount(0);

    // Click Analysis directly from Teacher A's student card
    await getStudentCard(page, stuA).getByRole('button', { name: 'Analysis' }).click();
    await expect(page.getByRole('heading', { name: `Analysis · ${stuA}` })).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
    await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('3');
    await assertHiddenMetricsAbsent(page);

    // Switch #analysis-teacher-select to Teacher B and All Teachers
    const anaFilter = page.locator('#analysis-teacher-select');
    await expect(anaFilter).toBeVisible();
    const anaOptTB = await anaFilter.locator('option', { hasText: teacherB }).getAttribute('value');
    await anaFilter.selectOption(anaOptTB!);
    await expect(getBySessionSummaryRow(page, sessB)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('100.0%');
    await expect(
      getBySessionSummaryRow(page, sessB).getByRole('button', { name: `Delete ${sessB}`, exact: true }),
    ).toHaveCount(0);

    await anaFilter.selectOption('all');
    await expect(getBySessionSummaryRow(page, sessA)).toBeVisible();
    await expect(getBySessionSummaryRow(page, sessB)).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Cleanup via each owning teacher
    await signOutMobile(page);
    await loginAs(page, teacherA, pass);
    await switchMobileSection(page, 'Analysis');
    await deleteSessionInAnalysis(page, sessA);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stuA);
    await signOutMobile(page);

    await loginAs(page, teacherB, pass);
    await switchMobileSection(page, 'Analysis');
    await deleteSessionInAnalysis(page, sessB);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stuB);
  });
});
