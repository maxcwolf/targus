import type { Step } from './run-scenario.ts';

// What the scenarios share: the outcomes most of them expect, and the build most of them start with.

export const same = 'unchanged approved';
export const pending = 'changed pending';
export const approved = 'changed approved';
export const added = 'new approved';
export const noChange = { status: 'passed', check: 'No visual changes' } as const;
export const allApproved = { status: 'accepted', check: 'All visual changes approved' } as const;

/** The first main build, on commit `a`, which accepts `stories` as they are. */
export function firstBuild(stories: Step['stories']): Step {
  const count = Object.keys(stories).length;
  const noun = count === 1 ? 'snapshot is' : 'snapshots are';
  return {
    name: 'first',
    on: 'a',
    stories,
    baseline: null,
    status: 'accepted',
    check: `First build: ${count} ${noun} now the baseline`,
    states: Object.fromEntries(Object.keys(stories).map((story) => [story, added])),
  };
}

export const kit = { button: 'red', card: 'plain' };
