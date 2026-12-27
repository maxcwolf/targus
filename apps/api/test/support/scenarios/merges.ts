import type { Scenario } from './run-scenario.ts';
import { added, allApproved, approved, firstBuild, kit, noChange, pending, same } from './steps.ts';

// Which build is compared with which, as branches are opened, pushed to and merged.

export const mainAfterMerges: readonly Scenario[] = [
  {
    name: 'branches from one commit are each compared with it, and merge without a review',
    steps: [
      firstBuild(kit),
      {
        name: 'pull request 1',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: { button: 'blue', card: 'plain' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: pending, card: same },
        approve: 'all',
      },
      {
        name: 'pull request 2',
        on: 'c',
        from: 'a',
        pr: 2,
        stories: { button: 'red', card: 'bold' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: same, card: pending },
        approve: 'all',
      },
      {
        name: 'merge of 1',
        on: 'd',
        from: 'a',
        stories: { button: 'blue', card: 'plain' },
        baseline: 'first',
        ...allApproved,
        states: { button: approved, card: same },
      },
      {
        name: 'merge of 2',
        on: 'e',
        from: 'da',
        stories: { button: 'blue', card: 'bold' },
        baseline: 'merge of 1',
        ...allApproved,
        states: { button: same, card: approved },
      },
    ],
  },
  {
    name: 'a squash merge carries the approval, even with a few pixels of noise',
    steps: [
      firstBuild(kit),
      {
        name: 'pull request',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: { button: 'blue', card: 'plain' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: pending, card: same },
        approve: 'all',
      },
      {
        name: 'next push',
        on: 'c',
        from: 'a',
        pr: 1,
        stories: { button: 'blue~1', card: 'plain~1' },
        baseline: 'first',
        ...allApproved,
        states: { button: approved, card: same },
      },
      // The branch's commits are not in the history of the squashed commit.
      {
        name: 'squashed',
        on: 'd',
        from: 'a',
        stories: { button: 'blue~2', card: 'plain' },
        baseline: 'first',
        ...allApproved,
        states: { button: approved, card: same },
      },
    ],
  },
  {
    name: 'a story that waits, errored or was denied keeps its image and holds no other back',
    steps: [
      firstBuild({ button: 'red', card: 'plain', badge: 'one', title: 'thin' }),
      {
        name: 'main',
        on: 'b',
        from: 'a',
        stories: { button: 'blue', card: 'bold', badge: '!', title: 'thick' },
        baseline: 'first',
        status: 'failed',
        check: '1 snapshot failed to render',
        states: { button: pending, card: pending, badge: 'error pending', title: pending },
        approve: ['button'],
        deny: ['card'],
      },
      {
        name: 'pull request',
        on: 'c',
        from: 'ba',
        pr: 1,
        stories: { button: 'blue', card: 'plain', badge: 'one', title: 'thin' },
        baseline: 'main',
        ...noChange,
        states: { button: same, card: same, badge: same, title: same },
      },
    ],
  },
];

export const noMainBaseline: readonly Scenario[] = [
  {
    name: 'a pull request without a baseline is compared with its own last build',
    steps: [
      {
        name: 'opened',
        on: 'b',
        from: '9',
        pr: 7,
        stories: kit,
        baseline: null,
        status: 'pending',
        check: 'No baseline yet: 2 new snapshots awaiting review',
        states: { button: 'new pending', card: 'new pending' },
        approve: 'all',
      },
      {
        name: 'pushed',
        on: 'c',
        from: '9',
        pr: 7,
        stories: { ...kit, button: 'blue' },
        baseline: 'opened',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: pending, card: same },
        approve: 'all',
      },
      { ...firstBuild({ title: 'thin' }), name: 'first' },
      // Both stories are new to the default branch, and were approved on the pull request.
      {
        name: 'merged',
        on: 'd',
        from: 'a',
        stories: { ...kit, button: 'blue', title: 'thin' },
        baseline: 'first',
        ...allApproved,
        states: { button: added, card: added, title: same },
      },
    ],
  },
];
