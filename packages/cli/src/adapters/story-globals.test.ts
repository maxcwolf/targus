import { describe, expect, it } from 'vitest';

import { StoryGlobals } from './story-globals.ts';

function updated(initialGlobals: unknown, userGlobals: unknown) {
  return { type: 'globalsUpdated', args: [{ initialGlobals, userGlobals }] };
}

describe('StoryGlobals', () => {
  it('has nothing to change for the project itself, before the app has said anything', () => {
    expect(new StoryGlobals().update({})).toBeNull();
  });

  it('changes only what differs from the globals in force', () => {
    const globals = new StoryGlobals();
    globals.observe(updated({ theme: 'light', locale: 'en' }, { theme: 'light', locale: 'fr' }));

    expect(globals.update({ theme: 'dark' })).toEqual({ theme: 'dark', locale: 'en' });
    expect(globals.update({ locale: 'fr' })).toBeNull();
  });

  it('puts back a global that has no initial value', () => {
    const globals = new StoryGlobals();
    globals.observe(updated({ theme: 'light' }, { theme: 'light', density: 'compact' }));

    expect(globals.update({})).toEqual({ density: '_undefined_' });
  });

  it('reads a value that telejson sent as a reference, and compares it by content', () => {
    const globals = new StoryGlobals();
    const user = '_duplicate_["args","0","initialGlobals"]';
    globals.observe(updated({ size: { width: 1 } }, user));

    expect(globals.update({ size: { width: 1 } })).toBeNull();
  });

  it('ignores other events, and one it cannot read', () => {
    const globals = new StoryGlobals();
    globals.observe({ type: 'setGlobals', args: [{ globals: { theme: 'dark' } }] });
    globals.observe({ type: 'globalsUpdated', args: ['dark'] });

    expect(globals.update({})).toBeNull();
  });
});
