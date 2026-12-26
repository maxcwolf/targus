import { describe, expect, it } from 'vitest';

import { isMassRemoval } from './mass-removal.ts';

describe('isMassRemoval', () => {
  it.each([
    [0, 0, false],
    [5, 5, false],
    [6, 6, true],
    [6, 11, true],
    [6, 12, false],
    [50, 100, false],
    [51, 100, true],
  ])('%i of %i stories removed: %s', (removed, baseline, expected) => {
    expect(isMassRemoval(removed, baseline)).toBe(expected);
  });
});
