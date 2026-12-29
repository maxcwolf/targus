import type { Scenario } from './run-scenario.ts';
import { added, firstBuild, kit, noChange, pending, same } from './steps.ts';

// What nothing has been accepted for yet: a new project, and a new target of one.

export const firstBuilds: readonly Scenario[] = [
  {
    name: 'the first build of the default branch is the baseline without a review',
    steps: [
      firstBuild(kit),
      {
        name: 'pull request',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: { button: 'red', card: 'bold', badge: 'new' },
        baseline: 'first',
        status: 'pending',
        check: '2 changes awaiting review',
        states: { button: same, card: pending, badge: 'new pending' },
      },
      // Only the first build: a later story of the default branch is reviewed.
      {
        name: 'main',
        on: 'c',
        from: 'a',
        stories: { ...kit, badge: 'new' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: same, card: same, badge: 'new pending' },
      },
    ],
  },
  {
    name: 'a story that errors in the first build does not hold the others back',
    steps: [
      {
        ...firstBuild(kit),
        stories: { button: 'red', card: '!' },
        status: 'failed',
        check: '1 snapshot failed to render',
        states: { button: added, card: 'error pending' },
      },
      {
        name: 'fixed',
        on: 'b',
        from: 'a',
        stories: kit,
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: same, card: 'new pending' },
      },
    ],
  },
  {
    name: 'a branch older than the first build is not asked for the same images',
    steps: [
      firstBuild(kit),
      {
        name: 'old branch',
        on: 'b',
        from: '9',
        pr: 1,
        stories: { ...kit, badge: 'new' },
        baseline: null,
        status: 'pending',
        check: 'No baseline yet: 1 new snapshot awaiting review',
        states: { button: added, card: added, badge: 'new pending' },
      },
    ],
  },
];

export const targets: readonly Scenario[] = [
  {
    name: 'each target has a first build, a baseline and a check of its own',
    steps: [
      firstBuild(kit),
      { ...firstBuild({ button: 'dark red', card: 'dark' }), name: 'first dark', target: 'dark' },
      {
        name: 'dark pull request',
        on: 'b',
        from: 'a',
        pr: 1,
        target: 'dark',
        stories: { button: 'dark blue', card: 'dark' },
        baseline: 'first dark',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: pending, card: same },
      },
      {
        name: 'pull request',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: kit,
        baseline: 'first',
        ...noChange,
        states: { button: same, card: same },
      },
    ],
  },
  {
    name: 'another device keeps the baselines, and a commit shows both of its devices',
    steps: [
      firstBuild(kit),
      {
        name: 'phone',
        on: 'b',
        from: 'a',
        pr: 1,
        stories: { ...kit, button: 'blue' },
        baseline: 'first',
        status: 'pending',
        check: '1 change awaiting review',
        states: { button: pending, card: same },
      },
      {
        name: 'other phone',
        on: 'b',
        from: 'a',
        pr: 1,
        device: 'iPhone 16e',
        stories: kit,
        baseline: 'first',
        status: 'passed',
        check: '1 change awaiting review',
        states: { button: same, card: same },
      },
    ],
  },
];
