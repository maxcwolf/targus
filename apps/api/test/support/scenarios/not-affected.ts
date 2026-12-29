import type { Scenario } from './run-scenario.ts';
import { firstBuild, kit, noChange, pending, same } from './steps.ts';

// Stories `--only-changed` left out, since the change cannot have affected them (ADR 0064).

export const notAffected: readonly Scenario[] = [
  {
    name: 'a story left out as not affected does not wait, also in a second run of the commit',
    steps: [
      firstBuild({ ...kit, list: 'long' }),
      // Compared with an older build than its own: that of the commit it comes from is not done.
      {
        name: 'pull request',
        on: 'c',
        from: 'ba',
        pr: 1,
        stories: { button: 'blue~1', card: '!', list: 'short' },
        baseline: 'first',
        status: 'failed',
        check: '1 snapshot failed to render',
        states: { button: pending, card: 'error pending', list: pending },
      },
      {
        name: 'main',
        on: 'b',
        from: 'a',
        stories: { button: 'blue', card: 'bold', list: 'long' },
        baseline: 'first',
        status: 'pending',
        check: '2 changes awaiting review',
        states: { button: pending, card: pending, list: same },
        approve: 'all',
      },
      {
        name: 'pull request again',
        on: 'c',
        from: 'ba',
        pr: 1,
        stories: { list: 'short' },
        skipped: { button: 'unaffected', card: 'unaffected' },
        baseline: 'main',
        status: 'pending',
        check: '1 change awaiting review, 2 not affected',
        states: { button: 'skipped approved', card: 'skipped approved', list: pending },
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
];
