import { describe, expect, it } from 'vitest';

import type { CaptureManifest, StoryRecord } from '../capture/manifest.ts';
import { compareCaptures } from './compare-captures.ts';

function story(id: string, overrides: Partial<StoryRecord> = {}): StoryRecord {
  return {
    id,
    variant: 'default',
    title: 'T',
    name: id,
    file: `${id}.png`,
    hash: `h-${id}`,
    width: 2,
    height: 2,
    renderMs: 1,
    captureMs: 1,
    attempts: 1,
    stable: true,
    blank: false,
    clipped: null,
    error: null,
    ...overrides,
  };
}

function manifest(stories: StoryRecord[], skipped: string[] = []): CaptureManifest {
  return {
    version: 1,
    summary: {
      platform: 'ios',
      target: null,
      device: { udid: 'SIM', appearance: 'light', name: null, runtime: null },
      app: { bundleId: 'co.example', path: null },
      storybook: null,
      viewport: null,
      pixelRatio: null,
      notMeasured: null,
      settleMs: 300,
      stabilityGapMs: 150,
      storyCount: stories.length,
      captured: stories.length,
      failed: 0,
      unstable: [],
      blank: [],
      skipped: skipped.map((storyId) => ({ storyId, reason: 'filter' })),
      baselineBuildId: null,
      hasModules: false,
      duplicateHashes: [],
      startedAt: '2026-11-04T10:00:00.000Z',
      durationMs: 1,
      perStoryMs: null,
    },
    stories,
  };
}

/** PNG bytes are just the file name; the fake diff reads the pixels out of the current name. */
const loadPng = (side: 'current' | 'baseline', file: string): Promise<Uint8Array> =>
  Promise.resolve(new TextEncoder().encode(`${side}:${file}`));

const pixels: Record<string, number> = {
  'current:changed.png': 21,
  'current:noise.png': 20,
  'current:spinner.png': 900,
};

const diffPng = Uint8Array.of(9);

const baseline = manifest([
  story('same'),
  story('changed'),
  story('noise'),
  story('spinner'),
  story('gone'),
  story('broken'),
  story('was-error', { file: null, hash: null, error: 'x' }),
]);

const current = manifest([
  story('same'),
  story('changed', { hash: 'new' }),
  story('noise', { hash: 'new' }),
  story('spinner', { hash: 'new', stable: false }),
  story('broken', { file: null, hash: null, error: 'No QueryClient set' }),
  story('was-error'),
  story('fresh'),
  story('lost', { file: null, hash: null }),
]);

describe('compareCaptures', () => {
  it('sorts stories into every bucket', async () => {
    const compared: string[] = [];
    const comparison = await compareCaptures({
      baseline,
      current,
      maxDiffPixels: 20,
      loadPng,
      compareImages: (_baseline, current) => {
        const name = new TextDecoder().decode(current);
        compared.push(name);
        const diffPixels = pixels[name] ?? 0;
        return { diffPixels, ratio: diffPixels / 1000, sizeChanged: false, diffPng };
      },
    });

    expect(comparison.changed).toEqual([
      {
        id: 'changed',
        diffPixels: 21,
        ratio: 0.021,
        baselineFile: 'changed.png',
        currentFile: 'changed.png',
        diffPng,
      },
    ]);
    expect(comparison.unchanged.map(({ id, diffPixels }) => [id, diffPixels])).toEqual([
      ['same', 0],
      ['noise', 20],
    ]);
    expect(comparison.unstable.map(({ id }) => id)).toEqual(['spinner']);
    expect(comparison.new).toEqual([{ id: 'was-error' }, { id: 'fresh' }]);
    expect(comparison.removed).toEqual([{ id: 'gone' }]);
    expect(comparison.errored).toEqual([
      { id: 'broken', error: 'No QueryClient set' },
      { id: 'lost', error: 'no capture' },
    ]);
    expect(comparison.maxDiffPixels).toBe(20);
    expect(compared).toEqual(['current:changed.png', 'current:noise.png', 'current:spinner.png']);
  });

  it('does not call a story removed when the current capture skipped it', async () => {
    const comparison = await compareCaptures({
      baseline,
      current: manifest(current.stories, ['gone']),
      maxDiffPixels: 20,
      loadPng,
      compareImages: () => ({ ratio: 0, diffPixels: 0, sizeChanged: false, diffPng: null }),
    });

    expect(comparison.removed).toEqual([]);
  });
});

describe('compareCaptures with mode variants', () => {
  it('pairs each mode variant with its own baseline', async () => {
    const comparison = await compareCaptures({
      baseline: manifest([
        story('a', { variant: 'dark', file: 'a@dark.png' }),
        story('a', { variant: 'print', file: 'a@print.png' }),
      ]),
      current: manifest([
        story('a', { variant: 'dark', file: 'a@dark.png', hash: 'new' }),
        story('a', { variant: 'light', file: 'a@light.png' }),
      ]),
      maxDiffPixels: 20,
      loadPng,
      compareImages: () => ({ ratio: 0.5, diffPixels: 100, sizeChanged: false, diffPng: null }),
    });

    expect(comparison.changed.map(({ id, baselineFile }) => [id, baselineFile])).toEqual([
      ['a@dark', 'a@dark.png'],
    ]);
    expect(comparison.new).toEqual([{ id: 'a@light' }]);
    expect(comparison.removed).toEqual([{ id: 'a@print' }]);
  });
});

describe('compareCaptures of a story that says how it is diffed', () => {
  const moving = [{ x: 0, y: 0, width: 16, height: 16 }];
  const diff = {
    threshold: 0.02,
    includeAntiAliasing: true,
    ignoredRegions: [{ x: 5, y: 5, width: 2, height: 2 }],
    movingRegions: moving,
  };
  const compare = async (diffPixels: number) => {
    const asked: unknown[] = [];
    const comparison = await compareCaptures({
      baseline,
      current: manifest([story('spinner', { hash: 'new', stable: false, diff })]),
      maxDiffPixels: 20,
      loadPng,
      compareImages: (_baseline, _current, options) => {
        asked.push(options);
        return { diffPixels, ratio: 0.1, sizeChanged: false, diffPng: null };
      },
    });
    return { comparison, asked };
  };

  it('leaves out what it ignores and where it moved, with its own tolerance', async () => {
    const { asked } = await compare(0);

    expect(asked).toEqual([
      {
        threshold: 0.02,
        includeAntiAliasing: true,
        ignoredRegions: [...diff.ignoredRegions, ...moving],
      },
    ]);
  });

  it('judges what held still in a story that never settled', async () => {
    expect((await compare(20)).comparison.unstable).toMatchObject([{ id: 'spinner' }]);
    expect((await compare(21)).comparison.changed).toMatchObject([{ id: 'spinner' }]);
  });
});
