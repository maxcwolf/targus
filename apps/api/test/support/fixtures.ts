import {
  emptyTally,
  fakeClockEpoch,
  type CreateBuildRequest,
  type NewBuild,
  type SnapshotTally,
  type StoryResult,
  type SubmitResultsRequest,
} from '@targus/core';

import type { SnapshotRecord } from '../../src/ports/build-repository.ts';
import type { NewProject, NewProjectToken } from '../../src/ports/project-repository.ts';

/** A full 40-character sha made of one repeated hex digit. */
export const sha = (digit: string): string => digit.repeat(40);

/** A sha256 hex digest made of one repeated hex digit. */
export const imageHash = (digit: string): string => digit.repeat(64);

/** A project token whose hash is `token-hash-<key>`. */
export function newToken(key: string, tokenHash = `token-hash-${key}`): NewProjectToken {
  return { id: `token-${key}`, name: 'Default', tokenHash, hint: 'abcd', createdBy: null };
}

export function newProject(key: string, overrides: Partial<NewProject> = {}): NewProject {
  return {
    id: `project-${key}`,
    newOrgId: `org-${key}`,
    githubOrg: `org-${key}`,
    installationId: null,
    githubAccountId: null,
    repo: `org-${key}/app`,
    name: `App ${key}`,
    defaultBranch: 'main',
    token: newToken(key),
    createdAt: new Date(fakeClockEpoch),
    ...overrides,
  };
}

export function newBuild(
  id: string,
  projectId: string,
  overrides: Partial<NewBuild> = {},
): NewBuild {
  return {
    id,
    projectId,
    sha: sha('a'),
    branch: 'main',
    prNumber: null,
    mergeBaseSha: null,
    baselineBuildId: null,
    trigger: 'main',
    device: 'iPhone 17',
    appearance: 'light',
    platform: 'ios',
    target: '',
    runtime: null,
    ciUrl: null,
    cliVersion: null,
    pixelRatio: null,
    notMeasured: null,
    status: 'in_progress',
    createdAt: fakeClockEpoch,
    completedAt: null,
    checkRunId: null,
    partial: false,
    firstBuild: false,
    abandonedAt: null,
    prunedAt: null,
    ...overrides,
  };
}

/** The diff measurement of a story that was not diffed. */
const notMeasured = {
  diffPixels: null,
  diffThreshold: null,
  diffIncludeAntiAliasing: null,
  ignoredRegions: [],
  clipped: null,
};

export function snapshotRecord(
  id: string,
  buildId: string,
  overrides: Partial<SnapshotRecord> = {},
): SnapshotRecord {
  return {
    id,
    buildId,
    storyId: `story-${id}`,
    variant: 'default',
    title: 'Stories/Example',
    name: `Story ${id}`,
    imageHash: imageHash('1'),
    width: 1179,
    height: 2556,
    baselineHash: null,
    diffHash: null,
    diffRatio: null,
    ...notMeasured,
    state: 'new',
    review: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    blank: false,
    error: null,
    skipReason: null,
    confirmRemoval: false,
    matchedApprovalHash: null,
    ...overrides,
  };
}

/** A CLI result for one story, `new` with an image unless overridden. */
export function storyResult(storyId: string, overrides: Partial<StoryResult> = {}): StoryResult {
  return {
    storyId,
    variant: 'default',
    title: null,
    name: null,
    state: 'new',
    imageHash: imageHash('1'),
    width: 1179,
    height: 2556,
    baselineHash: null,
    diffHash: null,
    diffRatio: null,
    ...notMeasured,
    sizeChanged: false,
    error: null,
    blank: false,
    matchedApprovalHash: null,
    ...overrides,
  };
}

/** A `POST /api/builds/:id/results` body with the limit the test config has. */
export function resultsRequest(
  results: StoryResult[],
  overrides: Partial<SubmitResultsRequest> = {},
): SubmitResultsRequest {
  return { results, skipped: [], durationMs: 1, maxDiffPixels: 20, ...overrides };
}

/** The tally of a build with `counts` snapshots in each state, none of them undecided unless `review` says so. */
export function tallyOf(
  counts: Partial<SnapshotTally['counts']>,
  review: Partial<Omit<SnapshotTally, 'counts'>> = {},
): SnapshotTally {
  return { ...emptyTally, ...review, counts: { ...emptyTally.counts, ...counts } };
}

/** A captured story as `POST /api/builds` reports it. */
export function captured(storyId: string, hash: string): CreateBuildRequest['snapshots'][number] {
  return { storyId, variant: 'default', imageHash: hash, width: 1179, height: 2556 };
}

/** A `POST /api/builds` body for a main build on `onSha` with no merge base. */
export function createBuildRequest(
  onSha: string,
  overrides: Partial<CreateBuildRequest> = {},
): CreateBuildRequest {
  return {
    sha: onSha,
    branch: 'main',
    prNumber: null,
    mergeBaseSha: null,
    ancestors: [],
    olderAncestors: [],
    trigger: 'main',
    device: 'iPhone 17',
    appearance: 'light',
    platform: 'ios',
    target: '',
    runtime: null,
    ciUrl: null,
    cliVersion: '0.5.0',
    pixelRatio: null,
    notMeasured: null,
    snapshots: [],
    ...overrides,
  };
}

/**
 * A `POST /api/builds` body for a pull request's build. Without a baseline its stories wait for a
 * review, where those of a project's first main build are accepted at once.
 */
export function prBuildRequest(
  onSha: string,
  overrides: Partial<CreateBuildRequest> = {},
): CreateBuildRequest {
  const line = { branch: 'feature', prNumber: 3, trigger: 'pr' } as const;
  return createBuildRequest(onSha, { ...line, ...overrides });
}
