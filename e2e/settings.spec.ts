import { randomUUID } from 'node:crypto';

import { expect, test, type APIRequestContext } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { createProject, signInAsOctocat } from './support/api.ts';
import { blockedByCsp } from './support/csp.ts';

// The project settings page against a real Worker: what it saves, that a token it makes works and
// one it revokes does not, and that a deleted project is gone.

/** What CI gets for `token` from the first request it makes. */
async function tokenStatus(request: APIRequestContext, token: string): Promise<number> {
  const headers = { Authorization: `Bearer ${token}` };
  return (await request.get('/api/projects/current', { headers })).status();
}

test('a member renames a project, rolls its token over and deletes it', async ({
  page,
  context,
  request,
}) => {
  const repo = `e2e/settings-${randomUUID()}`;
  const firstToken = await createProject(request, repo, e2eConfig.installationId);
  await signInAsOctocat(context.request);
  const blocked = blockedByCsp(page);

  await page.goto('/');
  await page.getByRole('link', { name: repo }).click();
  await page
    .getByRole('navigation', { name: 'App' })
    .getByRole('link', { name: 'Settings' })
    .click();
  const name = `Shop ${repo.slice(-6)}`;
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await page.getByRole('textbox', { name: 'Allowed differing pixels' }).fill('0');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Saved')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('textbox', { name: 'Allowed differing pixels' })).toHaveValue('0');

  const tokens = page.getByRole('region', { name: 'Tokens' });
  await tokens.getByRole('textbox', { name: 'Name of a new token' }).fill('Release CI');
  await tokens.getByRole('button', { name: 'Create token' }).click();
  const token = await tokens.getByLabel('Project token', { exact: true }).innerText();
  expect(await tokenStatus(request, token)).toBe(200);
  await tokens.getByRole('button', { name: 'I have stored it' }).click();
  await expect(page.getByText(token)).toHaveCount(0);

  await tokens
    .getByRole('listitem')
    .nth(1)
    .getByRole('button', { name: /^Revoke/ })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke token' }).click();
  await expect(tokens.getByText('is revoked.')).toBeVisible();
  expect([await tokenStatus(request, firstToken), await tokenStatus(request, token)]).toEqual([
    401, 200,
  ]);

  await page.getByRole('button', { name: 'Delete project…' }).click();
  const confirm = page.getByRole('dialog');
  await expect(confirm.getByRole('textbox')).toBeFocused();
  await page.keyboard.type(repo);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('link', { name })).toHaveCount(0);
  expect(await tokenStatus(request, token)).toBe(401);
  expect(blocked).toEqual([]);
});
