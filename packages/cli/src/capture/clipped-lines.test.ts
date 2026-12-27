import type { Clipped } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { emptyResult } from './capture-result.ts';
import { clippedLines } from './clipped-lines.ts';
import { buildManifest, type CaptureRunInfo } from './manifest.ts';

const phone: CaptureRunInfo = {
  platform: 'ios',
  udid: 'SIM',
  appearance: 'light',
  bundleId: 'co.example',
  appPath: null,
  settleMs: 300,
  stabilityGapMs: 150,
};
const browser: CaptureRunInfo = {
  platform: 'web',
  browser: 'Chromium',
  storybook: 'storybook-static',
  viewport: { width: 1200, height: 800 },
  pixelRatio: 2,
  settleMs: 300,
  stabilityGapMs: 150,
};

const story = (id: string, clipped: Clipped | null, variant = 'default') => ({
  ...emptyResult({ id, title: 'A', name: 'B' }),
  variant,
  height: 14_229,
  clipped,
});

const linesOf = (
  stories: ReturnType<typeof story>[],
  run: CaptureRunInfo = phone,
  pixelRatio: number | null = 3,
): string[] =>
  clippedLines(
    buildManifest({ stories, skipped: [], startedAt: '2026-01-01T00:00:00.000Z', durationMs: 1 }, {
      ...run,
      pixelRatio,
    } as CaptureRunInfo),
  );

describe('clippedLines', () => {
  it('says what is missing from each picture, and why', () => {
    const lines = linesOf([
      story('settings--picker', { reason: 'inner', hidden: 920 }),
      story('settings--short', null),
      story('feed--endless', { reason: 'limit', hidden: 3000 }, 'ax5'),
      story('sheet--open', { reason: 'modal', hidden: 40 }),
    ]);

    // Those that are often meant come last.
    expect(lines).toEqual([
      '3 stories have content that is not in their picture:',
      '  feed--endless@ax5: too tall, cut at 4743 pt',
      '  sheet--open: 40 pt more, cut off by a native Modal',
      '  settings--picker: 920 pt more in a part with a fixed height',
    ]);
  });

  it('counts in pixels on the web', () => {
    expect(linesOf([story('a', { reason: 'inner', hidden: 5 })], browser, 2)).toEqual([
      '1 story has content that is not in its picture:',
      '  a: 5 px more in a part with a fixed height',
    ]);
  });

  it('counts in pixels where simctl does not say how large a point is', () => {
    const line = linesOf([story('a', { reason: 'limit', hidden: 5 })], phone, null)[1];
    expect(line).toBe('  a: too tall, cut at 14229 pixels');
  });
});

describe('the lines of clippedLines', () => {
  it('are one for all variants of a story', () => {
    const lines = linesOf([
      story('a', { reason: 'inner', hidden: 90 }),
      story('b', { reason: 'inner', hidden: 90 }),
      story('a', { reason: 'inner', hidden: 210 }, 'ax5'),
      story('a', { reason: 'limit', hidden: 210 }, 'dark'),
    ]);

    expect(lines).toEqual([
      '2 stories have content that is not in their picture:',
      '  a@dark: too tall, cut at 4743 pt',
      '  a, a@ax5: up to 210 pt more in a part with a fixed height',
      '  b: 90 pt more in a part with a fixed height',
    ]);
  });

  it('only count those of which there is just the first screen', () => {
    const lines = linesOf([
      story('a', { reason: 'screen', hidden: 90 }),
      story('a', { reason: 'screen', hidden: 190 }, 'ax5'),
      story('b', { reason: 'screen', hidden: 90 }),
    ]);

    expect(lines).toEqual([
      '2 stories have only the first screen in the picture: see ' +
        '"content below the fold is not captured" above',
    ]);
  });

  it('are ten at most, and none when every picture is whole', () => {
    const many = Array.from({ length: 12 }, (_, at) =>
      story(`a--${at}`, { reason: 'inner', hidden: 5 }),
    );

    expect(linesOf(many)).toHaveLength(12);
    expect(linesOf(many).at(-1)).toBe('  and 2 more, under `clipped` in the manifest');
    expect(linesOf([story('a', null)])).toEqual([]);
  });
});
