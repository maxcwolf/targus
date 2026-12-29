import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { signInAsOctocat } from './support/api.ts';
import { publishMainBuild, publishPrBuild } from './support/builds.ts';
import { repoCheckout } from './support/cli.ts';
import { blockedByCsp } from './support/csp.ts';
import { expectNoSidewaysScroll } from './support/on-screen.ts';

// Comments in a real browser on the real Worker: what is written on one build of a pull request is
// still asked about on the next.

let dir: string;

test.beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-e2e-comments-'));
});

test.afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Presses `d`, and writes why while the denial is still being saved, on a slow connection. */
async function denyThenExplain(page: Page, reason: string): Promise<void> {
  const decisions: (string | null)[] = [];
  await page.route('**/api/snapshots/*/review', async (route) => {
    decisions.push(route.request().postData());
    await new Promise((resolve) => setTimeout(resolve, 600));
    await route.continue();
  });
  // No decision is taken before both images are on screen.
  await expect(page.getByRole('button', { name: 'Deny', exact: true })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('d');
  await page.keyboard.press('m');
  const box = page.getByRole('textbox', { name: 'New comment' });
  await expect(box).toBeFocused();
  // Letters that are shortcuts are only letters here, also when the answer arrives between two.
  await page.keyboard.type(reason, { delay: 40 });
  await expect(page.getByRole('status', { name: 'Review' })).toHaveText('Denied');
  await expect(box).toHaveValue(reason);
  await page.getByRole('button', { name: 'Add as the reason' }).click();
  await expect
    .poll(() => decisions.map((body) => JSON.parse(body ?? '') as unknown))
    .toEqual([{ decision: 'deny' }, { decision: 'deny', reason }]);
}

/** The capture that the comments are about is in sight above them, all of it. */
async function expectCaptureAbove(page: Page, drawer: Locator): Promise<void> {
  await expect
    .poll(async () => {
      const capture = await page.locator('.frame').first().boundingBox();
      const sheet = await drawer.boundingBox();
      return capture !== null && sheet !== null && capture.y + capture.height <= sheet.y;
    })
    .toBe(true);
}

/** Writes a reply in the sheet of a phone, after leaving one open: there is room for one box at a time. */
async function replyOnPhone(page: Page, drawer: Locator, text: string): Promise<void> {
  const reply = drawer.getByRole('button', { name: 'Reply' });
  const cancel = drawer.getByRole('button', { name: 'Cancel' });
  await reply.click();
  // The one box, with its buttons.
  await expect(drawer.getByRole('textbox')).toHaveCount(1);
  await expect(cancel).toBeInViewport({ ratio: 1 });
  // A reply that was left open does not keep the box for a new comment away the next time.
  await drawer.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Comments: 1 comment' }).click();
  await expect(drawer.getByRole('textbox', { name: 'New comment' })).toBeInViewport({ ratio: 1 });
  await cancel.click();
  await reply.click();
  await expect(drawer.getByRole('textbox')).toHaveCount(1);
  await page.keyboard.type(text);
  await page.keyboard.press('Control+Enter');
}

test('a reviewer denies with a reason, and resolves it on the next build from a phone', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const blocked = blockedByCsp(page);
  await signInAsOctocat(page.request);
  const published = await publishMainBuild(request, {
    apiUrl: `http://127.0.0.1:${e2eConfig.port}`,
    repo: `e2e/comments-${path.basename(dir)}`,
    dir,
    checkout: await repoCheckout(),
  });
  const first = await publishPrBuild(published);

  await page.goto(`/builds/${first}?filter=changes`);
  await page.locator('.story-link').click();
  await denyThenExplain(page, 'Bad red, see https://example.com/reds.');
  const panel = page.getByRole('complementary', { name: 'Comments' });
  await expect(panel.getByText('Reason for denial')).toBeVisible();
  await expect(panel.getByRole('link', { name: 'https://example.com/reds' })).toHaveAttribute(
    'href',
    'https://example.com/reds',
  );

  // The same story in the next build of the pull request, on a phone.
  const second = await publishPrBuild(published);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/builds/${second}`);
  await page.getByRole('button', { name: '1 Unresolved' }).click();
  await page.getByRole('link', { name: /^1 comment, 1 unresolved on/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Comments' });
  await expect(drawer).toBeVisible();
  await expectCaptureAbove(page, drawer);
  await expect(drawer.getByText('Carried over from build 2')).toBeVisible();
  await replyOnPhone(page, drawer, 'Fixed');
  await expect(drawer.getByText('Fixed', { exact: true })).toBeVisible();
  // It shows as resolved before it is stored, and a reload meanwhile would cut the request off.
  const stored = page.waitForResponse((response) => response.url().endsWith('/resolved'));
  await drawer.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(drawer.getByRole('button', { name: 'Open again' })).toBeVisible();
  await stored;
  await expectNoSidewaysScroll(page);

  // It is stored: the page says so when it is loaded again.
  await page.reload();
  await expect(drawer.getByRole('button', { name: 'Show 2 comments' })).toBeVisible();
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Comments: 2 comments' })).toBeVisible();
  expect(blocked).toEqual([]);
});
