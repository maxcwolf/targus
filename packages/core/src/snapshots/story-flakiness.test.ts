import { describe, expect, it } from 'vitest';

import type { SnapshotState } from '../contracts/snapshot.ts';
import { looksFlaky, storyFlakiness, type StoryCapture } from './story-flakiness.ts';

const hash = (look: string): string => look.padEnd(64, '0');
const noise = 20;

/**
 * `state baseline>image` on `branch`; `changed a>b` is a story that went from image a to b, and
 * `changed a>b 300` one that did so by 300 pixels.
 */
function capture(text: string, branch = 'main'): StoryCapture {
  const [state, images = '', pixels] = text.split(' ');
  const [from = '', to = ''] = images.split('>');
  return {
    branch,
    line: `${branch} iPhone`,
    snapshot: {
      state: state as SnapshotState,
      baselineHash: from === '' ? null : hash(from),
      imageHash: to === '' ? null : hash(to),
      diffPixels: pixels === undefined ? null : Number(pixels),
    },
  };
}

const flakinessOf = (...captures: readonly string[]) =>
  storyFlakiness(
    captures.map((text) => capture(text)),
    noise,
  );

/** Each capture on a pull request of its own. */
const onOwnBranches = (...captures: readonly string[]) =>
  storyFlakiness(
    captures.map((text, index) => capture(text, `pr ${String(index)}`)),
    noise,
  );

const nothing = { captures: 0, differed: 0, steady: 0, unstable: 0, returned: 0, scattered: 0 };

describe('storyFlakiness', () => {
  it('finds no sign in a story that changes and stays that way', () => {
    const steady = ['new >a', 'unchanged a>a2', 'changed a>b', 'changed a>b', 'unchanged b>b'];

    expect(flakinessOf(...steady)).toEqual({ ...nothing, captures: 5, differed: 2, steady: 1 });
    expect(flakinessOf()).toEqual(nothing);
  });

  it('says in how many captures it differed, and how long it has not', () => {
    const steady = ['unchanged a>a', 'unchanged a>a'];

    expect(flakinessOf(...steady)).toMatchObject({ captures: 2, differed: 0, steady: 2 });
    expect(flakinessOf('error a>', 'unstable a>b', ...steady)).toMatchObject({
      captures: 4,
      differed: 2,
      steady: 2,
    });
    expect(flakinessOf(...steady, 'changed a>b')).toMatchObject({ differed: 1, steady: 0 });
  });

  it('counts each return to an earlier look, whatever noise the captures have', () => {
    const flaky = ['unchanged a>a1', 'changed a>b1', 'unchanged a>a2', 'changed a>b2'];

    expect(flakinessOf(...flaky, 'unchanged a>a3')).toMatchObject({ returned: 2 });
  });

  it('counts a story that fails to render now and then', () => {
    expect(flakinessOf('unchanged a>a', 'error a>', 'unchanged a>a', 'error a>')).toMatchObject({
      returned: 2,
    });
  });

  it('counts unstable captures, and not the builds without the story', () => {
    const captures = ['unstable a>b', 'skipped a>', 'removed a>', 'unstable a>c', 'unchanged a>a'];

    expect(flakinessOf(...captures)).toMatchObject({ captures: 3, unstable: 2, returned: 0 });
  });

  it('does not take the looks of two pull requests for one that goes back and forth', () => {
    const looks = ['unchanged a>a', 'changed a>b', 'unchanged a>a', 'changed a>b'];
    const branches = ['pr 1', 'pr 2', 'pr 1', 'pr 2'];
    const captures = looks.map((text, index) => capture(text, branches[index]));

    expect(storyFlakiness(captures, noise)).toMatchObject({ returned: 0 });
  });
});

describe('storyFlakiness across pull requests', () => {
  it('counts those on which a clock differs from one baseline, on each in its own way', () => {
    const clock = ['changed a>b 700', 'changed a>c 912', 'unchanged a>a 0', 'changed a>d 655'];

    expect(onOwnBranches(...clock)).toMatchObject({ scattered: 3, returned: 0, unstable: 0 });
  });

  it('does not take one change with some noise for several', () => {
    const change = ['changed a>b1 700', 'changed a>b2 712', 'changed a>b3 720', 'changed a>b4 703'];

    expect(onOwnBranches(...change)).toMatchObject({ scattered: 1 });
  });

  it('compares only what differs from one baseline, and by a known number of pixels', () => {
    const changes = ['changed a>b 700', 'changed b>c 900', 'changed c>d 100', 'changed a>e'];

    expect(onOwnBranches(...changes, 'new >f')).toMatchObject({ scattered: 1 });
  });

  it('counts a pull request that was worked on once', () => {
    const work = ['changed a>b 700', 'changed a>c 900', 'changed a>d 100'];

    expect(flakinessOf(...work)).toMatchObject({ scattered: 1 });
  });
});

describe('looksFlaky', () => {
  it('takes two signs, since a revert is one', () => {
    expect(looksFlaky({ ...nothing, returned: 1 })).toBe(false);
    expect(looksFlaky({ ...nothing, unstable: 1, returned: 1 })).toBe(true);
    expect(looksFlaky({ ...nothing, unstable: 2 })).toBe(true);
  });

  it('takes three pull requests that each show another look, since two may change a story', () => {
    expect(looksFlaky({ ...nothing, scattered: 2 })).toBe(false);
    expect(looksFlaky({ ...nothing, scattered: 3 })).toBe(true);
  });
});
