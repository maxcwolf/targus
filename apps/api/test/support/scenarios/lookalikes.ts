import type { Scenario, Step } from './run-scenario.ts';
import { added, allApproved, approved, firstBuild, kit, pending, same } from './steps.ts';

// Several images approved in place of one baseline, each captured again with some noise (ADR 0056).

type Place = Pick<Step, 'name' | 'on' | 'pr' | 'target'>;

const waits = { status: 'pending', check: '1 change awaiting review' } as const;

/** A build compared with the first one, whose button is captured as `button`. */
const withButton = (button: string, place: Place) =>
  ({ ...place, from: 'a', stories: { ...kit, button }, baseline: 'first' }) as const;

/** The button has a colour nobody has seen yet, and a reviewer approves it. */
const newColour = (button: string, place: Place): Step => ({
  ...withButton(button, place),
  ...waits,
  states: { button: pending, card: same },
  approve: 'all',
});

/** The button passes as a colour that was approved. */
const knownColour = (button: string, place: Place): Step => ({
  ...withButton(button, place),
  ...allApproved,
  states: { button: approved, card: same },
});

/** A build that adds a badge to the stories of the target's first build. */
const withBadge = (badge: string, { target = '', ...place }: Place) =>
  ({
    ...place,
    target,
    from: 'a',
    stories: { ...kit, badge },
    baseline: target === '' ? 'first' : `first ${target}`,
  }) as const;

const newBadge = (badge: string, place: Place): Step => ({
  ...withBadge(badge, place),
  ...waits,
  states: { button: same, card: same, badge: 'new pending' },
  approve: 'all',
});

const knownBadge = (badge: string, place: Place): Step => ({
  ...withBadge(badge, place),
  ...allApproved,
  states: { button: same, card: same, badge: added },
});

const target = 'tablet';

export const lookalikes: readonly Scenario[] = [
  {
    name: 'a story approved on two targets passes on both, on the pull request and once merged',
    steps: [
      firstBuild(kit),
      { ...firstBuild(kit), name: 'first tablet', target },
      newBadge('small', { name: 'phone', on: 'b', pr: 1 }),
      newBadge('large', { name: 'tablet', on: 'b', pr: 1, target }),
      knownBadge('small~1', { name: 'phone, next push', on: 'c', pr: 1 }),
      knownBadge('large~1', { name: 'tablet, next push', on: 'c', pr: 1, target }),
      knownBadge('small~2', { name: 'phone, merged', on: 'd' }),
      knownBadge('large~2', { name: 'tablet, merged', on: 'd', target }),
    ],
  },
  {
    name: 'two pull requests that change one story each keep what was approved in them',
    steps: [
      firstBuild(kit),
      newColour('blue', { name: 'blue', on: 'b', pr: 1 }),
      newColour('green', { name: 'green', on: 'c', pr: 2 }),
      knownColour('blue~1', { name: 'blue, next push', on: 'd', pr: 1 }),
      knownColour('green~1', { name: 'green, next push', on: 'e', pr: 2 }),
      knownColour('blue~2', { name: 'blue, merged', on: 'f' }),
    ],
  },
  {
    name: 'a denial withdraws the approval the capture passed by, and no other',
    steps: [
      firstBuild(kit),
      newColour('blue', { name: 'blue', on: 'b', pr: 1 }),
      newColour('green', { name: 'green', on: 'c', pr: 2 }),
      {
        ...knownColour('blue~1', { name: 'blue, next push', on: 'd', pr: 1 }),
        deny: ['button'],
      },
      knownColour('green~1', { name: 'green, next push', on: 'e', pr: 2 }),
      {
        ...newColour('blue~2', { name: 'blue, after the denial', on: 'f', pr: 1 }),
        approve: [],
      },
    ],
  },
];
