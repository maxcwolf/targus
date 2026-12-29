import type { SubmitResultsResponse } from '@targus/core';

import type { RunBuildOutput } from './run-build.ts';

const sha = 'a'.repeat(40);
const mergeBaseSha = 'b'.repeat(40);

type Summary = SubmitResultsResponse['summary'];

/** Test-only: what `runBuild` answers for a pull request's build with three changes to review. */
export function fakeOutput(
  overrides: Partial<RunBuildOutput> = {},
  summary: Partial<Summary> = {},
): RunBuildOutput {
  return {
    build: { id: 'b1', number: 7 },
    request: {
      ...{ sha, branch: 'feature/x', prNumber: 3, mergeBaseSha, ancestors: ['c'.repeat(40)] },
      olderAncestors: [],
      ...{ trigger: 'pr', device: 'iPhone 16', appearance: 'light', platform: 'ios', target: '' },
      ...{ runtime: null, ciUrl: null, cliVersion: null, pixelRatio: null },
      ...{ notMeasured: null, snapshots: [] },
    },
    baselineBuildId: 'b0',
    baselineBuild: { number: 6, sha: mergeBaseSha },
    results: [],
    uploaded: [],
    skipped: [],
    counts: {
      ...{ unchanged: 10, changed: 2, new: 1, removed: 0, unstable: 1, error: 0, skipped: 0 },
      quarantined: 0,
    },
    response: {
      build: { id: 'b1', number: 7 },
      summary: {
        ...{ status: 'pending', conclusion: null },
        ...{ pendingCount: 3, deniedCount: 0, errorCount: 0 },
        ...summary,
      },
      reviewUrl: 'https://targus.test/builds/b1',
      checkRun: { id: 42 },
      checkRunMissing: null,
    },
    ...overrides,
  };
}
