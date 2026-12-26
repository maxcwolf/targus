import { describe, expect, it } from 'vitest';

import { steady } from '../../test/msw.ts';
import { flakySigns, steadiness } from './steadiness.ts';

describe('flakySigns', () => {
  it('names each sign there is', () => {
    expect(flakySigns({ ...steady, scattered: 7 })).toBe(
      'In its last 20 captures it changed on 7 branches and pull requests, on each in another way.',
    );
    expect(flakySigns({ ...steady, unstable: 1, returned: 2, scattered: 3 })).toBe(
      'In its last 20 captures it was unstable once, went back to an earlier look 2 times and ' +
        'changed on 3 branches and pull requests, on each in another way.',
    );
    expect(flakySigns({ ...steady, unstable: 2, scattered: 2 })).toBe(
      'In its last 20 captures it was unstable 2 times.',
    );
  });
});

describe('steadiness', () => {
  it('calls a story steady only when no capture differed', () => {
    expect(steadiness(steady)).toBe(
      'It has not differed from its baseline in its last 20 captures.',
    );
    expect(steadiness({ ...steady, captures: 1, steady: 1 })).toBe(
      'It has not differed from its baseline in its last capture.',
    );
    expect(steadiness({ ...steady, captures: 0, steady: 0 })).toBeNull();
  });

  it('says how often it differed, and for how long it has not', () => {
    const differed = { ...steady, captures: 8, differed: 7 };

    expect(steadiness({ ...differed, steady: 0 })).toBe(
      'It differed in 7 of its last 8 captures, the newest included.',
    );
    expect(steadiness({ ...differed, steady: 1 })).toBe(
      'It differed in 7 of its last 8 captures, but not in the newest.',
    );
    expect(steadiness({ ...steady, differed: 7, steady: 5 })).toBe(
      'It differed in 7 of its last 20 captures, but not in the newest 5.',
    );
  });
});
