import { expect, Page, Route, test } from '@playwright/test';
import {
  assertLiveBoardFitsViewport,
  assertNoHorizontalOverflow,
  discardSessionViaSummary,
  launchLiveSession,
  loginAs,
  scorePrimary,
  scoreProbe,
} from './helpers';

const SUPABASE_ORIGIN = 'https://example.supabase.co';
const TEACHER_ID = '11111111-1111-4111-8111-111111111111';
const STUDENT_ALPHA = {
  id: '22222222-2222-4222-8222-222222222221',
  teacher_id: TEACHER_ID,
  name: 'Alice Chen',
  created_at: '2026-01-01T00:00:00.000Z',
};
const STUDENT_BETA = {
  id: '22222222-2222-4222-8222-222222222222',
  teacher_id: TEACHER_ID,
  name: 'Ben Park',
  created_at: '2026-01-01T00:01:00.000Z',
};

function createMockJwt(userId: string): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    aud: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 7200,
    iat: Math.floor(Date.now() / 1000),
    sub: userId,
    role: 'authenticated',
    email: 'teacher1@chunks.local',
  });
  return `${header}.${payload}.mock-signature`;
}

type RouteMode = 'ok' | 'fail-500' | 'abort';

interface MockSupabaseController {
  setSessionsWriteMode: (mode: RouteMode) => void;
  setAttemptsWriteMode: (mode: RouteMode) => void;
  setDeleteDelayMs: (ms: number) => void;
  getAttemptPostCount: () => number;
  getAttemptDeleteCount: () => number;
  getSessionDeleteCount: () => number;
}

