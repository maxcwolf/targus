import type { LibraryStory } from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { hash } from '../../test/fixtures.ts';
import {
  findStory,
  matchesQuery,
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

describe('matchesQuery', () => {
  it('matches every word against the title, name, id and variant', () => {
    expect(matchesQuery(story('card--open', 'iPad'), 'ipad CARD')).toBe(true);
    expect(matchesQuery(story('card--open', 'iPad'), 'ipad button')).toBe(false);
    expect(matchesQuery(story('card--open'), '')).toBe(true);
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

  it('has a view only for a story', () => {
    expect(validateLibrarySearch({ view: 'compare' })).toEqual({});
  });
});
