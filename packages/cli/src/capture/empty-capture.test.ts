import type { SkippedStory } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { emptyCaptureMessage } from './empty-capture.ts';

const by = (reason: SkippedStory['reason']) => (storyId: string) => ({ storyId, reason });

describe('emptyCaptureMessage', () => {
  it.each([
    [[], 'the story index is empty, so there is nothing to compare: check the `stories` glob'],
    [['a'].map(by('parameter')), 'the only story is skipped by `parameters.targus.skip`'],
    [['a', 'b'].map(by('parameter')), 'all 2 stories are skipped by `parameters.targus.skip`'],
    [
      [by('parameter')('a'), by('filter')('b')],
      'every story --filter and --limit kept is skipped by `parameters.targus.skip`',
    ],
    [['a'].map(by('filter')), '--filter or --limit left out every story'],
  ])('says why nothing was captured when %j was skipped', (skipped, message) => {
    expect(emptyCaptureMessage({ skipped })).toContain(message);
  });
});
