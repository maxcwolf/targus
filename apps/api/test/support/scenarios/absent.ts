import type { Scenario } from './run-scenario.ts';
import { firstBuild, kit, noChange, pending, same } from './steps.ts';

// Stories a build has no capture of, or whose capture does not count.

const many = (count: number): Record<string, string> =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [`story-${String(i + 10)}`, `n${i}`]));
/** The states of the first `kept` of `count` stories, and what became of the others. */
const states = (kept: number, count: number, gone: string): Record<string, string> =>
  Object.fromEntries(Object.keys(many(count)).map((id, i) => [id, i < kept ? same : gone]));

export const removals: readonly Scenario[] = [
  {
    name: 'a few removed stories need no review, and the check says how many',
    steps: [
      firstBuild(many(12)),
      {
        name: 'two fewer',
        on: 'b',
        from: 'a',
        stories: many(10),
        baseline: 'first',
        status: 'passed',
        check: 'No visual changes, 2 removed',
        states: states(10, 12, 'removed approved'),
      },
      {
        name: 'after',
        on: 'c',
        from: 'b',
        stories: many(10),
        baseline: 'two fewer',
        ...noChange,
        states: states(10, 10, ''),
      },
    ],
  },
  {
    name: 'losing most stories waits for a reviewer, once',
    steps: [
      firstBuild(many(12)),
      {
        name: 'broken glob',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: many(4),
        baseline: 'first',
        status: 'pending',
        check: '8 changes awaiting review, 8 removed',
        states: states(4, 12, 'removed pending'),
      },
      {
        name: 'on purpose',
        on: 'c',
        from: 'a',
        pr: 1,
        stories: many(4),
        baseline: 'first',
        status: 'pending',
        check: '8 changes awaiting review, 8 removed',
        states: states(4, 12, 'removed pending'),
        approve: 'all',
      },
      {
        name: 'merged',
        on: 'd',
        from: 'a',
        stories: many(4),
        baseline: 'first',
        status: 'passed',
        check: 'No visual changes, 8 removed',
        states: states(4, 12, 'removed approved'),
      },
    ],
  },
  {
    name: 'a removal that waits or was denied leaves the stories in the baseline',
    steps: [
      firstBuild(many(12)),
      {
        name: 'broken glob',
        on: 'b',
        from: 'a',
        stories: many(4),
        baseline: 'first',
        status: 'pending',
        check: '8 changes awaiting review, 8 removed',
        states: states(4, 12, 'removed pending'),
        deny: ['story-14'],
      },
      {
        name: 'repaired',
        on: 'c',
        from: 'b',
        stories: many(12),
        baseline: 'broken glob',
        ...noChange,
        states: states(12, 12, ''),
      },
    ],
  },
];

export const leftOut: readonly Scenario[] = [
  {
    name: 'a story left out of a run keeps its baseline',
    steps: [
      firstBuild(kit),
      {
        name: 'filtered',
        on: 'b',
        from: 'a',
        stories: { button: 'red' },
        skipped: { card: 'filter' },
        baseline: 'first',
        ...noChange,
        check: `${noChange.check}, partial build`,
        states: { button: same, card: 'skipped approved' },
      },
      {
        name: 'whole again',
        on: 'c',
        from: 'b',
        stories: { button: 'red', card: 'bold' },
        baseline: 'filtered',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: same, card: pending },
      },
    ],
  },
  {
    name: 'an image outlives the builds that left its story out as not affected',
    steps: [
      firstBuild(kit),
      {
        name: 'pull request',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: { button: 'blue' },
        skipped: { card: 'unaffected' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review, 1 not affected',
        states: { button: pending, card: 'skipped approved' },
        approve: 'all',
      },
      {
        name: 'merged',
        on: 'c',
        from: 'b',
        stories: {},
        skipped: { button: 'unaffected', card: 'unaffected' },
        baseline: 'pull request',
        ...noChange,
        check: `${noChange.check}, 2 not affected`,
        states: { button: 'skipped approved', card: 'skipped approved' },
      },
      {
        name: 'after',
        on: 'd',
        from: 'c',
        stories: { button: 'blue', card: 'bold' },
        baseline: 'merged',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: same, card: pending },
      },
    ],
  },
  {
    name: 'a partial run of the default branch is not its first build',
    steps: [
      {
        name: 'some',
        on: 'a',
        stories: { button: 'red' },
        skipped: { card: 'filter' },
        baseline: null,
        status: 'pending',
        check: 'No baseline yet: 1 new story awaiting review, partial build',
        states: { button: 'new pending' },
      },
      { ...firstBuild(kit), name: 'all' },
    ],
  },
  {
    name: 'a quarantined story does not decide the check',
    steps: [
      firstBuild({ clock: 'noon', button: 'red' }),
      {
        name: 'pull request',
        on: 'b',
        from: 'a',
        pr: 1,
        quarantine: ['clock'],
        stories: { clock: 'one', button: 'red' },
        baseline: 'first',
        status: 'passed',
        check: 'Nothing to review, 1 quarantined',
        states: { clock: pending, button: same },
      },
      {
        name: 'broken',
        on: 'c',
        from: 'a',
        pr: 1,
        stories: { clock: '!', button: 'blue' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review, 1 quarantined',
        states: { clock: 'error pending', button: pending },
        approve: 'all',
      },
    ],
  },
];
