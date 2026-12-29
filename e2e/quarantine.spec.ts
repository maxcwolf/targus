import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { signInAsOctocat } from './support/api.ts';
import { publishMainBuild, publishPrBuild } from './support/builds.ts';
import { repoCheckout } from './support/cli.ts';
import { blockedByCsp } from './support/csp.ts';
import { checkRunsFor } from './support/github.ts';

// A story is quarantined and released in the browser, against a real Worker, and the check follows.

test('a quarantined story lets the check pass until it is released', async ({
  page,
  context,
  request,
}, testInfo) => {
  test.setTimeout(120_000);
  const repo = `e2e/quarantine-${randomUUID()}`;
  const published = await publishMainBuild(request, {
    apiUrl: `http://127.0.0.1:${e2eConfig.port}`,
    repo,
    dir: testInfo.outputPath('captures'),
    checkout: await repoCheckout(),
  });
  const buildId = await publishPrBuild(published);
  const lastCheck = async () => (await checkRunsFor(request, repo)).at(-1)?.body;
  await signInAsOctocat(context.request);
  const blocked = blockedByCsp(page);

  await page.goto(`/builds/${buildId}`);
  await page.getByRole('link', { name: 'Red', exact: true }).click();
  const section = page.getByRole('region', { name: 'Quarantine' });
  await section.getByRole('button', { name: 'Quarantine…' }).click();
  await expect(page.getByRole('textbox', { name: 'Reason' })).toBeFocused();
  await page.keyboard.type('Its colour is random');
  await page.keyboard.press('Enter');
  await expect(section.getByRole('heading', { name: 'Quarantined' })).toBeFocused();
  await expect(section.getByText('Its colour is random')).toBeVisible();
  expect(await lastCheck()).toMatchObject({
    state: 'success',
    description: 'Nothing to review, 1 quarantined',
  });

  await section.getByRole('link', { name: 'All quarantined stories' }).click();
  const row = page.getByRole('list', { name: 'Quarantined stories' }).getByRole('listitem');
  await expect(row).toContainText('Its colour is random');
  await row.getByRole('button', { name: 'Release' }).click();
  await row.getByRole('button', { name: 'Release story' }).click();
  await expect(page.getByText('No quarantined stories')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Quarantine', exact: true })).toBeFocused();
  expect(await lastCheck()).toMatchObject({
    state: 'pending',
    description: '1 change awaiting review',
  });
  expect(blocked).toEqual([]);
});
