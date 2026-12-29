import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { e2eConfig } from './config.ts';
import { createProject, signInAsOctocat } from './support/api.ts';
import { publishStorybook } from './support/storybook.ts';

// How the page tells that the live story is still in its iframe, which browsers differ in (ADR 0052).

const fixture = path.join(import.meta.dirname, 'fixtures', 'web-storybook');
const read = (name: string): Promise<string> => readFile(path.join(fixture, name), 'utf8');

test('a story keeps its controls after a link within its own page, and not after another page', async ({
  page,
}) => {
  const repo = `e2e/live-${randomUUID()}`;
  const token = await createProject(page.request, repo, e2eConfig.installationId);
  const storybook = await publishStorybook(page.request, token, 'c'.repeat(40), {
    'index.json': await read('index.json'),
    'iframe.html': await read('iframe.html'),
    'index.html': await read('index.html'),
  });
  await signInAsOctocat(page.request);
  await page.goto(`${storybook.page}&story=swatch--red`);
  const story = page.frameLocator('iframe[title="Swatch : Red, live"]').locator('body');
  const colour = page
    .getByRole('region', { name: 'Controls' })
    .getByRole('textbox', { name: 'colour' });
  const gone = page.getByText('The story opened another page in its place.');
  await expect(colour).toHaveValue('#e00000');

  // Safari tells of another load for this one, though the page is the same.
  await story.evaluate(() => {
    window.location.hash = 'further-down';
  });
  // The page gives the story three seconds to say that it is still there.
  await page.waitForTimeout(3500);
  await expect(gone).toHaveCount(0);
  await colour.fill('#0000e0');
  await expect(story.locator('#storybook-root > div')).toHaveCSS(
    'background-color',
    'rgb(0, 0, 224)',
  );

  await story.evaluate(() => {
    window.location.href = 'index.json';
  });
  await expect(gone).toBeVisible();
  await expect(colour).toHaveCount(0);
});
