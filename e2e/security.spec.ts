import { expect, test } from '@playwright/test';

import { blockedByCsp } from './support/csp.ts';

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
