import { describe, expect, it } from 'vitest';

import { hash, libraryStory, mainBuild } from '../../test/fixtures.ts';
import { badgeOf, noteOf } from './story-state.ts';

const story = (fields: Partial<Parameters<typeof libraryStory>[0]>) =>
  libraryStory({ storyId: 'button--primary', ...fields });

describe('badgeOf', () => {
  it('shows the state that matters most among the variants', () => {
    const variants = [story({ state: 'new' }), story({ state: 'error' }), story({})];
    expect(badgeOf('captured', { variants })).toBe('error');
    expect(badgeOf('captured', { variants: [story({ state: 'changed' })] })).toBe('changed');
  });

  it('says nothing of what is as it was, or of a server that names no state', () => {
    for (const state of ['unchanged', 'skipped', null] as const) {
      expect(badgeOf('captured', { variants: [story({ state })] })).toBeUndefined();
    }
  });

  it('leaves a change out of the accepted library, which does not show it', () => {
    expect(badgeOf('accepted', { variants: [story({ state: 'changed' })] })).toBeUndefined();
    expect(badgeOf('accepted', { variants: [story({ state: 'unstable' })] })).toBe('unstable');
  });
});

const older = 'The picture is the one accepted last.';

describe('noteOf in the accepted library', () => {
  it.each([
    [{ state: 'error' }, `This story failed to render in build 11. ${older}`],
    [
      { state: 'unstable' },
      `Captures of this story differed between attempts in build 11. ${older}`,
    ],
    [
      { state: 'changed', review: 'pending' },
      `This story changed in build 11, and nobody has accepted that yet. ${older}`,
    ],
    [
      { state: 'changed', review: 'denied' },
      `The change of this story in build 11 was denied. ${older}`,
    ],
    [{ state: 'changed', review: 'approved' }, null],
    [
      { state: 'removed' },
      'This story is no longer in build 11. It stays here until a reviewer confirms that it is gone.',
    ],
    [{ state: 'unchanged' }, null],
  ] as const)('of a story that is %o', (fields, note) => {
    expect(noteOf('accepted', story(fields), mainBuild)).toBe(note);
  });
});

describe('noteOf what a build captured', () => {
  it.each([
    [{ state: 'error', imageHash: hash('1') }, `This story failed to render in build 11. ${older}`],
    [{ state: 'error', imageHash: null }, 'This story failed to render in build 11.'],
    [
      { state: 'unstable' },
      'Captures of this story differed between attempts in build 11. This is one of them.',
    ],
    [{ state: 'skipped' }, `This story was left out of build 11 on purpose. ${older}`],
    [
      { state: 'skipped', error: 'no theme' },
      `This story failed to render in build 11 in another variant. ${older}`,
    ],
    [
      { state: 'changed', review: 'pending' },
      'This story changed in build 11, and nobody has reviewed that yet.',
    ],
    [
      { state: 'changed', review: 'denied' },
      'The change of this story in build 11 was denied. This is the change.',
    ],
    [{ state: 'changed', review: 'approved' }, null],
    [
      { state: 'new', review: 'pending' },
      'This story is new in build 11, and nobody has reviewed it yet.',
    ],
    [{ state: 'new', review: 'denied' }, 'This story is new in build 11, and was denied.'],
    [{ state: 'new', review: 'approved' }, null],
  ] as const)('of a story that is %o', (fields, note) => {
    expect(noteOf('captured', story(fields), mainBuild)).toBe(note);
  });
});