async function setupMockSupabase(page: Page): Promise<MockSupabaseController> {
  let sessionsWriteMode: RouteMode = 'ok';
  let attemptsWriteMode: RouteMode = 'ok';
  let deleteDelayMs = 0;
  let attemptPostCount = 0;
  let attemptDeleteCount = 0;
  let sessionDeleteCount = 0;

  const accessToken = createMockJwt(TEACHER_ID);
  const teacherProfile = {
    id: TEACHER_ID,
    username: 'teacher1',
    name: 'Ms. Rivera',
    role: 'teacher',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const fulfillWrite = async (route: Route, mode: RouteMode) => {
    if (mode === 'abort') {
      await route.abort('failed');
      return;
    }
    if (mode === 'fail-500') {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'XX000',
          message: 'Simulated database write error',
        }),
      });
      return;
    }
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  };

  await page.route(`${SUPABASE_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method().toUpperCase();
    const pathname = url.pathname;

    if (pathname === '/functions/v1/username-login' && method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          session: {
            accessToken,
            refreshToken: 'mock-refresh-token',
          },
          profile: teacherProfile,
        }),
      });
      return;
    }

    if (pathname === '/auth/v1/user' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: TEACHER_ID,
          aud: 'authenticated',
          role: 'authenticated',
          email: 'teacher1@chunks.local',
        }),
      });
      return;
    }

    if (pathname === '/auth/v1/token' && method === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          access_token: accessToken,
          refresh_token: 'mock-refresh-token',
          token_type: 'bearer',
          expires_in: 7200,
          user: {
            id: TEACHER_ID,
            aud: 'authenticated',
            role: 'authenticated',
          },
        }),
      });
      return;
    }

    if (pathname === '/rest/v1/profiles' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: teacherProfile.id,
          username: teacherProfile.username,
          display_name: teacherProfile.name,
          role: teacherProfile.role,
          status: teacherProfile.status,
          created_at: teacherProfile.createdAt,
        }),
      });
      return;
    }

    if (pathname === '/rest/v1/students' && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([STUDENT_ALPHA, STUDENT_BETA]),
      });
      return;
    }

    if (pathname === '/rest/v1/scoring_sessions') {
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
      if (method === 'POST' || method === 'PATCH') {
        await fulfillWrite(route, sessionsWriteMode);
        return;
      }
      if (method === 'DELETE') {
        sessionDeleteCount += 1;
        if (deleteDelayMs > 0) {
          await new Promise((r) => setTimeout(r, deleteDelayMs));
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
    }

    if (pathname === '/rest/v1/scoring_attempts') {
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
      if (method === 'POST' || method === 'PATCH') {
        attemptPostCount += 1;
        await fulfillWrite(route, attemptsWriteMode);
        return;
      }
      if (method === 'DELETE') {
        attemptDeleteCount += 1;
        if (deleteDelayMs > 0) {
          await new Promise((r) => setTimeout(r, deleteDelayMs));
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([]),
        });
        return;
      }
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });

  return {
    setSessionsWriteMode: (mode) => {
      sessionsWriteMode = mode;
    },
    setAttemptsWriteMode: (mode) => {
      attemptsWriteMode = mode;
    },
    setDeleteDelayMs: (ms) => {
      deleteDelayMs = ms;
    },
    getAttemptPostCount: () => attemptPostCount,
    getAttemptDeleteCount: () => attemptDeleteCount,
    getSessionDeleteCount: () => sessionDeleteCount,
  };
}

test.describe('Live Probe Dock Feedback, Recovery & R2 Effects (Mocked Supabase)', () => {
  test('Saved feedback: Primary and Probe hits show data-save-state="saved" and exact status messages', async ({
    page,
  }) => {
    await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 1 — Saved Feedback');

    const statusPill = page.getByTestId(`save-status-${STUDENT_ALPHA.id}`);
    await expect(statusPill).toHaveAttribute('data-save-state', 'idle');
    await expect(statusPill).toContainText('Ready');

    // Q1: Primary Purple (3)
    await scorePrimary(page, STUDENT_ALPHA.name, 'Purple');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q1 Purple');

    // Q2: Probe flow Green (2) -> Blue Continue (C) -> Indigo Done (D)
    await scorePrimary(page, STUDENT_ALPHA.name, 'Green');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q2 Probe n=1');

    await scoreProbe(page, STUDENT_ALPHA.name, 'Blue');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q2 Probe n=2');

    await scoreProbe(page, STUDENT_ALPHA.name, 'Indigo');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q2 Indigo');

    // Q3: Probe fail Green (2) -> Yellow Fail (F)
    await scorePrimary(page, STUDENT_ALPHA.name, 'Green');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q3 Probe n=1');

    await scoreProbe(page, STUDENT_ALPHA.name, 'Yellow');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q3 Yellow');
  });

  test('Not-saved feedback + Recovery: HTTP 500 preserves Q1 unsaved indicator across Q2 save and recovers on Retry', async ({
    page,
  }) => {
    const mock = await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 2 — HTTP 500 Recovery');

    const statusPill = page.getByTestId(`save-status-${STUDENT_ALPHA.id}`);
    const retryBtn = page.getByTestId(`retry-save-${STUDENT_ALPHA.id}`);
    const primaryDock = page
      .getByTestId(`student-card-${STUDENT_ALPHA.id}`)
      .locator('.observe-dock-colors');

    // Fail Q1 on scoring_attempts HTTP 500
    mock.setAttemptsWriteMode('fail-500');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Purple');

    await expect(statusPill).toHaveAttribute('data-save-state', 'not-saved');
    await expect(statusPill).toContainText('Not saved');
    await expect(retryBtn).toBeVisible();
    await expect(primaryDock).toHaveAttribute('data-dock-save-state', 'not-saved');
    await expect(primaryDock).toHaveAttribute('data-dock-color', 'purple');
    await expect(primaryDock).toHaveClass(/observe-dock-chosen/);

    // Restore 200 for Q2 — unsaved Q1 must remain surfaced!
    mock.setAttemptsWriteMode('ok');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Orange');

    await expect(statusPill).toHaveAttribute('data-save-state', 'not-saved');
    await expect(statusPill).toContainText('Saved Q2 · 1 unsaved');
    await expect(retryBtn).toBeVisible();
    await expect(primaryDock).toHaveAttribute('data-dock-save-state', 'not-saved');
    await expect(primaryDock).toHaveAttribute('data-dock-color', 'orange');

    // Retry while 200 recovers Q1 and flips pill back to saved
    await retryBtn.click();
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q1 Purple');
    await expect(retryBtn).toHaveCount(0);
    await expect(primaryDock).toHaveAttribute('data-dock-save-state', 'saved');
    await expect(primaryDock).toHaveClass(/observe-dock-chosen/);
  });

  test('Not-saved feedback + Recovery: HTTP 500 on scoring_sessions also shows Not saved and recovers on Retry', async ({
    page,
  }) => {
    const mock = await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 3 — Session 500');

    const statusPill = page.getByTestId(`save-status-${STUDENT_ALPHA.id}`);
    const retryBtn = page.getByTestId(`retry-save-${STUDENT_ALPHA.id}`);

    mock.setSessionsWriteMode('fail-500');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Red');
    await expect(statusPill).toHaveAttribute('data-save-state', 'not-saved');
    await expect(statusPill).toContainText('Not saved');
    await expect(retryBtn).toBeVisible();

    mock.setSessionsWriteMode('ok');
    await retryBtn.click();
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q1 Red');
    await expect(retryBtn).toHaveCount(0);
  });

  test('Not-saved feedback + Recovery: Offline mode shows "Not saved · Offline" and recovers on online Retry', async ({
    page,
    context,
  }) => {
    await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 4 — Offline Recovery');

    const statusPill = page.getByTestId(`save-status-${STUDENT_ALPHA.id}`);
    const retryBtn = page.getByTestId(`retry-save-${STUDENT_ALPHA.id}`);

    await context.setOffline(true);
    try {
      await scorePrimary(page, STUDENT_ALPHA.name, 'Orange');
      await expect(statusPill).toHaveAttribute('data-save-state', 'not-saved');
      await expect(statusPill).toContainText('Not saved · Offline');
      await expect(retryBtn).toBeVisible();
    } finally {
      await context.setOffline(false);
    }

    await retryBtn.click();
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');
    await expect(statusPill).toContainText('Saved · Q1 Orange');
    await expect(retryBtn).toHaveCount(0);
  });

  test('Esc cancellation & async discard: Green -> Escape cancels probe cleanly and Exit / Discard & Exit complete without hanging', async ({
    page,
  }) => {
    const mock = await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 5 — Esc & Discard');

    const card = page.getByTestId(`student-card-${STUDENT_ALPHA.id}`);
    const statusPill = page.getByTestId(`save-status-${STUDENT_ALPHA.id}`);

    // Open probe on Q1 then cancel with Escape
    await scorePrimary(page, STUDENT_ALPHA.name, 'Green');
    await expect(card).toHaveAttribute('data-dock-mode', 'probe');
    await expect(statusPill).toHaveAttribute('data-save-state', 'saved');

    mock.setDeleteDelayMs(120);
    await page.keyboard.press('Escape');

    await expect(card).toHaveAttribute('data-dock-mode', 'primary');
    await expect(page.getByRole('button', { name: /^Q1\/1$/ })).toBeVisible();
    await expect(statusPill).toHaveAttribute('data-save-state', 'not-saved');
    await expect(statusPill).toContainText('Cancelled · Q1 not saved');
    await expect(page.getByTestId(`retry-save-${STUDENT_ALPHA.id}`)).toHaveCount(0);
    await expect.poll(() => mock.getAttemptDeleteCount()).toBe(1);

    // Direct Exit live session when attempts are empty still cleans up dirty live session async without hanging
    await page.getByRole('button', { name: 'Exit live session' }).click();
    await expect(page.locator('.observe-root')).toBeHidden({ timeout: 10_000 });
    await expect.poll(() => mock.getSessionDeleteCount()).toBe(1);

    // Launch again, score Q1, then Discard & Exit via Session Summary modal
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 6 — Summary Discard');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Purple');
    await expect(page.getByTestId(`save-status-${STUDENT_ALPHA.id}`)).toHaveAttribute(
      'data-save-state',
      'saved',
    );
    await discardSessionViaSummary(page);
    await expect.poll(() => mock.getSessionDeleteCount()).toBe(2);
  });

  test('R2 Interactive effects: hitSeq, lastHitColor, dock-mode transitions, probe-trail dots, and chosen dock border color', async ({
    page,
  }) => {
    await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 7 — R2 Effects');

    const card = page.getByTestId(`student-card-${STUDENT_ALPHA.id}`);
    const primaryDock = card.locator('.observe-dock-colors');
    const probeDock = card.locator('.observe-dock-probe');
    const probeTrail = page.getByTestId(`probe-trail-${STUDENT_ALPHA.id}`);
    const streakBadge = page.getByTestId(`streak-badge-${STUDENT_ALPHA.id}`);

    // Initial state: dock border defaults to black with no chosen color
    await expect(card).toHaveAttribute('data-dock-mode', 'primary');
    await expect(card).toHaveAttribute('data-hit-seq', '0');
    await expect(card).toHaveAttribute('data-last-hit-color', '');
    await expect(primaryDock).toHaveAttribute('data-dock-save-state', 'idle');
    await expect(primaryDock).toHaveAttribute('data-dock-lit', '');
    await expect(primaryDock).toHaveAttribute('data-dock-color', '');
    await expect(primaryDock).toHaveClass(/border-black/);
    await expect(probeTrail).toHaveCount(0);
    await expect(streakBadge).toHaveCount(0);

    // Q1: Green -> Blue -> Indigo
    await scorePrimary(page, STUDENT_ALPHA.name, 'Green');
    await expect(card).toHaveAttribute('data-dock-mode', 'probe');
    await expect(card).toHaveAttribute('data-hit-seq', '1');
    await expect(card).toHaveAttribute('data-last-hit-color', 'green');
    await expect(probeDock).toHaveAttribute('data-dock-lit', 'green');
    await expect(probeDock).toHaveAttribute('data-dock-color', 'green');
    await expect(probeDock).toHaveClass(/observe-dock-chosen/);
    await expect(probeDock.locator('.dock-housing-glow')).toBeVisible();
    await expect(probeDock).toHaveAttribute('data-dock-save-state', 'saved');
    await expect(probeTrail).toBeVisible();
    await expect(probeTrail).toHaveAttribute('data-step-count', '1');
    await expect(probeTrail.locator('[data-step-color]')).toHaveCount(1);
    await expect(card.getByText('CHUNKS NUMBER')).toBeVisible();
    await expect(streakBadge).toHaveCount(0);

    await scoreProbe(page, STUDENT_ALPHA.name, 'Blue');
    await expect(card).toHaveAttribute('data-dock-mode', 'probe');
    await expect(card).toHaveAttribute('data-hit-seq', '2');
    await expect(card).toHaveAttribute('data-last-hit-color', 'blue');
    await expect(probeDock).toHaveAttribute('data-dock-lit', 'blue');
    await expect(probeDock).toHaveAttribute('data-dock-color', 'blue');
    await expect(probeTrail).toHaveAttribute('data-step-count', '2');
    await expect(probeTrail.locator('[data-step-color]')).toHaveCount(2);
    await expect(streakBadge).toHaveCount(0);

    await scoreProbe(page, STUDENT_ALPHA.name, 'Indigo');
    await expect(card).toHaveAttribute('data-dock-mode', 'primary');
    await expect(card).toHaveAttribute('data-hit-seq', '3');
    await expect(card).toHaveAttribute('data-last-hit-color', 'indigo');
    await expect(primaryDock).toHaveAttribute('data-dock-lit', 'indigo');
    await expect(primaryDock).toHaveAttribute('data-dock-color', 'indigo');
    await expect(primaryDock).toHaveClass(/observe-dock-chosen/);
    await expect(primaryDock.locator('.dock-housing-glow')).toBeVisible();
    await expect(primaryDock).toHaveAttribute('data-dock-save-state', 'saved');
    await expect(probeTrail).toHaveCount(0);
    await expect(streakBadge).toHaveCount(0);

    // Q2: Purple updates dock border color to purple; streak badge stays removed
    await scorePrimary(page, STUDENT_ALPHA.name, 'Purple');
    await expect(card).toHaveAttribute('data-hit-seq', '4');
    await expect(card).toHaveAttribute('data-last-hit-color', 'purple');
    await expect(primaryDock).toHaveAttribute('data-dock-color', 'purple');
    await expect(streakBadge).toHaveCount(0);

    // Q3: Green -> Indigo -> Red updates dock border color to red
    await scorePrimary(page, STUDENT_ALPHA.name, 'Green');
    await expect(card).toHaveAttribute('data-dock-mode', 'probe');
    await expect(probeDock).toHaveAttribute('data-dock-color', 'green');
    await expect(streakBadge).toHaveCount(0);

    await scoreProbe(page, STUDENT_ALPHA.name, 'Indigo');
    await expect(card).toHaveAttribute('data-dock-mode', 'primary');
    await expect(primaryDock).toHaveAttribute('data-dock-color', 'indigo');
    await expect(streakBadge).toHaveCount(0);

    await scorePrimary(page, STUDENT_ALPHA.name, 'Red');
    await expect(card).toHaveAttribute('data-hit-seq', '7');
    await expect(card).toHaveAttribute('data-last-hit-color', 'red');
    await expect(primaryDock).toHaveAttribute('data-dock-color', 'red');
    await expect(streakBadge).toHaveCount(0);
  });

  test('Mobile 390x844 layout fit: 1-student board fits viewport with not-saved + Retry + probe-trail simultaneously visible', async ({
    page,
  }) => {
    const mock = await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(page, [STUDENT_ALPHA.name], 'Day 8 — 1-Student Fit');

    // Fail Q1 Red first so Retry button + not-saved state remain active
    mock.setAttemptsWriteMode('fail-500');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Red');
    await expect(page.getByTestId(`save-status-${STUDENT_ALPHA.id}`)).toHaveAttribute(
      'data-save-state',
      'not-saved',
    );
    await expect(page.getByTestId(`retry-save-${STUDENT_ALPHA.id}`)).toBeVisible();

    // Score Q2 & Q3 Purple while Q1 remains unsaved
    mock.setAttemptsWriteMode('ok');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Purple');
    await scorePrimary(page, STUDENT_ALPHA.name, 'Purple');
    await expect(page.getByTestId(`streak-badge-${STUDENT_ALPHA.id}`)).toHaveCount(0);

    // Open Q4 Green -> Blue so probe-trail + CHUNKS NUMBER are visible alongside Retry
    await scorePrimary(page, STUDENT_ALPHA.name, 'Green');
    await scoreProbe(page, STUDENT_ALPHA.name, 'Blue');

    await expect(page.getByTestId(`save-status-${STUDENT_ALPHA.id}`)).toHaveAttribute(
      'data-save-state',
      'not-saved',
    );
    await expect(page.getByTestId(`retry-save-${STUDENT_ALPHA.id}`)).toBeVisible();
    await expect(page.getByTestId(`streak-badge-${STUDENT_ALPHA.id}`)).toHaveCount(0);
    await expect(page.getByTestId(`probe-trail-${STUDENT_ALPHA.id}`)).toBeVisible();

    await assertLiveBoardFitsViewport(page);
    await assertNoHorizontalOverflow(page);
  });

  test('Mobile 390x844 layout fit: 2-student split-screen fits viewport with not-saved + Retry + probe-trail visible on both cards', async ({
    page,
  }) => {
    const mock = await setupMockSupabase(page);
    await loginAs(page, 'teacher1', 'TeachPass123!');
    await launchLiveSession(
      page,
      [STUDENT_ALPHA.name, STUDENT_BETA.name],
      'Day 9 — Split-Screen Fit',
    );

    for (const student of [STUDENT_ALPHA, STUDENT_BETA]) {
      // Q1 fails -> not-saved + Retry remains active
      mock.setAttemptsWriteMode('fail-500');
      await scorePrimary(page, student.name, 'Red');
      await expect(page.getByTestId(`retry-save-${student.id}`)).toBeVisible();

      // Q2 & Q3 Purple while Q1 remains unsaved
      mock.setAttemptsWriteMode('ok');
      await scorePrimary(page, student.name, 'Purple');
      await scorePrimary(page, student.name, 'Purple');
      await expect(page.getByTestId(`streak-badge-${student.id}`)).toHaveCount(0);

      // Q4 opens probe -> probe-trail + CHUNKS NUMBER visible alongside not-saved + Retry
      await scorePrimary(page, student.name, 'Green');
      await scoreProbe(page, student.name, 'Blue');

      await expect(page.getByTestId(`save-status-${student.id}`)).toHaveAttribute(
        'data-save-state',
        'not-saved',
      );
      await expect(page.getByTestId(`retry-save-${student.id}`)).toBeVisible();
      await expect(page.getByTestId(`streak-badge-${student.id}`)).toHaveCount(0);
      await expect(page.getByTestId(`probe-trail-${student.id}`)).toBeVisible();
    }

    await assertLiveBoardFitsViewport(page);
    await assertNoHorizontalOverflow(page);
  });
});
