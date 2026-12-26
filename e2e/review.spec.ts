import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { getBuild } from './support/api.ts';
import { publishMainBuild, publishNewStories, publishPrBuild } from './support/builds.ts';
import { mergeBaseSha, repoCheckout } from './support/cli.ts';
import { blockedByCsp } from './support/csp.ts';
import { checkRunsFor, signInNextAs } from './support/github.ts';

// The review flow of docs/engineering-standards.md section 3.3: builds published by the CLI,
// sign-in through the stubbed GitHub OAuth, the first main build as the baseline, then one changed
// story denied and approved on a PR build, with the check-run calls the stub received asserted
// after each decision.

const apiUrl = `http://127.0.0.1:${e2eConfig.port}`;

// The stub's "who signs in next" is one global, so the tests of this file run one after another
// (other files still run in parallel; they never sign in).
test.describe.configure({ mode: 'default' });

/**
 * Open a build page signed out, sign in through the stub, and land back on the build, which then
 * puts the filter it opened on in the address.
 */
async function signInOn(page: Page, buildPath: string): Promise<void> {
  await page.goto(buildPath);
  await page.getByRole('link', { name: 'Sign in with GitHub' }).click();
  await expect(page).toHaveURL(new RegExp(`${buildPath.replaceAll('/', '\\/')}(\\?filter=\\w+)?$`));
}

/** The first main build is what the library shows: its three stories, images included. */
async function expectLibraryOfThreeStories(page: Page): Promise<void> {
  const rail = page.getByRole('navigation', { name: 'App' });
  await rail.getByRole('link', { name: 'Library' }).click();
  await expect(page.locator('.story-card')).toHaveCount(3);
  await page.getByRole('link', { name: 'Fixture/Solid : Red' }).click();
  const capture = page.getByRole('img', { name: 'Fixture/Solid : Red' });
  await expect
    .poll(() => capture.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);

  // On a phone the story fits, and the tree is a drawer, open on the story.
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(capture).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole('button', { name: 'Stories' }).click();
  const drawer = page.getByRole('dialog', { name: 'Stories' });
  await expect(drawer.getByRole('link', { name: 'Red' })).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  if (wide) await page.setViewportSize(wide);
}

/** What only a real browser can show: the change is found in the pixels of the diff image. */
async function expectZoomToChange(page: Page): Promise<void> {
  const pane = page.locator('.viewer-pane');
  const width = async (): Promise<number> =>
    (await page.locator('.stage').last().boundingBox())?.width ?? 0;
  const fitted = await width();
  await page.keyboard.press('c');
  await expect(page.getByRole('button', { name: 'Go to change' })).toHaveText('1 of 1');
  for (let step = 0; step < 9; step += 1) await page.keyboard.press('+');
  await expect(pane).toHaveAttribute('data-zoom', '8');
  expect(await width()).toBeGreaterThan(fitted);

  // Ctrl and the wheel zoom the capture, not the page.
  await page.locator('.frame').last().hover();
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 20);
  await page.keyboard.up('Control');
  await expect(pane).toHaveAttribute('data-zoom', /^6\.5/);
  await page.keyboard.press('0');
  await expect(pane).toHaveAttribute('data-zoom', 'fit');
  expect(await width()).toBe(fitted);
}

/** Whether the middle of an element is what a click there would reach: nothing covers it. */
function isOnTop(element: Element): boolean {
  const { x, y, width, height } = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(x + width / 2, y + height / 2));
}

let dir: string;

/** Where the builds of a new project come from and go to; see support/builds.ts. */
const newProject = async () => ({
  apiUrl,
  repo: `e2e/review-${path.basename(dir)}`,
  dir,
  checkout: await repoCheckout(),
});

test.beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-e2e-review-'));
});

test.afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

