import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sha256Hex } from '../capture/png.ts';
import { encodeSolidPng } from '../capture/solid-png.fake.ts';
import { defaultCompareDeps, runCompare } from './compare.ts';

const white = [255, 255, 255, 255] as const;
const red = [255, 0, 0, 255] as const;

let dir: string;

async function writeCapture(name: string, pngs: Record<string, Uint8Array>): Promise<string> {
  const capture = path.join(dir, name);
  await mkdir(capture, { recursive: true });
  const stories = [];
  for (const [id, png] of Object.entries(pngs)) {
    await writeFile(path.join(capture, `${id}.png`), png);
    stories.push({
      id,
      title: 'T',
      name: id,
      file: `${id}.png`,
      hash: sha256Hex(png),
      width: 4,
      height: 4,
      renderMs: 1,
      captureMs: 1,
      attempts: 1,
      stable: true,
      blank: false,
      error: null,
    });
  }
  const summary = {
    device: { udid: 'SIM', appearance: 'light' },
    app: { bundleId: 'co.example', path: null },
    settleMs: 300,
    stabilityGapMs: 150,
    storyCount: stories.length,
    captured: stories.length,
    failed: 0,
    unstable: [],
    blank: [],
    duplicateHashes: [],
    startedAt: '2026-11-04T10:00:00.000Z',
    durationMs: 1,
    perStoryMs: null,
  };
  await writeFile(
    path.join(capture, 'manifest.json'),
    JSON.stringify({ version: 1, summary, stories }),
  );
  return capture;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-compare-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** The page shows the images of `changed--story` and how much of it differs, with no remote file. */
async function expectReportPage(file: string): Promise<void> {
  const html = await readFile(file, 'utf8');
  expect(html).toContain('src="../baseline/changed--story.png"');
  expect(html).toContain('src="changed--story.diff.png"');
  expect(html).toContain('1 px changed');
  expect(html).not.toMatch(/https?:\/\//);
}

describe('runCompare', () => {
  it('writes report.json, report.html and a diff PNG per changed story', async () => {
    const baseline = await writeCapture('baseline', {
      'same--story': encodeSolidPng(4, 4, white),
      'changed--story': encodeSolidPng(4, 4, white),
      'gone--story': encodeSolidPng(4, 4, white),
    });
    const current = await writeCapture('current', {
      'same--story': encodeSolidPng(4, 4, white),
      'changed--story': encodeSolidPng(4, 4, white, { x: 0, y: 0, color: red }),
      'new--story': encodeSolidPng(4, 4, white),
    });
    const out = path.join(dir, 'report');
    const lines: string[] = [];

    await runCompare(
      { current, baseline, out, maxDiffPixels: 0 },
      { ...defaultCompareDeps, log: (line) => lines.push(line) },
    );

    expect((await readdir(out)).sort()).toEqual([
      'changed--story.diff.png',
      'report.html',
      'report.json',
    ]);
    const report = JSON.parse(await readFile(path.join(out, 'report.json'), 'utf8')) as unknown;
    expect(report).toEqual({
      maxDiffPixels: 0,
      counts: { changed: 1, new: 1, removed: 1, unchanged: 1, unstable: 0, errored: 0 },
      changed: [
        {
          id: 'changed--story',
          diffPixels: 1,
          ratio: 0.0625,
          baseline: '../baseline/changed--story.png',
          current: '../current/changed--story.png',
          diff: 'changed--story.diff.png',
        },
      ],
      new: [{ id: 'new--story' }],
      removed: [{ id: 'gone--story' }],
      unchanged: [{ id: 'same--story', diffPixels: 0, ratio: 0 }],
      unstable: [],
      errored: [],
    });
    await expectReportPage(path.join(out, 'report.html'));
    expect(lines[0]).toBe('1 changed, 1 new, 1 removed, 1 unchanged, 0 unstable, 0 errored');
  });
});

describe('runCompare with a size change', () => {
  it('links to files whose names hold escaped characters', async () => {
    const name = 's@50%25 dark #1';
    const baseline = await writeCapture('baseline', { [name]: encodeSolidPng(4, 4, white) });
    const current = await writeCapture('current', { [name]: encodeSolidPng(4, 4, red) });
    const out = path.join(dir, 'report');
    await runCompare(
      { current, baseline, out, maxDiffPixels: 0 },
      { ...defaultCompareDeps, log: () => undefined },
    );
    const html = await readFile(path.join(out, 'report.html'), 'utf8');
    const sources = [...html.matchAll(/src="([^"]+)"/g)].map(([, src = '']) => src);
    expect(sources).toHaveLength(3);
    for (const src of sources) {
      const file = new URL(src, pathToFileURL(`${out}/`));
      await expect(readFile(file)).resolves.toBeInstanceOf(Buffer);
    }
  });

  it('diffs the images on a padded canvas and writes the diff image', async () => {
    const baseline = await writeCapture('baseline', { s: encodeSolidPng(4, 4, white) });
    const current = await writeCapture('current', { s: encodeSolidPng(4, 5, white) });
    const out = path.join(dir, 'report');

    const comparison = await runCompare(
      { current, baseline, out, maxDiffPixels: 20 },
      { ...defaultCompareDeps, log: () => undefined },
    );

    // The added row of 4 pixels is under the limit, but a size change is always a change.
    expect(comparison.changed).toMatchObject([{ id: 's', diffPixels: 4, ratio: 0.2 }]);
    expect(comparison.changed[0]?.diffPng).toBeInstanceOf(Uint8Array);
    expect(await readdir(out)).toContain('s.diff.png');
    const html = await readFile(path.join(out, 'report.html'), 'utf8');
    expect(html).toContain('src="s.diff.png"');
    expect(html).toContain('4 px changed');
  });
});

describe('runCompare without a diff image', () => {
  it('reports a changed story with no diff image when the comparer makes none', async () => {
    const baseline = await writeCapture('baseline', { s: encodeSolidPng(4, 4, white) });
    const current = await writeCapture('current', { s: encodeSolidPng(4, 4, red) });
    const out = path.join(dir, 'report');

    await runCompare(
      { current, baseline, out, maxDiffPixels: 20 },
      {
        compareImages: () => ({ ratio: 1, diffPixels: 100, sizeChanged: false, diffPng: null }),
        log: () => undefined,
      },
    );

    expect(await readdir(out)).not.toContain('s.diff.png');
    const report = JSON.parse(await readFile(path.join(out, 'report.json'), 'utf8')) as unknown;
    expect(report).toMatchObject({ changed: [{ id: 's', diff: null }] });
    expect(await readFile(path.join(out, 'report.html'), 'utf8')).toContain('no diff image');
  });
});
