import type { Snapshot } from '@targus/core/browser';
import { describe, expect, it } from 'vitest';

import { initialSnapshots } from '../../test/fixtures.ts';
import {
  componentTitle,
  fullStoryName,
  groupByTitle,
  matchesQuery,
  withSiblingTitles,
} from './stories.ts';

const [template] = initialSnapshots();
if (!template) throw new Error('fixture missing');
const story = (storyId: string, fields: Partial<Snapshot> = {}): Snapshot => ({
  ...template,
  id: `${storyId}-${fields.variant ?? 'default'}`,
  storyId,
  title: 'Button',
  name: storyId.split('--')[1] ?? null,
  ...fields,
});

describe('names', () => {
  it('names a story by its component, name and variant', () => {
    expect(fullStoryName(story('button--primary'))).toBe('Button / primary');
    expect(fullStoryName(story('button--primary', { variant: 'dark-ax5' }))).toBe(
      'Button / primary (Dark · Text size AX5)',
    );
    expect(componentTitle(story('plain', { title: null }))).toBe('plain');
  });
});

describe('groupByTitle', () => {
  it('groups by title, falling back to the story id prefix', () => {
    expect(groupByTitle(initialSnapshots()).map((group) => group.title)).toEqual([
      'Avatar',
      'Button',
      'Card',
      'legacy',
      'Text',
      'Chart',
      'Spinner',
    ]);
  });

  it('keeps a removed story without a title in its component, in the order of the build', () => {
    const removed = story('button--b', { title: null, name: null, state: 'removed' });
    const groups = groupByTitle(
      withSiblingTitles([story('button--a'), removed, story('button--c')]),
    );

    expect(groups.map((group) => [group.title, group.snapshots.map((s) => s.storyId)])).toEqual([
      ['Button', ['button--a', 'button--b', 'button--c']],
    ]);
  });
});

describe('matchesQuery', () => {
  it('finds every word in the title, name, id or variant, whatever the case', () => {
    const dark = story('screens-pay--default', {
      title: 'Screens/Pay',
      name: 'Default',
      variant: 'dark',
    });
    for (const query of ['', 'pay', 'DARK default', 'screens-pay--', ' pay  dark ']) {
      expect(matchesQuery(dark, query)).toBe(true);
    }
    expect(matchesQuery(dark, 'pay light')).toBe(false);
  });
});
