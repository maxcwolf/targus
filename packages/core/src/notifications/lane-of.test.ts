import { describe, expect, it } from 'vitest';

import { laneOf } from './build-news.ts';

const build = {
  branch: 'feat/new-header',
  prNumber: 41,
  platform: 'ios',
  target: 'dark',
  device: 'iPhone 17',
  appearance: 'dark',
} as const;

describe('laneOf', () => {
  it('keeps a pull request apart from its branch, and one capture from another', () => {
    expect(laneOf(build)).toBe('["pr",41,"ios","dark","iPhone 17","dark"]');
    expect(laneOf({ ...build, prNumber: null, target: '', device: 'iPad', appearance: null })).toBe(
      '["branch","feat/new-header","ios","","iPad",null]',
    );
  });
});
