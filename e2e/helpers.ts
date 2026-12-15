/// <reference types="node" />
import { expect, Locator, Page } from '@playwright/test';

export const ADMIN_USERNAME = process.env.E2E_ADMIN_USERNAME || 'admin';
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'Lenguyen123?';

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Generates a valid short lowercase username matching `/^[a-z0-9][a-z0-9._-]{2,31}$/` (max 32 chars).
 */
export function uniqueId(prefix: string): string {
  const sanitized = prefix
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[^a-z0-9]+/, '');
  const head = sanitized.length > 0 ? sanitized : 'e2e';
  const suffix = `_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const maxHeadLen = Math.max(1, 32 - suffix.length);
  const combined = `${head.slice(0, maxHeadLen)}${suffix}`;
  return combined.length >= 3 ? combined.slice(0, 32) : `${combined}000`.slice(0, 32);
}

/**
 * Generates a unique human-readable label for test students and session titles.
 */
export function uniqueLabel(prefix: string): string {
  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  return `${prefix} ${stamp}`;
}

export async function gotoLogin(page: Page): Promise<void> {
  await page.goto('/');
  await expect(
    page
      .locator('#login-username')
      .or(
        page.getByRole('heading', {
          name: /staff accounts|my students|live session launcher|test results|analysis/i,
        }),
      )
      .first(),
  ).toBeVisible({ timeout: 25_000 });
}

export async function loginAs(page: Page, username: string, password: string): Promise<void> {
  const usernameInput = page.locator('#login-username');
  if (!(await usernameInput.isVisible().catch(() => false))) {
    await page.goto('/');
  }
  await expect(usernameInput).toBeVisible({ timeout: 20_000 });
  await usernameInput.fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^sign in$/i }).click();

  const heading = page.getByRole('heading', { name: /staff accounts|my students/i });
  const alert = page.getByRole('alert').first();
  await expect(heading.or(alert).first()).toBeVisible({ timeout: 35_000 });
  if (!(await heading.isVisible().catch(() => false)) && (await alert.isVisible().catch(() => false))) {
    const alertText = (await alert.innerText().catch(() => '')).trim();
    throw new Error(`Login failed for "${username}": ${alertText || 'Unexpected login alert.'}`);
  }
  await expect(heading).toBeVisible({ timeout: 5_000 });
}

export async function attemptLoginExpectError(
  page: Page,
  username: string,
  password: string,
): Promise<Locator> {
  const usernameInput = page.locator('#login-username');
  if (!(await usernameInput.isVisible().catch(() => false))) {
    await page.goto('/');
  }
  await expect(usernameInput).toBeVisible({ timeout: 20_000 });
  await usernameInput.fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  const alert = page.getByRole('alert').first();
  await expect(alert).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: /chunks scoring/i })).toBeVisible();
  return alert;
}

export async function signOutMobile(page: Page): Promise<void> {
  await page.getByRole('banner').locator('button[aria-haspopup="menu"]').click();
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible({ timeout: 5_000 });
  await menu.getByRole('menuitem', { name: 'Sign Out' }).click();
  await expect(page.getByRole('heading', { name: 'Chunks Scoring' })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('#login-username')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: /^sign in$/i })).toBeVisible({ timeout: 20_000 });
}

export async function switchMobileSection(
  page: Page,
  sectionName: 'Accounts' | 'My Students' | 'Live Session' | 'Test Results' | 'Analysis',
): Promise<void> {
  const sectionNav = page.getByRole('navigation', { name: 'Mobile section navigation' });
  await expect(sectionNav).toBeVisible({ timeout: 10_000 });
  await sectionNav.getByRole('button', { name: new RegExp(escapeRegex(sectionName), 'i') }).click();
}

export async function switchMobileWorkspace(
  page: Page,
  workspace: 'Admin' | 'Teacher',
): Promise<void> {
  const workspaceNav = page.getByRole('navigation', { name: 'Mobile workspace switcher' });
  await expect(workspaceNav).toBeVisible({ timeout: 10_000 });
  await workspaceNav.getByRole('button', { name: workspace, exact: true }).click();
  if (workspace === 'Admin') {
    await expect(page.getByRole('heading', { name: 'Staff Accounts' })).toBeVisible({ timeout: 15_000 });
  } else {
    await expect(
      page.getByRole('heading', { name: /my students|live session launcher|analysis/i }),
    ).toBeVisible({ timeout: 15_000 });
  }
}

export async function createTeacherAccount(
  page: Page,
  input: {
    name: string;
    username: string;
    password: string;
    role?: 'teacher' | 'admin';
  },
): Promise<void> {
  const createSection = page.locator('section', {
    has: page.getByRole('heading', { name: 'Create Account' }),
  });
  await expect(createSection).toBeVisible({ timeout: 15_000 });
  await createSection.getByLabel(/full name/i).fill(input.name);
  await createSection.getByLabel(/username/i).fill(input.username);
  await createSection.getByLabel(/password/i).fill(input.password);
  await createSection.getByLabel(/role/i).selectOption(input.role ?? 'teacher');
  await createSection.getByRole('button', { name: 'Create Account' }).click();

  const row = getAccountRow(page, input.username);
  await expect(row).toBeVisible({ timeout: 20_000 });
}

export function getAccountRow(page: Page, username: string): Locator {
  const normalized = username.normalize('NFKC').trim().toLowerCase();
  return page
    .locator('section', { has: page.getByRole('heading', { name: 'Staff Directory' }) })
    .locator('tbody tr')
    .filter({
      has: page.locator('td:nth-child(2)', {
        hasText: new RegExp(`^\\s*${escapeRegex(normalized)}\\s*$`, 'i'),
      }),
    });
}

export async function toggleAccountStatus(page: Page, username: string): Promise<'active' | 'inactive'> {
  const row = getAccountRow(page, username);
  await expect(row).toBeVisible({ timeout: 15_000 });
  const setInactiveBtn = row.getByRole('button', { name: 'Set Inactive' });
  const setActiveBtn = row.getByRole('button', { name: 'Set Active' });

  if (await setInactiveBtn.isVisible().catch(() => false)) {
    await setInactiveBtn.click();
    await expect(setActiveBtn).toBeVisible({ timeout: 20_000 });
    return 'inactive';
  }

  await expect(setActiveBtn).toBeVisible({ timeout: 10_000 });
  await setActiveBtn.click();
  await expect(setInactiveBtn).toBeVisible({ timeout: 20_000 });
  return 'active';
}

export async function ensureAccountInactive(page: Page, username: string): Promise<void> {
  const row = getAccountRow(page, username);
  if (!(await row.isVisible().catch(() => false))) return;
  const setInactiveBtn = row.getByRole('button', { name: 'Set Inactive' });
  if (await setInactiveBtn.isVisible().catch(() => false)) {
    await setInactiveBtn.click();
    await expect(row.getByRole('button', { name: 'Set Active' })).toBeVisible({ timeout: 20_000 });
  }
}

export async function deactivateAccountsAsAdmin(page: Page, usernames: string[]): Promise<void> {
  if (usernames.length === 0) return;
  try {
    const heading = page.getByRole('heading', { name: 'Staff Accounts' });
    let onAdminPage = await heading.isVisible().catch(() => false);
    if (onAdminPage) {
      for (const username of usernames) {
        const row = getAccountRow(page, username);
        if (await row.isVisible().catch(() => false)) {
          const isCurrentSession = await row
            .getByText('Current session', { exact: true })
            .isVisible()
            .catch(() => false);
          if (isCurrentSession) {
            onAdminPage = false;
            break;
          }
        }
      }
    }
    if (!onAdminPage) {
      if (await page.locator('.observe-root').isVisible().catch(() => false)) {
        const exitBtn = page.getByRole('button', { name: 'Exit live session' });
        if (await exitBtn.isVisible().catch(() => false)) {
          await exitBtn.click().catch(() => {});
        }
        if (await page.locator('.observe-root').isVisible().catch(() => false)) {
          await page.context().clearCookies();
          await page.evaluate(() => {
            window.localStorage.clear();
            window.sessionStorage.clear();
          });
          await page.goto('/');
        }
      }
      if (await page.getByRole('banner').locator('button[aria-haspopup="menu"]').isVisible().catch(() => false)) {
        await signOutMobile(page);
      } else if (!(await page.locator('#login-username').isVisible().catch(() => false))) {
        await page.context().clearCookies();
        await page.evaluate(() => {
          window.localStorage.clear();
          window.sessionStorage.clear();
        });
        await page.goto('/');
      }
      await loginAs(page, ADMIN_USERNAME, ADMIN_PASSWORD);
    }
    for (const username of usernames) {
      await ensureAccountInactive(page, username);
    }
  } catch {
    // Best-effort cleanup in afterEach/finally
  }
}

export async function resetAccountPassword(
  page: Page,
  username: string,
  newPassword: string,
): Promise<void> {
  const row = getAccountRow(page, username);
  await expect(row).toBeVisible({ timeout: 15_000 });
  const resetTrigger = row.getByRole('button', {
    name: /reset password|change password|reset pwd|password/i,
  });
  await resetTrigger.click();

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
    await dialog.getByLabel(/new password|password/i).first().fill(newPassword);
    await dialog.getByRole('button', { name: /save|update|reset|confirm/i }).first().click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
  } else if (await rowInput.first().isVisible().catch(() => false)) {
    await rowInput.first().fill(newPassword);
    await row.getByRole('button', { name: /save|update|confirm|apply|reset/i }).first().click();
    await expect(rowInput.first()).toBeHidden({ timeout: 20_000 });
  } else {
    await inlineSectionInput.first().fill(newPassword);
    await inlineSection.getByRole('button', { name: /save|update|confirm|apply|reset/i }).first().click();
  }
}

export function getStudentCard(page: Page, name: string): Locator {
  return page
    .locator('section', { has: page.getByRole('heading', { name: 'Student Roster', exact: true }) })
    .locator('> div > div')
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
}

export async function assertStudentMutationGuarded(card: Locator, studentName: string): Promise<void> {
  await expect(card).toBeVisible();
  await expect(card.getByRole('button', { name: 'Analysis' })).toBeEnabled();
  for (const btn of [
    card.getByRole('button', { name: 'Score Live' }),
    card.getByRole('button', { name: `Rename ${studentName}`, exact: true }),
    card.getByRole('button', { name: `Delete ${studentName}`, exact: true }),
  ]) {
    if ((await btn.count()) > 0) {
      await expect(btn).toBeDisabled();
    }
  }
}

export async function createStudent(page: Page, name: string): Promise<void> {
  await page.getByLabel('New student name').fill(name);
  await page.getByRole('button', { name: 'Add Student' }).click();
  await expect(getStudentCard(page, name)).toBeVisible({ timeout: 20_000 });
}

export async function renameStudent(page: Page, oldName: string, newName: string): Promise<void> {
  await page.getByRole('button', { name: `Rename ${oldName}`, exact: true }).click();
  const saveBtn = page.getByRole('button', { name: 'Save student name' });
  const renameInput = saveBtn.locator('..').locator('input[type="text"]');
  await expect(renameInput).toBeVisible({ timeout: 5_000 });
  await renameInput.fill(newName);
  await saveBtn.click();
  await expect(page.getByRole('button', { name: `Rename ${newName}`, exact: true })).toBeVisible({
    timeout: 20_000,
  });
}

export async function deleteStudent(page: Page, name: string): Promise<void> {
  const deleteBtn = page.getByRole('button', { name: `Delete ${name}`, exact: true });
  const confirmBtn = page.getByRole('button', { name: 'Confirm Delete', exact: true });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!(await confirmBtn.isVisible().catch(() => false))) {
      await deleteBtn.click();
    }
    try {
      await confirmBtn.click({ timeout: 5_000 });
      break;
    } catch (err) {
      if (attempt === 2 || !(await deleteBtn.isVisible().catch(() => false))) {
        throw err;
      }
    }
  }
  await expect(deleteBtn).toBeHidden({
    timeout: 20_000,
  });
}

export async function selectStudentsInLauncher(page: Page, studentNames: string[]): Promise<void> {
  const chooseSection = page.locator('section', {
    has: page.getByRole('heading', { name: 'Choose Students' }),
  });
  await expect(chooseSection).toBeVisible({ timeout: 10_000 });

  for (const name of studentNames) {
    await expect(
      chooseSection.locator('[role="button"]').filter({ hasText: name }).first(),
    ).toBeVisible({ timeout: 20_000 });
  }

  const startBtn = page.getByRole('button', { name: 'Start Live Observe' });
  const summaryEl = startBtn.locator('xpath=preceding-sibling::div[1]');
  const getSelectedNames = async (): Promise<string[]> => {
    const text = (await summaryEl.innerText()).trim();
    if (!text || text === 'Pick 1–2 students') return [];
    return text.split('+').map((s) => s.trim()).filter(Boolean);
  };

  for (const name of await getSelectedNames()) {
    if (!studentNames.includes(name)) {
      await chooseSection.locator('[role="button"]').filter({ hasText: name }).first().click();
      await expect(summaryEl).not.toContainText(name);
    }
  }

  const afterDeselect = await getSelectedNames();
  for (const name of studentNames) {
    if (!afterDeselect.includes(name)) {
      await chooseSection.locator('[role="button"]').filter({ hasText: name }).first().click();
      await expect(summaryEl).toContainText(name);
    }
  }

  for (const name of studentNames) {
    await expect(summaryEl).toContainText(name);
  }
  await expect(page.getByText(`${studentNames.length} / 2 selected`)).toBeVisible();
}

export async function launchLiveSession(
  page: Page,
  studentNames: string[],
  title?: string,
): Promise<void> {
  if (!(await page.getByRole('heading', { name: 'Live Session Launcher' }).isVisible().catch(() => false))) {
    await switchMobileSection(page, 'Live Session');
  }
  await expect(page.getByRole('heading', { name: 'Live Session Launcher' })).toBeVisible({
    timeout: 15_000,
  });
  await selectStudentsInLauncher(page, studentNames);
  if (title !== undefined) {
    await page.getByLabel(/Session Title/i).fill(title);
  }
  await page.getByRole('button', { name: 'Start Live Observe' }).click();
  await expect(page.locator('.observe-root')).toBeVisible({ timeout: 15_000 });
}

export async function scorePrimary(
  page: Page,
  studentName: string,
  color: 'Red' | 'Orange' | 'Green' | 'Purple',
): Promise<void> {
  const dock = page.getByLabel(`${studentName} primary scoring dock`);
  await expect(dock).toBeVisible({ timeout: 10_000 });
  const labelMap: Record<typeof color, string> = {
    Red: 'Red (0)',
    Orange: 'Orange (1)',
    Green: 'Green (2)',
    Purple: 'Purple (3)',
  };
  await dock.getByRole('button', { name: labelMap[color] }).click();
}

export async function scoreProbe(
  page: Page,
  studentName: string,
  action: 'Blue' | 'Indigo' | 'Yellow',
): Promise<void> {
  const dock = page.getByLabel(`${studentName} probe scoring dock`);
  await expect(dock).toBeVisible({ timeout: 10_000 });
  const labelMap: Record<typeof action, string> = {
    Blue: 'Blue Continue (C)',
    Indigo: 'Indigo Done (D)',
    Yellow: 'Yellow Fail (F)',
  };
  await dock.getByRole('button', { name: labelMap[action] }).click();
}

export async function saveSessionViaSummary(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish & Save' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByRole('heading', { name: 'Session Summary' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Finish & Save' }).click();
  await expect(page.getByRole('heading', { name: /^Analysis\s*·/i })).toBeVisible({ timeout: 25_000 });
}

export async function saveTestSessionViaSummary(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish & Save' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await expect(dialog.getByRole('heading', { name: 'Session Summary' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Finish & Save' }).click();
  await expect(page.getByRole('heading', { name: /^Test Results\s*·/i })).toBeVisible({ timeout: 25_000 });
}

export async function discardSessionViaSummary(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Finish & Save' }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByRole('button', { name: 'Discard & Exit' }).click();
  await expect(page.locator('.observe-root')).toBeHidden({ timeout: 15_000 });
}

export function getBySessionSummaryRow(page: Page, title: string): Locator {
  return page
    .locator('section', { has: page.getByRole('heading', { name: 'By-Session Summary' }) })
    .getByRole('row', { name: new RegExp(escapeRegex(title), 'i') });
}

export function getAttemptHistorySection(page: Page): Locator {
  return page.locator('section', { has: page.getByRole('heading', { name: 'Attempt History' }) });
}

export async function openAttemptHistory(page: Page): Promise<Locator> {
  const historyBtn = page.getByRole('button', { name: /^Attempt History/i });
  await expect(historyBtn).toBeVisible({ timeout: 15_000 });
  await historyBtn.click();
  const section = getAttemptHistorySection(page);
  await expect(section).toBeVisible({ timeout: 15_000 });
  return section;
}

export async function backToOverview(page: Page): Promise<void> {
  const backBtn = page.getByRole('button', { name: /Back to Overview/i });
  await expect(backBtn).toBeVisible({ timeout: 10_000 });
  await backBtn.click();
  await expect(getAttemptHistorySection(page)).toHaveCount(0);
  await expect(page.getByLabel('Key Performance Metrics')).toBeVisible({ timeout: 10_000 });
}

export const HIDDEN_ANALYSIS_METRICS = [
  'Dynamic ACN',
  'Awareness Recovery',
  'Focus Stability',
  'Clarification Rate',
  'Average Performance',
  'Purple Mastery',
] as const;

export async function assertHiddenMetricsAbsent(page: Page): Promise<void> {
  for (const label of HIDDEN_ANALYSIS_METRICS) {
    await expect(page.getByText(label, { exact: false })).toHaveCount(0);
  }
  await expect(page.getByRole('group', { name: 'Dynamic ACN preset' })).toHaveCount(0);
}

export async function deleteSessionInAnalysis(page: Page, title: string): Promise<void> {
  const row = getBySessionSummaryRow(page, title);
  await expect(row).toBeVisible({ timeout: 15_000 });
  await row.getByRole('button', { name: `Delete ${title}`, exact: true }).click();
  await row.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(row).toBeHidden({ timeout: 20_000 });
}

export function getKpiCard(page: Page, title: string): Locator {
  return page
    .getByLabel('Key Performance Metrics')
    .locator('> div')
    .filter({ has: page.getByText(title, { exact: true }) })
    .first();
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

export async function assertLiveBoardFitsViewport(page: Page): Promise<void> {
  const root = page.locator('.observe-root');
  await expect(root).toBeVisible({ timeout: 10_000 });
  const dims = await root.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(dims.scrollHeight).toBeLessThanOrEqual(dims.clientHeight);
  expect(dims.scrollWidth).toBeLessThanOrEqual(dims.clientWidth);
}
