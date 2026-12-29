import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { CaptureResult } from '../capture/capture-stories.ts';
import { writeCaptureOutput } from '../capture/manifest.ts';
import { sha256Hex } from '../capture/png.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { unpackModules } from '../only-changed/module-list.ts';
import { fakeModules } from '../only-changed/modules.fake.ts';
import { loadCapture } from './load-capture.ts';

const png = encodeSolidPng(2, 2, [1, 2, 3, 255]);
const base: CaptureResult = {
  id: 'a--ok',
  variant: 'default',
  title: 'A',
  name: 'Ok',
  png,
  hash: sha256Hex(png),
  width: 2,
  height: 2,
  renderMs: 1,
  captureMs: 2,
  attempts: 1,
  stable: true,
  blank: true,
  error: null,
  clipped: { reason: 'inner', hidden: 90 },
};
const run = {
  platform: 'ios' as const,
  udid: 'SIM',
  appearance: 'dark' as const,
  bundleId: 'co.example',
  appPath: null,
  settleMs: 300,
  stabilityGapMs: 150,
};

const startedAt = '2026-11-04T10:00:00.000Z';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-load-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('loadCapture', () => {
  it('reads PNG bytes back and keeps errored stories without an image', async () => {
    const errored = { ...base, id: 'b--broken', png: null, hash: null, error: 'boom' };
    const report = {
      stories: [base, errored],
      skipped: [{ storyId: 'c--skipped', reason: 'parameter' as const }],
      startedAt: '2026-11-04T10:00:00.000Z',
      durationMs: 9,
    };
    const notMeasured = 'update @targus/react-native';
    await writeCaptureOutput(dir, report, { ...run, notMeasured });

    expect(await loadCapture(dir)).toEqual({
      target: null,
      report,
      appearance: 'dark',
      platform: 'ios',
      deviceName: null,
      runtime: null,
      pixelRatio: null,
      baselineBuildId: null,
      notMeasured,
      modules: null,
    });
  });

  it('reads back the module list, with the stories their own parameters skipped', async () => {
    const report = {
      stories: [base],
      skipped: [
        { storyId: 'b--skipped', reason: 'parameter' as const },
        { storyId: 'c--same', reason: 'unaffected' as const },
      ],
      startedAt: '2026-11-04T10:00:00.000Z',
      durationMs: 9,
    };
    const list = { modules: fakeModules(), baselineBuildId: 'build-41' };
    await writeCaptureOutput(dir, report, { ...run, ...list });
    const { modules, baselineBuildId } = await loadCapture(dir);

    expect(baselineBuildId).toBe('build-41');
    expect(unpackModules(modules ?? new Uint8Array())).toEqual({
      ...fakeModules(),
      skippedStories: ['b--skipped'],
    });
  });
});

describe('loadCapture of a directory that was changed', () => {
  it('rejects a PNG that no longer matches its manifest hash', async () => {
    await writeCaptureOutput(
      dir,
      { stories: [base], skipped: [], startedAt: '2026-11-04T10:00:00.000Z', durationMs: 1 },
      run,
    );
    await writeFile(path.join(dir, 'a--ok.png'), encodeSolidPng(2, 2, [9, 9, 9, 255]));

    await expect(loadCapture(dir)).rejects.toThrow('does not match its manifest hash');
  });

  it('reads no file from outside the capture', async () => {
    await writeCaptureOutput(
      dir,
      { stories: [base], skipped: [], startedAt: '2026-11-04T10:00:00.000Z', durationMs: 1 },
      run,
    );
    const manifest = path.join(dir, 'manifest.json');
    const text = await readFile(manifest, 'utf8');
    await writeFile(manifest, text.replace('"a--ok.png"', '"../secret.png"'));

    await expect(loadCapture(dir)).rejects.toThrow('is not a file beside the manifest');
  });
});

describe('loadCapture of the details', () => {
  it('reads back what the stories said of themselves', async () => {
    const details = {
      version: 1 as const,
      components: { A: { description: 'An A', props: [] } },
      stories: {
        'a--ok': {
          ...{ title: 'A', sourcePath: './A.stories.tsx', description: null, args: [] },
          play: 'passed' as const,
        },
      },
    };
    const report = { stories: [base], skipped: [], details, startedAt, durationMs: 9 };
    await writeCaptureOutput(dir, report, run);

    expect((await loadCapture(dir)).report).toEqual(report);
  });

  it('goes without them when it cannot read them, which costs the build nothing', async () => {
    const report = { stories: [base], skipped: [], startedAt, durationMs: 9 };
    await writeCaptureOutput(dir, report, run);
    const file = path.join(dir, 'manifest.json');
    const manifest = JSON.parse(await readFile(file, 'utf8')) as object;
    await writeFile(file, JSON.stringify({ ...manifest, details: { version: 2 } }));

    expect((await loadCapture(dir)).report).toEqual({ ...report, details: undefined });
  });
});
