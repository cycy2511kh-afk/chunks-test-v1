import { expect, test } from '@playwright/test';
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  assertHiddenMetricsAbsent,
  assertLiveBoardFitsViewport,
  assertStudentMutationGuarded,
  attemptLoginExpectError,
  backToOverview,
  createStudent,
  createTeacherAccount,
  deactivateAccountsAsAdmin,
  deleteSessionInAnalysis,
  deleteStudent,
  discardSessionViaSummary,
  getAccountRow,
  getAttemptHistorySection,
  getBySessionSummaryRow,
  getKpiCard,
  getStudentCard,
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

test.describe('Tier 3 — Pairwise Cross-Feature Combinations (390x844 Mobile)', () => {
  const createdAccounts: string[] = [];

  test.afterEach(async ({ page }) => {
    if (createdAccounts.length > 0) {
      await deactivateAccountsAsAdmin(page, createdAccounts.splice(0));
    }
  });

  test('1. Admin creates teacher -> teacher adds student & saves live session -> Admin resets password -> old fails, new keeps data', async ({
    page,
  }) => {
    const teacher = uniqueId('t3_rst');
    const pass1 = 'InitialPass123!';
    const pass2 = 'RotatedPass456!';
    const stu = uniqueLabel('ResetDataStu');
    const title = uniqueLabel('ResetDataSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Reset Teacher', username: teacher, password: pass1 });
    await signOutMobile(page);

    await loginAs(page, teacher, pass1);
    await createStudent(page, stu);
    await launchLiveSession(page, [stu], title);
    await scorePrimary(page, stu, 'Purple');
    await saveSessionViaSummary(page);
    await signOutMobile(page);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await resetAccountPassword(page, teacher, pass2);
    await signOutMobile(page);

    await attemptLoginExpectError(page, teacher, pass1);
    await loginAs(page, teacher, pass2);
    await expect(getStudentCard(page, stu)).toBeVisible();
    await switchMobileSection(page, 'Analysis');
    await expect(getBySessionSummaryRow(page, title)).toBeVisible();

    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu);
  });

  test('2. Admin creates teacher -> teacher saves session -> Admin deactivates -> blocked on login & reload -> Admin reactivates -> data intact', async ({
    page,
    browser,
  }) => {
    const teacher = uniqueId('t3_tog');
    const pass = 'ToggleCycle123!';
    const stu = uniqueLabel('CycleStu');
    const title = uniqueLabel('CycleSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Toggle Teacher', username: teacher, password: pass });

    const teacherCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const teacherPage = await teacherCtx.newPage();

    try {
      await loginAs(teacherPage, teacher, pass);
      await createStudent(teacherPage, stu);
      await launchLiveSession(teacherPage, [stu], title);
      await scorePrimary(teacherPage, stu, 'Purple');
      await saveSessionViaSummary(teacherPage);

      // Admin deactivates
      const off = await toggleAccountStatus(page, teacher);
      expect(off).toBe('inactive');

      // Active teacher session blocked on reload & login
      await teacherPage.reload();
      await expect(teacherPage.getByLabel(/username/i)).toBeVisible({ timeout: 20_000 });
      await attemptLoginExpectError(teacherPage, teacher, pass);

      // Admin reactivates
      const on = await toggleAccountStatus(page, teacher);
      expect(on).toBe('active');

      await loginAs(teacherPage, teacher, pass);
      await switchMobileSection(teacherPage, 'Analysis');
      await expect(getBySessionSummaryRow(teacherPage, title)).toBeVisible();

      await deleteSessionInAnalysis(teacherPage, title);
      await switchMobileSection(teacherPage, 'My Students');
      await deleteStudent(teacherPage, stu);
    } finally {
      await teacherCtx.close();
    }
  });

  test('3. Quick-add student inside SessionLauncher -> 2-student split session -> verify in My Students and Analysis', async ({
    page,
  }) => {
    const teacher = uniqueId('t3_qck');
    const pass = 'QuickPass123!';
    const stu1 = uniqueLabel('PreStudent');
    const stu2 = uniqueLabel('QuickAdded');
    const title = uniqueLabel('QuickSplitSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Quick Teacher', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, stu1);
    await switchMobileSection(page, 'Live Session');

    const chooseSection = page.locator('section', {
      has: page.getByRole('heading', { name: 'Choose Students' }),
    });
    await page.getByLabel('Quick add student').fill(stu2);
    await page.getByRole('button', { name: 'Add Student' }).click();
    await expect(chooseSection.locator('[role="button"]').filter({ hasText: stu2 }).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('2 / 2 selected')).toBeVisible({ timeout: 20_000 });

    await launchLiveSession(page, [stu1, stu2], title);
    await assertLiveBoardFitsViewport(page);
    await scorePrimary(page, stu1, 'Purple');
    await scorePrimary(page, stu2, 'Red');
    await saveSessionViaSummary(page);

    await page.getByLabel('Select Student').selectOption('all');
    await expect(page.getByText(/2 finalized\s*·\s*N_total = 2/i)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('50.0%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('50.0%');
    await expect(getKpiCard(page, '%R1')).toContainText('50.0%');
    await expect(getKpiCard(page, '%R2')).toContainText('—');
    await assertHiddenMetricsAbsent(page);

    await switchMobileSection(page, 'My Students');
    await expect(getStudentCard(page, stu2)).toBeVisible();
    await expect(getStudentCard(page, stu2)).toContainText('1 session · 1 finalized');

    await switchMobileSection(page, 'Analysis');
    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu1);
    await deleteStudent(page, stu2);
  });

  test('4. Score Green -> Blue x2 -> Indigo and Purple -> verify RFC %, %c, chunk counters, restored charts & on-demand Attempt History', async ({
    page,
  }) => {
    const teacher = uniqueId('t3_prb');
    const pass = 'ProbePass123!';
    const stu = uniqueLabel('DeepProbeStu');
    const title = uniqueLabel('DeepProbeSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Probe Teacher', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, stu);
    await launchLiveSession(page, [stu], title);

    await scorePrimary(page, stu, 'Green');
    await scoreProbe(page, stu, 'Blue');
    await scoreProbe(page, stu, 'Blue');
    await scoreProbe(page, stu, 'Indigo');
    await scorePrimary(page, stu, 'Purple');
    await saveSessionViaSummary(page);

    await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('73.6%');
    await expect(getKpiCard(page, 'Chunks Count (n_count)')).toContainText('1');
    await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('4');
    await expect(getKpiCard(page, 'Avg Chunks (n_depth_avg)')).toContainText('4.00');
    await expect(getKpiCard(page, '%R1')).toContainText('100.0%');
    await expect(getKpiCard(page, '%R2')).toContainText('100.0%');
    await expect(getKpiCard(page, 'n mean')).toContainText('2.00');
    await expect(page.getByRole('heading', { name: 'Probe Outcome Distribution (Indigo vs Yellow)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Question Record Tube Chart' })).toBeVisible();
    await assertHiddenMetricsAbsent(page);

    // Overview is active by default — Attempt History hidden until clicked
    await expect(getAttemptHistorySection(page)).toHaveCount(0);
    const historySection = await openAttemptHistory(page);
    await expect(historySection.getByText(/Green\s*→\s*Blue\s*→\s*Blue\s*→\s*Indigo/)).toBeVisible();
    await expect(historySection.getByText('n=4')).toBeVisible();
    await backToOverview(page);

    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu);
  });

  test('5. Re-score an already scored question via ObserveHeatmapModal updates Analysis without duplicates', async ({
    page,
  }) => {
    const teacher = uniqueId('t3_hmp');
    const pass = 'HeatPass123!';
    const stu = uniqueLabel('HeatStu');
    const title = uniqueLabel('HeatSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Heatmap Teacher', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, stu);
    await launchLiveSession(page, [stu], title);

    await scorePrimary(page, stu, 'Red');
    await scorePrimary(page, stu, 'Purple');

    await page.getByRole('button', { name: `Open ${stu} heatmap` }).click();
    const heatmap = page.getByRole('dialog');
    await expect(heatmap.getByRole('heading', { name: `${stu} — Observe Heatmap` })).toBeVisible();
    await heatmap.getByRole('button', { name: /^Q1\b/ }).click();
    await scorePrimary(page, stu, 'Purple');

    await saveSessionViaSummary(page);
    await expect(page.getByText(/2 finalized\s*·\s*N_total = 2/i)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('100.0%');
    await expect(getKpiCard(page, '%R1')).toContainText('100.0%');
    await expect(getKpiCard(page, '%R2')).toContainText('—');

    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu);
  });

  test('6. Discard & Exit from Session Summary leaves Analysis session count and My Students count unchanged', async ({
    page,
  }) => {
    const teacher = uniqueId('t3_dsc');
    const pass = 'DiscardPass123!';
    const stu = uniqueLabel('DiscardStu');
    const discardedTitle = uniqueLabel('DiscardedSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Discard Teacher', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, stu);
    await launchLiveSession(page, [stu], discardedTitle);
    await scorePrimary(page, stu, 'Purple');
    await discardSessionViaSummary(page);

    await switchMobileSection(page, 'My Students');
    await expect(getStudentCard(page, stu)).toContainText('0 sessions · 0 finalized');

    await switchMobileSection(page, 'Analysis');
    await expect(page.getByRole('heading', { name: 'No finalized attempts in this view' })).toBeVisible();
    await expect(page.getByText(discardedTitle)).toHaveCount(0);

    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stu);
  });

  test('7. Delete student in My Students after saving session updates Analysis cleanly without stale filter', async ({
    page,
  }) => {
    const teacher = uniqueId('t3_csk');
    const pass = 'CascPass123!';
    const stuKeep = uniqueLabel('KeepStu');
    const stuDrop = uniqueLabel('DropStu');
    const title = uniqueLabel('MixedSess');
    createdAccounts.push(teacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, { name: 'T3 Cascade Teacher', username: teacher, password: pass });
    await signOutMobile(page);

    await loginAs(page, teacher, pass);
    await createStudent(page, stuKeep);
    await createStudent(page, stuDrop);
    await launchLiveSession(page, [stuKeep, stuDrop], title);
    await scorePrimary(page, stuKeep, 'Purple');
    await scorePrimary(page, stuDrop, 'Red');
    await saveSessionViaSummary(page);

    await page.getByLabel('Select Student').selectOption({ label: stuDrop });
    await expect(page.getByRole('heading', { name: `Analysis · ${stuDrop}` })).toBeVisible();

    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stuDrop);

    await switchMobileSection(page, 'Analysis');
    await expect(page.getByRole('heading', { name: 'Analysis · All My Students' })).toBeVisible();
    await expect(page.getByText(/1 finalized\s*·\s*N_total = 1/i)).toBeVisible();
    await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
    await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('100.0%');
    await expect(getKpiCard(page, '%R1')).toContainText('100.0%');
    await expect(getKpiCard(page, '%R2')).toContainText('—');

    await deleteSessionInAnalysis(page, title);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, stuKeep);
  });

  test('8. Admin views & filters all teachers in My Students and Analysis, manages own students/sessions, and keeps Admin counts accurate', async ({
    page,
  }) => {
    const otherTeacher = uniqueId('t3_oth');
    const pass = 'OtherPass123!';
    const otherStu = uniqueLabel('OtherTeacherStu');
    const otherSess = uniqueLabel('OtherTeacherSess');
    const adminStu = uniqueLabel('AdminOwnStu');
    const adminSess = uniqueLabel('AdminOwnSess');
    createdAccounts.push(otherTeacher);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await createTeacherAccount(page, {
      name: 'T3 Other Teacher',
      username: otherTeacher,
      password: pass,
    });
    await signOutMobile(page);

    await loginAs(page, otherTeacher, pass);
    await createStudent(page, otherStu);
    await launchLiveSession(page, [otherStu], otherSess);
    await scorePrimary(page, otherStu, 'Red');
    await saveSessionViaSummary(page);
    await signOutMobile(page);

    await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    await switchMobileWorkspace(page, 'Teacher');

    // Admin sees otherTeacher's student under All Teachers, with owner badge & mutation guards
    const otherCard = getStudentCard(page, otherStu);
    await expect(otherCard).toBeVisible();
    await expect(otherCard).toContainText('T3 Other Teacher');
    await assertStudentMutationGuarded(otherCard, otherStu);

    // Admin creates own student & scores own session -> Admin student appears cleanly
    await createStudent(page, adminStu);
    await expect(getStudentCard(page, adminStu).getByRole('button', { name: `Rename ${adminStu}`, exact: true })).toBeVisible();
    await launchLiveSession(page, [adminStu], adminSess);
    await scorePrimary(page, adminStu, 'Purple');
    await saveSessionViaSummary(page);

    // In Analysis, Admin can filter by otherTeacher or All Teachers
    const anaTeacherSelect = page.locator('#analysis-teacher-select');
    await expect(anaTeacherSelect).toBeVisible();
    const otherOpt = await anaTeacherSelect.locator('option', { hasText: otherTeacher }).getAttribute('value');
    await anaTeacherSelect.selectOption(otherOpt!);
    await expect(getBySessionSummaryRow(page, otherSess)).toBeVisible();
    await expect(
      getBySessionSummaryRow(page, otherSess).getByRole('button', { name: `Delete ${otherSess}`, exact: true }),
    ).toHaveCount(0);

    await anaTeacherSelect.selectOption('all');
    await expect(getBySessionSummaryRow(page, adminSess)).toBeVisible();
    await expect(getBySessionSummaryRow(page, otherSess)).toBeVisible();

    // Admin workspace counts remain accurate
    await switchMobileWorkspace(page, 'Admin');
    const adminRow = getAccountRow(page, ADMIN_USERNAME);
    await expect(adminRow.getByRole('cell').nth(4)).toHaveText('1');
    const otherRow = getAccountRow(page, otherTeacher);
    await expect(otherRow.getByRole('cell').nth(4)).toHaveText('1');

    // Cleanup Admin's own student & session, plus other teacher's student & session
    await switchMobileWorkspace(page, 'Teacher');
    await switchMobileSection(page, 'Analysis');
    await deleteSessionInAnalysis(page, adminSess);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, adminStu);

    await signOutMobile(page);
    await loginAs(page, otherTeacher, pass);
    await switchMobileSection(page, 'Analysis');
    await deleteSessionInAnalysis(page, otherSess);
    await switchMobileSection(page, 'My Students');
    await deleteStudent(page, otherStu);
  });
});
