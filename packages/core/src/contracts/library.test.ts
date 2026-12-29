import { describe, expect, it } from 'vitest';

import { GetLibraryQuery, GetLibraryResponse } from './index.ts';

describe('GetLibraryQuery', () => {
  it('takes a branch or a build, and refuses an empty one', () => {
    const query = { platform: 'ios', target: '', branch: 'feature/x', build: 'build-1' };

    expect(GetLibraryQuery.parse(query)).toEqual(query);
    expect(GetLibraryQuery.parse({ build: 'b', basis: 'accepted' }).basis).toBe('accepted');
    expect(GetLibraryQuery.safeParse({ build: 'b', basis: 'any' }).success).toBe(false);
    expect(GetLibraryQuery.safeParse({ branch: '' }).success).toBe(false);
    expect(GetLibraryQuery.safeParse({ build: '' }).success).toBe(false);
  });
});

describe('GetLibraryResponse', () => {
  it('reads the answer of a server that knows only the accepted library', () => {
    const imageHash = 'a'.repeat(64);
    const story = { storyId: 'a', variant: 'default', title: null, name: null, imageHash };
    const response = { platform: null, platforms: [], build: null, stories: [story] };

    expect(GetLibraryResponse.parse(response)).toEqual({
      ...response,
      basis: 'accepted',
      target: '',
      targets: [],
      builds: [],
      branches: [],
      stories: [
        {
          ...story,
          snapshotId: null,
          state: null,
          review: null,
          error: null,
          width: null,
          height: null,
        },
      ],
    });
  });
});
