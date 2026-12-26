import type { LibraryStory } from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { hash } from '../../test/fixtures.ts';
import {
  findStory,
  matchesSearch,
  storyEntries,
  storyTitle,
  validateLibrarySearch,
} from './stories.ts';

function story(storyId: string, variant = 'default', title: string | null = 'Forms/Card') {
  return { storyId, variant, title, name: 'Open', imageHash: hash('1') } satisfies LibraryStory;
}

describe('storyEntries', () => {
  it('makes one entry per story, with its default variant first', () => {
    const [dark, plain, other] = [story('a--b', 'dark'), story('a--b'), story('a--c', 'dark')];

    expect(storyEntries([dark, other, plain])).toEqual([
      { storyId: 'a--b', title: 'Forms/Card', name: 'Open', main: plain, variants: [plain, dark] },
      { storyId: 'a--c', title: 'Forms/Card', name: 'Open', main: other, variants: [other] },
    ]);
  });
});

describe('findStory', () => {
  const entries = storyEntries([story('a--b'), story('a--b', 'dark'), story('a--b-c')]);
  const find = (key: string | undefined) => findStory(entries, key)?.variant;

  it('finds a story by its id, and the variant after a ~', () => {
    expect(find('a--b')).toMatchObject({ storyId: 'a--b', variant: 'default' });
    expect(find('a--b~dark')).toMatchObject({ storyId: 'a--b', variant: 'dark' });
    expect(find('a--b-c')).toMatchObject({ storyId: 'a--b-c' });
  });

  it('opens the story when it no longer has the variant, and finds nothing else', () => {
    expect(find('a--b~ax5')).toMatchObject({ storyId: 'a--b', variant: 'default' });
    expect(find('a--')).toBeUndefined();
    expect(find(undefined)).toBeUndefined();
  });
});

describe('matchesSearch', () => {
  it('matches every word against one variant of the story', () => {
    const [entry] = storyEntries([story('card--open'), story('card--open', 'iPad')]);
    const matches = (query: string) => entry && matchesSearch(entry, query);
    expect(matches('ipad CARD')).toBe(true);
    expect(matches('ipad button')).toBe(false);
    expect(matches('')).toBe(true);
  });
});

describe('storyTitle', () => {
  it('names the variant when it is not the default, and falls back to the id', () => {
    expect(storyTitle(story('a--b'))).toBe('Forms/Card : Open');
    expect(storyTitle(story('a--b', 'dark', null))).toBe('a : Open (dark)');
  });
});

describe('validateLibrarySearch', () => {
  it('keeps a story, a known platform and a known view, and drops anything else', () => {
    const search = { story: 'a', platform: 'web', view: 'compare' };
    expect(validateLibrarySearch(search)).toEqual(search);
    expect(validateLibrarySearch({ platform: 'macos', story: '', view: 'x' })).toEqual({});
    expect(validateLibrarySearch({ platform: 3, story: 4, view: 5 })).toEqual({});
  });

  it('has a view only for a story, or for the Storybook itself', () => {
    expect(validateLibrarySearch({ view: 'compare' })).toEqual({});
    // The link `targus publish` prints.
    const printed = { view: 'interactive', branch: 'feat/x' };
    expect(validateLibrarySearch(printed)).toEqual(printed);
  });

  it('takes a whole commit sha, and no other', () => {
    const sha = '1234567890'.repeat(4);
    expect(validateLibrarySearch({ sha })).toEqual({ sha });
    expect(validateLibrarySearch({ sha: 'abc1234' })).toEqual({});
  });

  it('has a full screen only for a story', () => {
    const search = { story: 'a', view: 'interactive', full: true };
    expect(validateLibrarySearch({ ...search, full: 'true' })).toEqual(search);
    expect(validateLibrarySearch(search)).toEqual(search);
    expect(validateLibrarySearch({ ...search, full: 'false' })).not.toHaveProperty('full');
    expect(validateLibrarySearch({ view: 'interactive', full: 'true' })).not.toHaveProperty('full');
  });
});