test('a first build is the baseline, and a reviewer denies and approves a change to it', async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  const blocked = blockedByCsp(page);
  await signInNextAs(request, 'octocat');
  const published = await publishMainBuild(request, await newProject());
  const { repo, token, mainBuildId } = published;

  // There was nothing to compare the three stories with, so nobody has to review them.
  expect(await checkRunsFor(request, repo)).toMatchObject([
    {
      sha: await mergeBaseSha(),
      body: {
        context: 'targus/ios',
        state: 'success',
        description: 'First build: 3 stories are now the baseline',
      },
    },
  ]);

  await signInOn(page, `/builds/${mainBuildId}`);
  await expect(page.getByRole('banner')).toContainText('octocat');
  await expect(page.getByRole('status', { name: 'Build status' })).toHaveText('Accepted');

  await expectLibraryOfThreeStories(page);

  // The main build is the baseline of the PR build: one changed, two unchanged.
  const prBuildId = await publishPrBuild(published);
  const pr = await getBuild(request, token, prBuildId);
  expect(pr.build.baselineBuildId).toBe(mainBuildId);
  expect(pr.summary).toMatchObject({ status: 'pending', pendingCount: 1 });

  await page.goto(`/builds/${prBuildId}`);
  await expect(page.getByRole('status', { name: 'Build status' })).toHaveText('Pending review');
  // The primary action opens the first (here the only) unreviewed change.
  await page.getByRole('link', { name: 'Verify changes' }).click();
  await expect(page).toHaveURL(/\/snapshots\/[^?]+\?filter=unreviewed$/);
  await expect(page.getByRole('heading', { name: /Red/ })).toBeVisible();
  // Deny and Approve open only once every capture on screen has loaded in the browser.
  await expect(page.getByRole('img', { name: 'Baseline' })).toHaveClass(/is-loaded/);
  await expect(page.getByRole('img', { name: 'New' })).toHaveClass(/is-loaded/);
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
  await expectZoomToChange(page);

  await page.getByRole('button', { name: 'Deny' }).click();
  await expect(page.getByRole('status', { name: 'Review' })).toHaveText('Denied');
  expect((await checkRunsFor(request, repo)).at(-1)).toMatchObject({
    body: { state: 'failure' },
  });

  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByRole('status', { name: 'Review' })).toHaveText('Approved');
  expect((await checkRunsFor(request, repo)).at(-1)).toMatchObject({
    body: { state: 'success' },
  });
  expect((await getBuild(request, token, prBuildId)).summary.status).toBe('accepted');
  expect(blocked).toEqual([]);
});

/** Sign in on a build of three new stories and open its first one, in the All filter, ready to decide. */
async function openFirstStory(page: Page, request: APIRequestContext): Promise<void> {
  await signInNextAs(request, 'octocat');
  const buildId = await publishNewStories(request, await newProject());
  await signInOn(page, `/builds/${buildId}`);
  await page.goto(`/builds/${buildId}?filter=all`);
  await page.locator('.story-link').first().click();
  await expect(page).toHaveURL(/\/snapshots\/[^?]+\?filter=all$/);
  await expect(page.getByRole('button', { name: 'Approve' })).toBeEnabled();
}

const isReviewPost = (method: string, url: string): boolean =>
  method === 'POST' && /\/api\/snapshots\/[^/]+\/review$/.test(url);

test('holding a sends one approve', async ({ page, request }) => {
  test.setTimeout(120_000);
  await openFirstStory(page, request);
  let reviews = 0;
  page.on('request', (sent) => {
    if (isReviewPost(sent.method(), sent.url())) reviews += 1;
  });

  // Each further down of a held key is a repeat, as the browser sends while it is held.
  for (let press = 0; press < 5; press += 1) await page.keyboard.down('a');
  await page.keyboard.up('a');

  await expect(page.getByRole('status', { name: 'Review' })).toHaveText('Approved');
  expect(reviews).toBe(1);
});

test('a decision that fails after moving on is still listed', async ({ page, request }) => {
  test.setTimeout(120_000);
  await openFirstStory(page, request);
  const heading = page.getByRole('heading', { level: 1 });
  const story = await heading.textContent();
  let release = (): void => undefined;
  const moved = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => isReviewPost('POST', url.href),
    async (route) => {
      await moved;
      await route.fulfill({
        status: 500,
        json: { error: { code: 'internal', message: 'Database is busy' } },
      });
    },
  );

  await page.keyboard.press('a');
  await page.keyboard.press('j');
  await expect(heading).not.toHaveText(story ?? '');
  release();

  const failures = page.getByRole('alert', { name: 'Failed decisions' });
  await expect(failures).toContainText('Approve failed. Database is busy');
});

