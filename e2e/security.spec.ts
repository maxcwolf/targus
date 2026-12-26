import { expect, test } from '@playwright/test';

import { createProject } from './support/api.ts';
import { blockedByCsp } from './support/csp.ts';
import { publishStorybook } from './support/storybook.ts';

// The headers of the static assets (apps/web/public/_headers) are Cloudflare's to send, so only a
// real local Worker shows that they arrive and that the app runs under them (ADR 0053).

test('every page of the review UI is served with the security headers', async ({ request }) => {
  for (const path of ['/', '/builds/any-build']) {
    const headers = (await request.get(path)).headers();
    expect(headers['content-security-policy']).toContain("default-src 'self'");
    expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['strict-transport-security']).toContain('max-age=');
  }
  const api = (await request.get('/api/health')).headers();
  expect(api['cache-control']).toBe('no-store');
  // The page's policy is not the API's: an answer that is framed one day has its own.
  expect(api['x-frame-options']).toBeUndefined();
});

test('the page shows at once on a network that never answers for the web font', async ({
  page,
}) => {
  // No answer at all, as behind a company firewall, rather than a quick refusal.
  await page.route('https://fonts.googleapis.com/**', () => undefined);

  // `load` waits for the font too; what counts is what a visitor sees meanwhile.
  await page.goto('/', { waitUntil: 'commit' });

  await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible();
});

test('a sign-in cancelled on GitHub ends on a page that says so', async ({ page }) => {
  const blocked = blockedByCsp(page);

  await page.goto('/api/auth/github/callback?error=access_denied');

  await expect(page).toHaveURL(/\/\?signin=cancelled$/);
  await expect(page.getByRole('alert')).toContainText('cancelled on GitHub');
  await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toHaveAttribute(
    'href',
    '/api/auth/github?returnTo=%2F',
  );
  expect(blocked).toEqual([]);
});

test('a published Storybook runs in a frame, and never as a page or a script of ours', async ({
  page,
}) => {
  const token = await createProject(page.request, 'e2e/storybook-frame-only', 42);
  const storybook = await publishStorybook(page.request, token, 'a'.repeat(40), {
    'index.json': '{"v":5,"entries":{}}',
    // What a hostile page would do in a tab: put an address of ours over a page of its own.
    'iframe.html': `<!doctype html><title>x</title><p>framed</p>
      <script>history.replaceState(null, '', '/projects/fake')</script>`,
    'gadget.js': 'document.title = "ran in the review UI"',
  });
  await page.goto('/');

  await page.evaluate((src) => {
    document.body.append(Object.assign(document.createElement('iframe'), { src }));
  }, `${storybook.files}iframe.html`);
  await expect(page.frameLocator('iframe').getByText('framed')).toBeVisible();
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

  // The browser has just cached the file for the frame, and must not use that copy here.
  await page.goto(`${storybook.files}iframe.html`);
  expect(page.url()).toBe(storybook.page);
  await expect(page.getByRole('link', { name: 'Sign in with GitHub' })).toBeVisible();
});
