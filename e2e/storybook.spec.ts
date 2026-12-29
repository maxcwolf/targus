import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { createProject, signInAsOctocat } from './support/api.ts';
import { headSha, targusPublish, targusRun } from './support/cli.ts';
import { blockedByCsp } from './support/csp.ts';

// A published Storybook as a team has it: one job captures, another publishes, and a reviewer finds
// both on the story's page. The Storybook is the stand-in of web.spec.ts. What a hostile one can do
// is in hostile-storybook.spec.ts.

const storybook = path.join(import.meta.dirname, 'fixtures', 'web-storybook');
const red = 'rgb(224, 0, 0)';
const blue = 'rgb(0, 0, 224)';

let outDir: string;

test.beforeEach(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), 'targus-e2e-storybook-'));
});

test.afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

test('a reviewer changes the controls of a published story beside its capture', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const token = await createProject(
    request,
    `e2e/storybook-${randomUUID()}`,
    e2eConfig.installationId,
  );
  const api = ['--api-url', `http://127.0.0.1:${e2eConfig.port}`];
  const commit = ['--storybook', storybook, '--branch', 'main', '--sha', await headSha(), ...api];
  await targusRun(token, ['--platform', 'web', '--out', outDir, ...commit]);
  const address = await targusPublish(token, commit);
  await signInAsOctocat(page.request);
  const blocked = blockedByCsp(page);

  await page.goto(address);
  const stories = page.getByRole('navigation', { name: 'Library stories' });
  await stories.getByRole('link', { name: 'Red' }).click();
  const swatch = (title: string) =>
    page.frameLocator(`iframe[title="${title}"]`).locator('#storybook-root > div');
  const live = swatch('Swatch : Red, live');
  await expect(live).toHaveCSS('background-color', red);

  const controls = page.getByRole('region', { name: 'Controls' });
  await controls.getByRole('textbox', { name: 'colour' }).fill('#0000e0');
  await expect(live).toHaveCSS('background-color', blue);

  // The capture is another picture of the story, and the live one keeps what was typed into it.
  await page.getByRole('button', { name: 'Compare' }).click();
  await expect(page.getByRole('img', { name: /Swatch : Red/ })).toBeVisible();
  await expect(live).toHaveCSS('background-color', blue);
  await controls.getByRole('button', { name: 'Reset' }).click();
  await expect(live).toHaveCSS('background-color', red);

  await page.getByRole('link', { name: 'Open full Storybook' }).click();
  const manager = page.frameLocator('iframe[title="Storybook of main"]');
  await expect(manager.getByRole('heading', { name: 'Manager' })).toBeVisible();
  const inManager = manager.frameLocator('iframe').locator('#storybook-root > div');
  await expect(inManager).toHaveCSS('background-color', red);
  await page.getByRole('link', { name: 'Back to library' }).click();
  await expect(live).toBeVisible();
  expect(blocked).toEqual([]);
});
