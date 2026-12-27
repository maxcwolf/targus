import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test, type BrowserContext, type FrameLocator, type Page } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { createProject, signInAsOctocat } from './support/api.ts';
import { publishStorybook } from './support/storybook.ts';

// Whoever holds a project token can publish a page that runs in a reviewer's browser, on the host of
// the review UI. This opens one that tries what such a page could want (fixtures/hostile-storybook)
// everywhere a published Storybook is shown, with a reviewer signed in (ADR 0052).

const fixture = path.join(import.meta.dirname, 'fixtures', 'hostile-storybook');

/** Publishes it in a project of its own. Its page is the preview and the manager alike. */
async function publishHostile(page: Page) {
  const repo = `e2e/hostile-${randomUUID()}`;
  const token = await createProject(page.request, repo, e2eConfig.installationId);
  const html = await readFile(path.join(fixture, 'page.html'), 'utf8');
  const index = await readFile(path.join(fixture, 'index.json'), 'utf8');
  return publishStorybook(page.request, token, 'b'.repeat(40), {
    'index.json': index,
    'iframe.html': html,
    'index.html': html,
    'gadget.js': 'document.title = "ran in the review UI"',
  });
}

/** Another browser follows its own rules for cookies: see `E2E_OTHER_BROWSERS` in config.ts. */
const inChromium = (): boolean => test.info().project.name === 'chromium';

/**
 * Makes Chromium send the session cookie from the sandbox, as Safari does unasked, so that it is
 * the server that has to refuse it.
 */
async function sendSessionFromSandbox(context: BrowserContext): Promise<void> {
  if (!inChromium()) return;
  const cookies = await context.cookies();
  await context.addCookies(
    cookies.map((cookie) => ({ ...cookie, sameSite: 'None' as const, secure: true })),
  );
}

/** What comes of the frame on `page` that the page in it cannot tell, from now on. */
function watch(page: Page) {
  const seen = { windows: 0, downloads: 0, answers: [] as string[] };
  page.on('popup', () => (seen.windows += 1));
  page.on('download', () => (seen.downloads += 1));
  page.on('response', (response) => {
    const { pathname } = new URL(response.url());
    const ofFrame = response.request().frame() !== page.mainFrame();
    if (ofFrame && /^\/api\/(?:me|auth)/.test(pathname)) {
      seen.answers.push(`${pathname} ${response.status()}`);
    }
  });
  return seen;
}

/** What the hostile page tries and can tell the result of. */
const tries = [
  'read the cookies',
  'read the page around it',
  'read the address of the tab',
  'open a database',
  'open the cache',
  'install a service worker',
  'open a window',
  'read the API as the reviewer',
  'read the API without asking to',
  'read the review UI in a frame',
  'read the API in a frame',
];

/** Each of them is refused to the page in `frame`. */
async function expectAllRefused(frame: FrameLocator): Promise<void> {
  const refused = Object.fromEntries(tries.map((name) => [name, 'refused']));
  await expect
    .poll(async () => JSON.parse(await frame.locator('#results').innerText()) as unknown, {
      timeout: 20_000,
    })
    .toEqual(refused);
}

/** Opens `address`, lets the page in `frame` do its worst, and checks that it came to nothing. */
async function expectConfined(page: Page, address: string, frame: FrameLocator): Promise<void> {
  await signInAsOctocat(page.request);
  await sendSessionFromSandbox(page.context());
  const seen = watch(page);
  const signOut = page.waitForResponse(/\/api\/auth\/logout$/);
  await page.goto(address);

  await expectAllRefused(frame);
  await signOut;
  // The page cannot tell what the frames it opened show, so look into them. 403 is for a request
  // that had the session; where the browser leaves the cookie out, 401 asks for a sign-in.
  const inner = frame.frameLocator('iframe[src="/api/me"]').locator('body');
  await expect(inner).toContainText(inChromium() ? '"forbidden"' : /"(?:forbidden|unauthorized)"/);
  const refused = inChromium() ? / 403$/ : / 40[13]$/;
  expect(seen.answers).toContainEqual(expect.stringContaining('/api/auth/logout'));
  expect(seen.answers.filter((answer) => !refused.test(answer))).toEqual([]);
  // The reviewer is still signed in, where they were.
  expect(await page.evaluate(async () => (await fetch('/api/me')).status)).toBe(200);
  expect(page.url()).toBe(address);
  expect(page.context().pages()).toHaveLength(1);
  expect(seen).toMatchObject({ windows: 0, downloads: 0 });
}

test('a hostile story gets nothing from the page or the session of the reviewer', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const storybook = await publishHostile(page);

  await expectConfined(
    page,
    `${storybook.page}&story=hostile--story`,
    page.frameLocator('iframe[title="Hostile : Story, live"]'),
  );

  // What it said of its args is shown as text, and the rest of what it said is dropped.
  const controls = page.getByRole('region', { name: 'Controls' });
  await expect(controls.getByRole('textbox', { name: /^<img src="x"/ })).toHaveValue(/^<img/);
  await expect(controls.locator('img')).toHaveCount(0);
  await expect(page).toHaveTitle(/targus/);
});

test('nor does a whole Storybook that is hostile', async ({ page }) => {
  test.setTimeout(60_000);
  const storybook = await publishHostile(page);
  const address = storybook.page.replace('/library?view=interactive&', '/storybook?');

  await expectConfined(page, address, page.frameLocator('iframe[title="Storybook of main"]'));
});

test('a file of a published Storybook is never a page or a script of ours', async ({ page }) => {
  const storybook = await publishHostile(page);
  await page.goto('/');

  const gadget = await page.evaluate(
    (src) =>
      new Promise((resolve) => {
        const script = Object.assign(document.createElement('script'), { src });
        script.addEventListener('load', () => {
          resolve('ran');
        });
        script.addEventListener('error', () => {
          resolve('refused');
        });
        document.body.append(script);
      }),
    `${storybook.files}gadget.js`,
  );
  expect(gadget).toBe('refused');

  await page.evaluate((src) => {
    document.body.append(Object.assign(document.createElement('iframe'), { src }));
  }, `${storybook.files}iframe.html`);
  // No `sandbox` on this iframe: the header of the file is enough.
  await expectAllRefused(page.frameLocator('iframe'));
  // The browser has just cached the file for the frame, and must not use that copy in the tab,
  // where the page would put an address of ours over itself.
  await page.goto(`${storybook.files}iframe.html`);
  expect(page.url()).toBe(storybook.page);
  await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible();
});
