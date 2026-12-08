import { expect, test } from '@playwright/test';
import {
  ADMIN_PASSWORD,
  ADMIN_USERNAME,
  assertHiddenMetricsAbsent,
  assertLiveBoardFitsViewport,
  assertNoHorizontalOverflow,
  attemptLoginExpectError,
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
  resetAccountPassword,
  saveSessionViaSummary,
  scorePrimary,
  signOutMobile,
  switchMobileSection,
  switchMobileWorkspace,
  toggleAccountStatus,
  uniqueId,
  uniqueLabel,
} from './helpers';

test.describe('Tier 2 — Boundary, Corner & Negative Cases (390x844 Mobile)', () => {
  const createdAccounts: string[] = [];

  test.afterEach(async ({ page }) => {
    if (createdAccounts.length > 0) {
      await deactivateAccountsAsAdmin(page, createdAccounts.splice(0));
    }
  });

  // =========================================================================
  // F-A: Auth Boundaries (5)
  // =========================================================================
  test.describe('F-A: Auth Boundaries', () => {
    test('reject email-formatted username (user@chunks.app)', async ({ page }) => {
      await attemptLoginExpectError(page, 'user@chunks.app', ADMIN_PASSWORD);
    });

    test('reject < 3 char username and leading punctuation (.alice / _bob / -carol)', async ({
      page,
    }) => {
      for (const badUsername of ['ab', '.alice', '_bob', '-carol']) {
        await attemptLoginExpectError(page, badUsername, ADMIN_PASSWORD);
      }
    });

    test('reject wrong password and nonexistent user with alert', async ({ page }) => {
      await attemptLoginExpectError(page, ADMIN_USERNAME, 'WrongPassword999!');
      await attemptLoginExpectError(page, uniqueId('missing'), 'SomePassword123!');
    });

    test('normalize uppercase and surrounding whitespace on login', async ({ page }) => {
      const username = uniqueId('fa_nrm');
      const pass = 'NormPass123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Norm Teacher', username, password: pass });
      await signOutMobile(page);

      await loginAs(page, `  ${username.toUpperCase()}  `, pass);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    });

    test('reject > 32 char username', async ({ page }) => {
      const tooLong = 'a'.repeat(33);
      await gotoLogin(page);
      await page.locator('#login-username').fill(tooLong);
      await page.getByLabel(/^password$/i).fill(ADMIN_PASSWORD);
      await page.getByRole('button', { name: /sign in/i }).click();
      await expect(page.getByRole('heading', { name: /staff accounts|my students/i })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: /chunks scoring/i })).toBeVisible();
    });
  });

  // =========================================================================
  // F-B: Admin Boundaries (5)
  // =========================================================================
  test.describe('F-B: Admin Boundaries', () => {
    test('reject duplicate username including case-insensitive collision', async ({ page }) => {
      const username = uniqueId('fb_dup');
      const pass = 'DupPass123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'First User', username, password: pass });

      const createSection = page.locator('section', {
        has: page.getByRole('heading', { name: 'Create Account' }),
      });
      await createSection.getByLabel(/full name/i).fill('Duplicate User');
      await createSection.getByLabel(/username/i).fill(username.toUpperCase());
      await createSection.getByLabel(/password/i).fill(pass);
      await createSection.getByRole('button', { name: 'Create Account' }).click();

      await expect(
        createSection.getByRole('alert').or(createSection.getByText(/already|exists|taken|duplicate/i)).first(),
      ).toBeVisible({ timeout: 15_000 });
      await expect(getAccountRow(page, username)).toHaveCount(1);
    });

    test('prevent self-deactivation on current admin session', async ({ page }) => {
      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      const selfRow = getAccountRow(page, ADMIN_USERNAME);
      await expect(selfRow).toBeVisible();
      await expect(selfRow).toContainText('(You)');
      await expect(selfRow).toContainText('Current session');
      await expect(selfRow.getByRole('button', { name: 'Set Inactive' })).toHaveCount(0);
    });

    test('reject old password immediately after Admin password reset', async ({ page }) => {
      const username = uniqueId('fb_old');
      const oldPass = 'OldPass123!';
      const newPass = 'NewPass456!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'OldPwd Teacher', username, password: oldPass });
      await resetAccountPassword(page, username, newPass);
      await signOutMobile(page);

      await attemptLoginExpectError(page, username, oldPass);
      await loginAs(page, username, newPass);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    });

    test('reject empty or too-short password on Create Account and Reset Password', async ({
      page,
    }) => {
      const username = uniqueId('fb_pwd');
      const validPass = 'ValidPass123!';
      const badCandidate = uniqueId('fb_bad');
      createdAccounts.push(username, badCandidate);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);

      // Too short on Create Account
      const createSection = page.locator('section', {
        has: page.getByRole('heading', { name: 'Create Account' }),
      });
      await createSection.getByLabel(/full name/i).fill('Short Password User');
      await createSection.getByLabel(/username/i).fill(badCandidate);
      await createSection.getByLabel(/password/i).fill('12');
      await createSection.getByRole('button', { name: 'Create Account' }).click();
      await expect(getAccountRow(page, badCandidate)).toHaveCount(0);

      // Create valid account, then attempt Reset Password with too-short password
      await createTeacherAccount(page, { name: 'Valid User', username, password: validPass });
      const row = getAccountRow(page, username);
      await row.getByRole('button', { name: /reset password|change password|reset pwd|password/i }).click();

      const dialog = page.getByRole('dialog');
      const rowInput = row.locator(
        'input[type="password"], input[aria-label*="password" i], input[placeholder*="password" i]',
      );
      const inlineSection = page
        .locator('section, form')
        .filter({ has: page.getByRole('heading', { name: /reset password|change password/i }) });
      const inlineSectionInput = inlineSection.locator(
        'input[type="password"], input[aria-label*="password" i], input[placeholder*="password" i]',
      );

      await expect(dialog.or(rowInput).or(inlineSectionInput).first()).toBeVisible({ timeout: 10_000 });

      if (await dialog.isVisible().catch(() => false)) {
        await dialog.getByLabel(/new password|password/i).first().fill('12');
        await dialog.getByRole('button', { name: /save|update|reset|confirm/i }).first().click();
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: /cancel|close/i }).first().click();
      } else if (await rowInput.first().isVisible().catch(() => false)) {
        await rowInput.first().fill('12');
        await row.getByRole('button', { name: /save|update|confirm|apply|reset/i }).first().click();
        await expect(rowInput.first()).toBeVisible();
      } else {
        await inlineSectionInput.first().fill('12');
        await inlineSection.getByRole('button', { name: /save|update|confirm|apply|reset/i }).first().click();
        await expect(inlineSectionInput.first()).toBeVisible();
      }

      await signOutMobile(page);
      await loginAs(page, username, validPass);
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();
    });

    test('block inactive teacher login and block active session on reload after deactivation', async ({
      page,
      browser,
      baseURL,
    }) => {
      test.slow();
      const username = uniqueId('fb_blk');
      const pass = 'BlockPass123!';
      createdAccounts.push(username);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Blocked Teacher', username, password: pass });

      const teacherContext = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const teacherPage = await teacherContext.newPage();

      try {
        await loginAs(teacherPage, username, pass);
        await expect(teacherPage.getByRole('heading', { name: 'My Students' })).toBeVisible();

        const status = await toggleAccountStatus(page, username);
        expect(status).toBe('inactive');

        await teacherPage.reload();
        await expect(teacherPage.locator('#login-username')).toBeVisible({ timeout: 20_000 });
        await attemptLoginExpectError(teacherPage, username, pass);
      } finally {
        await teacherContext.close();
      }
    });
  });

  // =========================================================================
  // F-C: Isolation & Persistence Boundaries (5)
  // =========================================================================
  test.describe('F-C: Isolation & Persistence Boundaries', () => {
    test('deleting Student in Teacher A does not affect Teacher B identically-named Student', async ({
      page,
    }) => {
      test.slow();
      const teacherA = uniqueId('fc_da');
      const teacherB = uniqueId('fc_db');
      const pass = 'IsoPass123!';
      const sharedName = uniqueLabel('TwinStudent');
      createdAccounts.push(teacherA, teacherB);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Twin A', username: teacherA, password: pass });
      await createTeacherAccount(page, { name: 'Twin B', username: teacherB, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await createStudent(page, sharedName);
      await signOutMobile(page);

      await loginAs(page, teacherB, pass);
      await createStudent(page, sharedName);
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await deleteStudent(page, sharedName);
      await signOutMobile(page);

      await loginAs(page, teacherB, pass);
      await expect(getStudentCard(page, sharedName)).toBeVisible();
      await deleteStudent(page, sharedName);
    });

    test('deleting Session in Teacher A does not affect Teacher B', async ({ page }) => {
      test.slow();
      const teacherA = uniqueId('fc_sa2');
      const teacherB = uniqueId('fc_sb2');
      const pass = 'IsoPass123!';
      const stuA = uniqueLabel('StuA');
      const stuB = uniqueLabel('StuB');
      const sharedSess = uniqueLabel('SharedSession');
      createdAccounts.push(teacherA, teacherB);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Sess A2', username: teacherA, password: pass });
      await createTeacherAccount(page, { name: 'Sess B2', username: teacherB, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await createStudent(page, stuA);
      await launchLiveSession(page, [stuA], sharedSess);
      await scorePrimary(page, stuA, 'Purple');
      await saveSessionViaSummary(page);
      await signOutMobile(page);

      await loginAs(page, teacherB, pass);
      await createStudent(page, stuB);
      await launchLiveSession(page, [stuB], sharedSess);
      await scorePrimary(page, stuB, 'Purple');
      await saveSessionViaSummary(page);
      await signOutMobile(page);

      await loginAs(page, teacherA, pass);
      await switchMobileSection(page, 'Analysis');
      await deleteSessionInAnalysis(page, sharedSess);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stuA);
      await signOutMobile(page);

      await loginAs(page, teacherB, pass);
      await switchMobileSection(page, 'Analysis');
      await expect(getBySessionSummaryRow(page, sharedSess)).toBeVisible();
      await deleteSessionInAnalysis(page, sharedSess);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stuB);
    });

    test('reloading mid-navigation preserves authenticated workspace without localStorage demo data', async ({
      page,
    }) => {
      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await expect(page.getByText('teacher@chunks.app')).toHaveCount(0);
      await expect(page.getByText('admin@chunks.app')).toHaveCount(0);

      await switchMobileWorkspace(page, 'Teacher');
      await expect(page.getByRole('heading', { name: 'My Students' })).toBeVisible();

      await page.reload();
      await expect(
        page.getByRole('heading', { name: /staff accounts|my students/i }),
      ).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('button', { name: /^sign in$/i })).toHaveCount(0);
      await expect(page.locator('#login-username')).toHaveCount(0);
    });

    test('signing out clears session so page.reload lands on LoginScreen', async ({ page }) => {
      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await signOutMobile(page);
      await page.reload();
      await expect(page.locator('#login-username')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toHaveCount(0);
    });

    test('fresh browser.newContext sees DB persistence without shared browser storage', async ({
      page,
      browser,
      baseURL,
    }) => {
      test.slow();
      const teacher = uniqueId('fc_ctx');
      const pass = 'CtxPass123!';
      const stu = uniqueLabel('ContextStu');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Context Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      const ctx1 = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      try {
        const page1 = await ctx1.newPage();
        await loginAs(page1, teacher, pass);
        await createStudent(page1, stu);
      } finally {
        await ctx1.close();
      }

      const ctx2 = await browser.newContext({
        baseURL,
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const page2 = await ctx2.newPage();
      try {
        await loginAs(page2, teacher, pass);
        await expect(getStudentCard(page2, stu)).toBeVisible();
        await deleteStudent(page2, stu);
      } finally {
        await ctx2.close();
      }
    });
  });

  // =========================================================================
  // F-D: My Students Boundaries (5)
  // =========================================================================
  test.describe('F-D: My Students Boundaries', () => {
    test('fresh teacher empty state and whitespace-only disables Add Student', async ({ page }) => {
      const teacher = uniqueId('fd_emp');
      const pass = 'StudPass123!';
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Empty Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await expect(page.getByText('No students in your roster yet')).toBeVisible();

      const addBtn = page.getByRole('button', { name: 'Add Student' });
      await expect(addBtn).toBeDisabled();
      await page.getByLabel('New student name').fill('    ');
      await expect(addBtn).toBeDisabled();
    });

    test('blank or whitespace rename preserves original student name', async ({ page }) => {
      const teacher = uniqueId('fd_wht');
      const pass = 'StudPass123!';
      const original = uniqueLabel('KeepOriginal');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Blank Rename Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, original);
      await page.getByRole('button', { name: `Rename ${original}`, exact: true }).click();
      const saveBtn = page.getByRole('button', { name: 'Save student name' });
      await saveBtn.locator('..').locator('input[type="text"]').fill('   ');
      await saveBtn.click();

      await expect(getStudentCard(page, original)).toBeVisible();
      await deleteStudent(page, original);
    });

    test('Escape key and Cancel rename abort rename without saving', async ({ page }) => {
      const teacher = uniqueId('fd_esc');
      const pass = 'StudPass123!';
      const original = uniqueLabel('AbortRename');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Escape Rename Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, original);

      await page.getByRole('button', { name: `Rename ${original}`, exact: true }).click();
      const saveBtn = page.getByRole('button', { name: 'Save student name' });
      const input = saveBtn.locator('..').locator('input[type="text"]');
      await input.fill('ShouldNotSave1');
      await input.press('Escape');
      await expect(getStudentCard(page, original)).toBeVisible();

      await page.getByRole('button', { name: `Rename ${original}`, exact: true }).click();
      await page.getByRole('button', { name: 'Save student name' }).locator('..').locator('input[type="text"]').fill('ShouldNotSave2');
      await page.getByRole('button', { name: 'Cancel rename' }).click();
      await expect(getStudentCard(page, original)).toBeVisible();

      await deleteStudent(page, original);
    });

    test('Cancel aborts 2-step student delete', async ({ page }) => {
      const teacher = uniqueId('fd_cnl');
      const pass = 'StudPass123!';
      const name = uniqueLabel('KeepSafe');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Cancel Del Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, name);

      await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
      await expect(page.getByRole('button', { name: 'Confirm Delete', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();

      await expect(getStudentCard(page, name)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Confirm Delete', exact: true })).toHaveCount(0);

      await deleteStudent(page, name);
    });

    test('deleting currently-filtered student in Analysis resets cleanly and cascades attempts', async ({
      page,
    }) => {
      const teacher = uniqueId('fd_cas');
      const pass = 'StudPass123!';
      const stu = uniqueLabel('CascadeStu');
      const title = uniqueLabel('CascadeSess');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Cascade Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      await page.getByLabel('Select Student').selectOption({ label: stu });
      await expect(page.getByRole('heading', { name: `Analysis · ${stu}` })).toBeVisible();

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);

      await switchMobileSection(page, 'Analysis');
      await expect(page.getByRole('heading', { name: 'Analysis · All My Students' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'No finalized attempts in this view' })).toBeVisible();
    });

    test('deleting Admin own last student while filtered to Admin resets teacher filter to All Teachers and keeps other teachers students visible', async ({
      page,
    }) => {
      const otherTeacher = uniqueId('fd_adm');
      const pass = 'StudPass123!';
      const otherStu = uniqueLabel('OtherStuKeep');
      const adminStu = uniqueLabel('AdminLastStu');
      createdAccounts.push(otherTeacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Keep Other Teacher', username: otherTeacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, otherTeacher, pass);
      await createStudent(page, otherStu);
      await signOutMobile(page);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await switchMobileWorkspace(page, 'Teacher');
      await expect(getStudentCard(page, otherStu)).toBeVisible();

      await createStudent(page, adminStu);
      const teacherFilter = page.locator('#students-teacher-select');
      const adminOpt = teacherFilter.locator('option', { hasText: ADMIN_USERNAME });
      await expect(adminOpt).toHaveCount(1);
      const adminOptVal = await adminOpt.getAttribute('value');
      await teacherFilter.selectOption(adminOptVal!);

      await expect(getStudentCard(page, adminStu)).toBeVisible();
      await expect(page.getByText(otherStu)).toHaveCount(0);

      // Delete Admin's only student while filtered to Admin -> filter MUST reset to 'all'
      await deleteStudent(page, adminStu);
      await expect(teacherFilter).toHaveValue('all');
      await expect(getStudentCard(page, otherStu)).toBeVisible();

      await signOutMobile(page);
      await loginAs(page, otherTeacher, pass);
      await deleteStudent(page, otherStu);
    });
  });

  // =========================================================================
  // F-E: Live Session Boundaries (5)
  // =========================================================================
  test.describe('F-E: Live Session Boundaries', () => {
    test('Start Live Observe disabled with 0 selected students and max-2 selection limit enforced', async ({
      page,
    }) => {
      const teacher = uniqueId('fe_lim');
      const pass = 'LivePass123!';
      const s1 = uniqueLabel('LimOne');
      const s2 = uniqueLabel('LimTwo');
      const s3 = uniqueLabel('LimThree');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Limit Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, s1);
      await createStudent(page, s2);
      await createStudent(page, s3);

      await switchMobileSection(page, 'Live Session');
      await expect(page.getByText('2 / 2 selected')).toBeVisible();

      const chooseSection = page.locator('section', {
        has: page.getByRole('heading', { name: 'Choose Students' }),
      });
      // Attempt clicking a 3rd unselected student while 2 are selected
      await chooseSection.locator('[role="button"]').filter({ hasText: s3 }).first().click();
      await expect(page.getByText('2 / 2 selected')).toBeVisible();
      await expect(
        page.getByText('Maximum 2 students per Live Session. Deselect one to switch.'),
      ).toBeVisible();

      // Deselect the 2 selected students
      await chooseSection.locator('[role="button"]').filter({ hasText: s1 }).first().click();
      await chooseSection.locator('[role="button"]').filter({ hasText: s2 }).first().click();
      await expect(page.getByText('0 / 2 selected')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Start Live Observe' })).toBeDisabled();

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, s1);
      await deleteStudent(page, s2);
      await deleteStudent(page, s3);
    });

    test('Exit live session with 0 attempts discards immediately while Finish & Save disables save with 0 finalized', async ({
      page,
    }) => {
      const teacher = uniqueId('fe_ext');
      const pass = 'LivePass123!';
      const stu = uniqueLabel('ZeroAttStu');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Exit Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu]);

      await page.getByRole('button', { name: 'Finish & Save' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(
        dialog.getByText('No finalized attempts have been recorded yet. Score at least one question before saving.'),
      ).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Finish & Save' })).toBeDisabled();
      await dialog.getByRole('button', { name: 'Resume' }).click();
      await expect(dialog).toBeHidden();

      await page.getByRole('button', { name: 'Exit live session' }).click();
      await expect(page.locator('.observe-root')).toBeHidden();
      await expect(page.getByRole('heading', { name: 'Live Session Launcher' })).toBeVisible();

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Esc cancels an open Green probe without creating a finalized attempt', async ({ page }) => {
      const teacher = uniqueId('fe_esc');
      const pass = 'LivePass123!';
      const stu = uniqueLabel('EscProbeStu');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Esc Probe Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu]);

      await scorePrimary(page, stu, 'Green');
      await expect(page.getByLabel(`${stu} probe scoring dock`)).toBeVisible();

      await page.keyboard.press('Escape');
      await expect(page.getByLabel(`${stu} primary scoring dock`)).toBeVisible();
      await expect(page.getByRole('button', { name: /^Q1\/1$/ })).toBeVisible();

      await page.getByRole('button', { name: 'Finish & Save' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('button', { name: 'Finish & Save' })).toBeDisabled();
      await dialog.getByRole('button', { name: 'Discard & Exit' }).click();

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Session Summary warns about unfinalized open probes', async ({ page }) => {
      const teacher = uniqueId('fe_wrn');
      const pass = 'LivePass123!';
      const s1 = uniqueLabel('WarnOne');
      const s2 = uniqueLabel('WarnTwo');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Warn Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, s1);
      await createStudent(page, s2);
      await launchLiveSession(page, [s1, s2]);

      await scorePrimary(page, s1, 'Purple');
      await scorePrimary(page, s2, 'Green');

      await page.getByRole('button', { name: 'Finish & Save' }).first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toContainText('1 unfinalized probe is still open.');
      await expect(dialog).toContainText(`${s2} Q1`);
      await expect(dialog.getByRole('button', { name: 'Go Back' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Discard & Exit' }).click();

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, s1);
      await deleteStudent(page, s2);
    });

    test('two-student 390x844 layout has zero horizontal or vertical viewport overflow', async ({
      page,
    }) => {
      const teacher = uniqueId('fe_ovf');
      const pass = 'LivePass123!';
      const s1 = uniqueLabel('FitAlpha');
      const s2 = uniqueLabel('FitBeta');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Overflow Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, s1);
      await createStudent(page, s2);
      await launchLiveSession(page, [s1, s2]);

      await assertLiveBoardFitsViewport(page);
      await assertNoHorizontalOverflow(page);

      await scorePrimary(page, s1, 'Green');
      await scorePrimary(page, s2, 'Red');
      await assertLiveBoardFitsViewport(page);

      await page.getByRole('button', { name: 'Finish & Save' }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Discard & Exit' }).click();

      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, s1);
      await deleteStudent(page, s2);
    });
  });

  // =========================================================================
  // F-F: Analysis Boundaries (5)
  // =========================================================================
  test.describe('F-F: Analysis Boundaries', () => {
    test('empty state shows No finalized attempts in this view and Go to Live Session CTA works', async ({
      page,
    }) => {
      const teacher = uniqueId('ff_emp');
      const pass = 'AnaPass123!';
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Empty Ana Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await switchMobileSection(page, 'Analysis');
      await expect(page.getByRole('heading', { name: 'No finalized attempts in this view' })).toBeVisible();
      await page.getByRole('button', { name: 'Go to Live Session' }).click();
      await expect(page.getByRole('heading', { name: 'Live Session Launcher' })).toBeVisible();
    });

    test('single-attempt session formats RFC as % and keeps Attempt History hidden until opened', async ({
      page,
    }) => {
      const teacher = uniqueId('ff_stb');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('SingleAttempt');
      const title = uniqueLabel('SingleAttemptSess');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Single Attempt Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      await expect(getKpiCard(page, 'RFC')).toContainText('0.0%');
      await expect(getKpiCard(page, '%c (Avg %x)')).toContainText('100.0%');
      await expect(getKpiCard(page, '%R1')).toContainText('100.0%');
      await expect(getKpiCard(page, '%R2')).toContainText('—');
      await expect(getKpiCard(page, 'n mean')).toContainText('0.00');
      await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('—');
      await expect(getKpiCard(page, 'Avg Chunks (n_depth_avg)')).toContainText('—');
      await assertHiddenMetricsAbsent(page);
      await expect(getAttemptHistorySection(page)).toHaveCount(0);

      // Opening Attempt History and changing time scope resets back to Overview cleanly
      await openAttemptHistory(page);
      await page.getByRole('group', { name: 'Time scope filter' }).getByRole('button', { name: 'All Sessions' }).click();
      await page.getByRole('button', { name: /Back to Overview/i }).click();
      await expect(getAttemptHistorySection(page)).toHaveCount(0);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('zero-probe session shows em-dash for Max and Avg Chunks and empty Probe Outcome message', async ({
      page,
    }) => {
      const teacher = uniqueId('ff_zpr');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('NoProbeStu');
      const title = uniqueLabel('NoProbeSess');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Zero Probe Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);
      await scorePrimary(page, stu, 'Red');
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      await expect(getKpiCard(page, 'RFC')).toContainText('50.0%');
      await expect(getKpiCard(page, 'Chunks Count (n_count)')).toContainText('0');
      await expect(getKpiCard(page, 'Max Chunks (n_depth_max)')).toContainText('—');
      await expect(getKpiCard(page, 'Avg Chunks (n_depth_avg)')).toContainText('—');
      await expect(getKpiCard(page, '%R2')).toContainText('—');
      await expect(getKpiCard(page, 'n mean')).toContainText('0.00');
      await expect(page.getByText('No Green probe attempts finalized in this scope yet.')).toBeVisible();
      await assertHiddenMetricsAbsent(page);

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Admin filtering Analysis to empty teacher preserves #analysis-teacher-select filter bar above empty state', async ({
      page,
    }) => {
      const emptyTeacher = uniqueId('ff_adme');
      const activeTeacher = uniqueId('ff_adma');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('ActiveTeachStu');
      const title = uniqueLabel('ActiveTeachSess');
      createdAccounts.push(emptyTeacher, activeTeacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Empty Filter Teacher', username: emptyTeacher, password: pass });
      await createTeacherAccount(page, { name: 'Active Filter Teacher', username: activeTeacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, activeTeacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);
      await signOutMobile(page);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await switchMobileWorkspace(page, 'Teacher');
      await switchMobileSection(page, 'Analysis');

      const teacherFilter = page.locator('#analysis-teacher-select');
      await expect(teacherFilter).toBeVisible();
      const emptyOpt = await teacherFilter.locator('option', { hasText: emptyTeacher }).getAttribute('value');
      await teacherFilter.selectOption(emptyOpt!);

      await expect(page.getByRole('heading', { name: 'No finalized attempts in this view' })).toBeVisible();
      // Filter bar MUST stay visible so Admin can switch back!
      await expect(teacherFilter).toBeVisible();

      const activeOpt = await teacherFilter.locator('option', { hasText: activeTeacher }).getAttribute('value');
      await teacherFilter.selectOption(activeOpt!);
      await expect(getBySessionSummaryRow(page, title)).toBeVisible();

      await signOutMobile(page);
      await loginAs(page, activeTeacher, pass);
      await switchMobileSection(page, 'Analysis');
      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('cancelling 2-step session delete with No keeps session intact', async ({ page }) => {
      const teacher = uniqueId('ff_cnl');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('KeepSessStu');
      const title = uniqueLabel('KeepSession');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Cancel Del Sess Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      const row = getBySessionSummaryRow(page, title);
      await row.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
      await row.getByRole('button', { name: 'No', exact: true }).click();
      await expect(row).toBeVisible();

      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });

    test('Date Range outside session dates empties metrics cleanly', async ({ page }) => {
      const teacher = uniqueId('ff_rng');
      const pass = 'AnaPass123!';
      const stu = uniqueLabel('DateRangeStu');
      const title = uniqueLabel('DateRangeSess');
      createdAccounts.push(teacher);

      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
      await createTeacherAccount(page, { name: 'Date Range Teacher', username: teacher, password: pass });
      await signOutMobile(page);

      await loginAs(page, teacher, pass);
      await createStudent(page, stu);
      await launchLiveSession(page, [stu], title);
      await scorePrimary(page, stu, 'Purple');
      await saveSessionViaSummary(page);

      await page.getByRole('group', { name: 'Time scope filter' }).getByRole('button', { name: 'Date Range' }).click();
      await page.getByLabel('Start date').fill('2020-01-01');
      await page.getByLabel('End date').fill('2020-01-02');
      await expect(page.getByRole('heading', { name: 'No finalized attempts in this view' })).toBeVisible();

      await page.getByRole('group', { name: 'Time scope filter' }).getByRole('button', { name: 'All Sessions' }).click();
      await deleteSessionInAnalysis(page, title);
      await switchMobileSection(page, 'My Students');
      await deleteStudent(page, stu);
    });
  });
});
