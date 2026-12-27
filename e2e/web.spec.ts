import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, test, type APIRequestContext } from '@playwright/test';

import { e2eConfig } from './config.ts';
import {
  createProject,
  getBuild,
  getBuildStories,
  listSnapshots,
  signInAsOctocat,
} from './support/api.ts';
import { headSha, targusRun } from './support/cli.ts';

const apiUrl = `http://127.0.0.1:${e2eConfig.port}`;
/** A stand-in for `storybook build` output; see the comment in its iframe.html. */
const storybook = path.join(import.meta.dirname, 'fixtures', 'web-storybook');

let outDir: string;

test.beforeEach(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), 'targus-e2e-web-'));
});

test.afterEach(async () => {
  await rm(outDir, { recursive: true, force: true });
});

/** `targus run --platform web` on the fixture Storybook, as a main build. */
async function runWeb(token: string) {
  const sha = await headSha();
  const target = ['--platform', 'web', '--storybook', storybook, '--out', outDir];
  return targusRun(token, [...target, '--branch', 'main', '--sha', sha, '--api-url', apiUrl]);
}

/** What the fixture's story store says of a story is stored with the build. */
async function expectStoryDetails(request: APIRequestContext, token: string, buildId: string) {
  const { stories, components } = await getBuildStories(request, token, buildId);
  expect(stories['swatch--red']).toMatchObject({
    description: 'The colour of an error.',
    args: [
      { name: 'colour', value: '"#e00000"' },
      { name: 'onPress', value: 'function press' },
    ],
    play: 'none',
  });
  expect(components.Swatch?.props).toMatchObject([{ name: 'colour', required: true }]);
}

test('targus run --platform web captures a Storybook in Chromium and opens a web build', async ({
  request,
}) => {
  test.setTimeout(120_000);
  const token = await createProject(request, `e2e-cli/web-${path.basename(outDir)}`);

  const run = await runWeb(token);

  expect(run.stdout).toMatch(/opening .* in chromium [\d.]+ at 1200x900, pixel ratio 1/);
  // One story throws: the build is published, and the job fails.
  expect(run.stdout).toContain('exit code 1: 1 snapshot failed to render');
  expect(run.exitCode).toBe(1);
  expect((await getBuild(request, token, run.buildId)).build).toMatchObject({
    platform: 'web',
    pixelRatio: 1,
    appearance: null,
  });
  // The docs entry is not a story; the hidden story is skipped through parameters.chromatic.
  const snapshots = await listSnapshots(request, token, run.buildId);
  expect(
    snapshots.map(({ storyId, variant, state, width, height }) => [
      `${storyId} ${variant}`,
      state,
      width,
      height,
    ]),
  ).toEqual([
    ['swatch--broken default', 'error', null, null],
    // The whole viewport, not only the root: the dialog is a portal with a fixed position.
    ['swatch--dialog default', 'new', 1200, 900],
    ['swatch--red default', 'new', 1200, 80],
    ['swatch--themed dark', 'new', 1200, 60],
    ['swatch--themed light', 'new', 1200, 60],
    ['swatch--themed narrow', 'new', 320, 60],
  ]);
  const themed = snapshots.filter((snapshot) => snapshot.storyId === 'swatch--themed');
  expect(new Set(themed.map((snapshot) => snapshot.imageHash)).size).toBe(3);

  await expectStoryDetails(request, token, run.buildId);

  expect((await readdir(outDir)).sort()).toEqual([
    'manifest.json',
    'swatch--dialog.png',
    'swatch--red.png',
    'swatch--themed@dark.png',
    'swatch--themed@light.png',
    'swatch--themed@narrow.png',
  ]);
});

test('a phone keeps the words for a missing capture inside a box that is next to flat', async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const repo = `e2e/web-${path.basename(outDir)}`;
  const token = await createProject(request, repo, e2eConfig.installationId);
  const { buildId } = await runWeb(token);
  const snapshots = await listSnapshots(request, token, buildId);
  // 1200 by 80: as wide as the phone allows, it is lower than a line of text.
  const red = snapshots.find(({ storyId }) => storyId === 'swatch--red');
  await signInAsOctocat(page.request);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto(`/builds/${buildId}/snapshots/${red?.id ?? ''}?filter=all`);
  await page.getByRole('button', { name: '2 up' }).click();

  const missing = page.locator('.missing.stage');
  await expect(missing).toHaveText('No baseline: this story is new.');
  const spill = await missing.evaluate((box) => {
    const text = document.createRange();
    text.selectNodeContents(box);
    return text.getBoundingClientRect().height - box.clientHeight;
  });
  expect(spill).toBeLessThanOrEqual(0);

  // Zoomed, it still ends before the capture beside it starts.
  await page.keyboard.press('+');
  await expect(page.locator('.viewer-pane')).not.toHaveAttribute('data-zoom', 'fit');
  const box = await missing.boundingBox();
  const beside = await page.locator('.frame').boundingBox();
  if (!box || !beside) throw new Error('No placeholder, or no capture, on the page');
  expect(box.x + box.width).toBeLessThanOrEqual(beside.x);
});
