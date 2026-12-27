import { describe, expect, it } from 'vitest';

import type { Snapshot } from '../contracts/snapshot.ts';
import { capturedStories, libraryStories } from './library-stories.ts';

const current = 'b'.repeat(64);
const baseline = 'a'.repeat(64);

function snapshot(fields: Partial<Snapshot> & Pick<Snapshot, 'storyId' | 'state'>): Snapshot {
  return {
    id: `snap-${fields.storyId}`,
    buildId: 'build-1',
    variant: 'default',
    title: 'Button',
    name: 'Primary',
    imageHash: current,
    width: 10,
    height: 20,
    baselineHash: baseline,
    diffHash: null,
    diffRatio: null,
    diffPixels: null,
    diffThreshold: null,
    diffIncludeAntiAliasing: null,
    ignoredRegions: [],
    review: 'approved',
    reviewedBy: null,
    reviewedAt: null,
    blank: false,
    clipped: null,
    error: null,
    skipReason: null,
    confirmRemoval: false,
    matchedApprovalHash: null,
    ...fields,
  };
}

describe('libraryStories', () => {
  it('lists every remaining story with its accepted image, in the order given', () => {
    const none = { imageHash: null, width: null, height: null };
    const stories = libraryStories([
      snapshot({ storyId: 'a--same', state: 'unchanged' }),
      snapshot({ storyId: 'b--approved', state: 'changed', variant: 'dark' }),
      snapshot({ storyId: 'c--denied', state: 'changed', review: 'denied' }),
      snapshot({ ...none, storyId: 'd--broken', state: 'error', review: 'pending', error: 'Boom' }),
    ]);

    expect(stories.map(({ storyId, imageHash }) => [storyId, imageHash])).toEqual([
      ['a--same', baseline],
      ['b--approved', current],
      ['c--denied', baseline],
      ['d--broken', baseline],
    ]);
    expect(stories[1]).toEqual({
      storyId: 'b--approved',
      variant: 'dark',
      title: 'Button',
      name: 'Primary',
      imageHash: current,
      width: 10,
      height: 20,
      snapshotId: 'snap-b--approved',
      state: 'changed',
      review: 'approved',
      error: null,
    });
    // The image is not the one the build captured, whose size the snapshot has.
    expect(stories[2]).toMatchObject({ review: 'denied', width: null, height: null });
    expect(stories[3]).toMatchObject({ snapshotId: 'snap-d--broken', error: 'Boom' });
  });
});

describe('libraryStories without an accepted image', () => {
  it('leaves out removed stories and stories without an accepted image', () => {
    const stories = libraryStories([
      snapshot({ storyId: 'gone', state: 'removed', imageHash: null, title: null, name: null }),
      snapshot({ storyId: 'unapproved', state: 'new', baselineHash: null, review: 'pending' }),
      snapshot({ storyId: 'never-rendered', state: 'error', imageHash: null, baselineHash: null }),
    ]);

    expect(stories).toEqual([]);
  });

  it('keeps a removed story until a reviewer confirms that it is gone', () => {
    const removed = { storyId: 'gone', state: 'removed', imageHash: null } as const;

    expect(libraryStories([snapshot({ ...removed, review: 'pending' })])).toMatchObject([
      { storyId: 'gone', imageHash: baseline },
    ]);
  });
});

describe('libraryStories for an unstable story', () => {
  it('shows the kept baseline, not the capture nobody reviewed (ADR 0030)', () => {
    const stories = libraryStories([snapshot({ storyId: 'spinner', state: 'unstable' })]);

    expect(stories).toMatchObject([{ storyId: 'spinner', imageHash: baseline }]);
  });
});

describe('capturedStories', () => {
  const captured = (fields: Parameters<typeof snapshot>[0]) =>
    capturedStories([snapshot(fields)]).map(({ imageHash, width, height }) => ({
      imageHash,
      width,
      height,
    }));
  const own = { imageHash: current, width: 10, height: 20 };
  const none = { imageHash: null, width: null, height: null };

  it.each(['unchanged', 'changed', 'new', 'unstable'] as const)(
    'shows the capture of a story that is %s, whatever the review',
    (state) => {
      expect(captured({ storyId: 'a', state, review: 'pending' })).toEqual([own]);
      expect(captured({ storyId: 'a', state, review: 'denied' })).toEqual([own]);
    },
  );

  it.each(['error', 'skipped'] as const)('shows the baseline of a story that is %s', (state) => {
    expect(captured({ ...none, storyId: 'a', state })).toEqual([{ ...none, imageHash: baseline }]);
  });

  it('lists a story that errored without a baseline, for its error', () => {
    const broken = { ...none, storyId: 'a', state: 'error', error: 'Boom' } as const;
    const stories = capturedStories([snapshot({ ...broken, baselineHash: null })]);

    expect(stories).toMatchObject([{ storyId: 'a', imageHash: null, error: 'Boom' }]);
  });

  it('leaves out a story that is gone, and one that was skipped and has no image', () => {
    expect(captured({ ...none, storyId: 'a', state: 'removed', review: 'pending' })).toEqual([]);
    expect(captured({ ...none, storyId: 'a', state: 'skipped', baselineHash: null })).toEqual([]);
  });
});
