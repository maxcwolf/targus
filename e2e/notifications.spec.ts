import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { approveAll, signInAsOctocat } from './support/api.ts';
import { publishMainBuild, publishPrBuild } from './support/builds.ts';
import { repoCheckout } from './support/cli.ts';
import { blockedByCsp } from './support/csp.ts';
import { commentsOn } from './support/github.ts';

// What targus tells others, against a real Worker: the one comment on a pull request, and a webhook
// whose receiver is not there. No message leaves this machine: the comment goes to the GitHub stub,
// and `.invalid` is a name that never resolves.

const apiUrl = `http://127.0.0.1:${e2eConfig.port}`;

let dir: string;

test.beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-e2e-notifications-'));
});

test.afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function openSettings(page: Page, repo: string) {
  await page.goto('/');
  await page.getByRole('link', { name: repo }).click();
  await page
    .getByRole('navigation', { name: 'App' })
    .getByRole('link', { name: 'Settings' })
    .click();
  return page.getByRole('region', { name: 'Notifications' });
}

test('a pull request gets one comment, which follows the builds of both targets', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(180_000);
  const repo = `e2e/${path.basename(dir)}`;
  const published = await publishMainBuild(request, {
    ...{ apiUrl, repo, dir },
    checkout: await repoCheckout(),
  });
  await signInAsOctocat(context.request);
  const notifications = await openSettings(page, repo);
  await notifications.getByRole('switch', { name: 'Comment on pull requests' }).click();
  await expect(notifications.getByText('keeps that one comment up to date')).toBeVisible();
  await page.reload();
  await expect(notifications.getByRole('switch')).toBeChecked();

  const builds = [await publishPrBuild(published), await publishPrBuild(published, 'dark')];
  const body = async () => (await commentsOn(request, repo)).map((comment) => comment.body);
  await expect.poll(body).toEqual([expect.stringContaining('visual changes need review')]);
  await expect.poll(body).toEqual([expect.stringContaining('iOS (dark)')]);
  for (const id of builds) expect((await body())[0]).toContain(`${apiUrl}/builds/${id}`);

  for (const id of builds) await approveAll(context.request, apiUrl, id);

  await expect.poll(body).toEqual([expect.stringContaining('visual changes are approved')]);
  expect(await commentsOn(request, repo)).toMatchObject([{ prNumber: 7 }]);
});

test('a webhook shows its secret once, and why a message did not arrive', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(120_000);
  const repo = `e2e/${path.basename(dir)}`;
  await publishMainBuild(request, { ...{ apiUrl, repo, dir }, checkout: await repoCheckout() });
  await signInAsOctocat(context.request);
  const blocked = blockedByCsp(page);
  const notifications = await openSettings(page, repo);

  await notifications.getByRole('button', { name: 'Add webhook' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a webhook' });
  await expect(dialog.getByRole('textbox', { name: 'URL' })).toBeFocused();
  await page.keyboard.type('http://hook.example.invalid/');
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('The address must start with https://.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'URL' }).fill('https://hook.example.invalid/targus');
  await page.keyboard.press('Enter');

  const secret = await notifications.getByLabel('Signing secret', { exact: true }).innerText();
  expect(secret).toMatch(/^whsec_/);
  await notifications.getByRole('button', { name: 'Send test' }).click();
  await expect(notifications.getByRole('status').getByText('could not be reached')).toBeVisible();
  await notifications.getByRole('button', { name: 'I have stored it' }).click();

  await page.reload();
  await expect(notifications.getByRole('listitem')).toContainText(
    'The server could not be reached.',
  );
  await expect(page.getByText(secret)).toHaveCount(0);
  expect(blocked).toEqual([]);
});