test('a phone reviews without scrolling sideways, with the decision in reach', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const fits = (): Promise<void> =>
    expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(390);

  await openFirstStory(page, request);
  await fits();
  await expect(page.getByRole('button', { name: '1 up' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Deny' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Approve' })).toBeInViewport({ ratio: 1 });
  expect((await page.locator('.stage').boundingBox())?.width).toBeGreaterThan(0);

  // What was just decided is said above the buttons, which the next story needs at once.
  const approve = page.getByRole('button', { name: 'Approve' });
  await approve.click();
  const said = await page.getByText(/^Approved /).boundingBox();
  const buttons = await approve.boundingBox();
  expect(said && said.y + said.height).toBeLessThan(buttons?.y ?? 0);

  // The sidebar is a drawer here, and following a link in it closes it.
  await page.getByRole('button', { name: 'Stories' }).click();
  await page.getByRole('dialog', { name: 'Stories' }).getByRole('link').last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('3 of 3')).toBeVisible();

  // On its side there is next to no height: the page scrolls, and the capture keeps its size.
  const capture = page.locator('.stage').first();
  const upright = await capture.boundingBox();
  await page.setViewportSize({ width: 750, height: 340 });
  await expect.poll(async () => (await capture.boundingBox())?.height).toBe(upright?.height);
  await page.setViewportSize({ width: 390, height: 844 });

  for (const name of ['Builds', 'Library', 'Projects']) {
    await page.getByRole('navigation', { name: 'App' }).getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await fits();
  }
});

test('the chosen theme is there before the app starts, and a dialog keeps focus', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: 'light' });
  await openFirstStory(page, request);
  const url = page.url();
  await page.getByRole('button', { name: /^Account/ }).click();
  await page.getByRole('menuitemradio', { name: 'Dark' }).click();
  await page.keyboard.press('Escape');

  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dialog).toBeVisible();
  for (let press = 0; press < 4; press += 1) {
    await page.keyboard.press('Tab');
    // On the dialog's one button, or on the browser's own bars; never on the page behind.
    const outside = await page.evaluate(
      () => document.activeElement?.closest('dialog, body')?.tagName === 'BODY',
    );
    if (outside) expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BODY');
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(page.url()).toBe(url);

  // Without the app's own script, the page shows what a visitor sees before it has run.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.reload();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(22, 24, 27)');
});

test('approve all accepts a pull request of a project without a baseline', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  await signInNextAs(request, 'octocat');
  const project = await newProject();
  await signInOn(page, `/builds/${await publishNewStories(request, project)}`);
  await expect(page.getByText('This build has no baseline')).toBeVisible();
  expect(await checkRunsFor(request, project.repo)).toMatchObject([
    {
      body: { state: 'pending', description: 'No baseline yet: 3 new stories awaiting review' },
    },
  ]);

  await page.getByRole('button', { name: /^Approve all/ }).click();
  await page.getByRole('button', { name: /^Confirm/ }).click();

  await expect(page.getByRole('status', { name: 'Build status' })).toHaveText('Accepted');
  expect((await checkRunsFor(request, project.repo)).at(-1)).toMatchObject({
    body: { state: 'success', description: 'All visual changes approved' },
  });
});

test('the keyboard keeps its place through every decision, in sight', async ({ page, request }) => {
  test.setTimeout(120_000);
  await signInNextAs(request, 'octocat');
  const buildId = await publishNewStories(request, await newProject());
  await signInOn(page, `/builds/${buildId}`);
  const focused = page.locator(':focus');

  // Low enough that the rows scroll under the two bars that stay on top.
  await page.setViewportSize({ width: 1280, height: 420 });
  await page.getByRole('link', { name: /Red/ }).first().focus();
  await page.keyboard.press('End');
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await focused.evaluate(isOnTop)).toBe(true);
  }

  await page.getByRole('button', { name: /^Approve .*Blue/ }).focus();
  await page.keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName(/^Approve /);
  await page.getByRole('button', { name: /^Approve all/ }).focus();
  await page.keyboard.press('Enter');
  await expect(focused).toHaveText(/^Confirm/);
  await page.keyboard.press('Escape');
  await expect(focused).toHaveText(/^Approve all/);

  await page.getByRole('link', { name: 'Verify changes' }).click();
  const approve = page.getByRole('button', { name: 'Approve' });
  await expect(approve).not.toHaveAttribute('aria-disabled', 'true');
  await approve.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^Approved /)).toBeVisible();
  await expect(approve).toBeFocused();
});

test('a GitHub user outside the org cannot review', async ({ page, request }) => {
  test.setTimeout(120_000);
  const buildId = await publishNewStories(request, await newProject());

  await signInNextAs(request, 'outsider');
  await signInOn(page, `/builds/${buildId}`);
  await signInNextAs(request, 'octocat');

  await expect(page.getByText(/not a member/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Approve all/ })).toHaveCount(0);
});
