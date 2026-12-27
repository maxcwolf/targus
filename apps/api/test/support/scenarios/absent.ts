import type { Scenario } from './run-scenario.ts';
import { firstBuild, noChange, same } from './steps.ts';

// Stories that are gone.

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
        check: '8 removed snapshots awaiting review',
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
        check: '8 removed snapshots awaiting review',
        states: states(4, 12, 'removed pending'),
        approve: 'all',
      },
      {
        name: 'merged',
        on: 'd',
        from: 'a',
        stories: many(4),
        baseline: 'first',
        status: 'accepted',
        check: 'All visual changes approved, 8 removed',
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
        check: '8 removed snapshots awaiting review',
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
  {
    name: 'approving some of a mass removal does not let the others pass in the next build',
    steps: [
      firstBuild(many(10)),
      {
        name: 'lost most',
        on: 'b',
        from: 'a',
        stories: many(2),
        baseline: 'first',
        status: 'pending',
        check: '8 removed snapshots awaiting review',
        states: states(2, 10, 'removed pending'),
        approve: ['story-12', 'story-13', 'story-14', 'story-15'],
        deny: ['story-16', 'story-17', 'story-18'],
      },
      {
        name: 'the same again, and one fewer',
        on: 'c',
        from: 'b',
        stories: many(1),
        baseline: 'lost most',
        status: 'pending',
        check: '4 removed snapshots awaiting review, 5 removed',
        states: {
          'story-10': same,
          'story-11': 'removed approved',
          'story-16': 'removed pending',
          'story-17': 'removed pending',
          'story-18': 'removed pending',
          'story-19': 'removed pending',
        },
      },
    ],
  },
];
