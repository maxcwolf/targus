import { describe, expect, it } from 'vitest';

import { readCiJob, type CiEnv, type CiJob } from './ci-jobs.ts';

const sha = 'a'.repeat(40);

interface Case {
  readonly name: string;
  readonly env: CiEnv;
  readonly job: CiJob;
}

const onDefaultBranch: CiEnv = {
  ...{ GITHUB_EVENT_NAME: 'workflow_run', GITHUB_REF: 'refs/heads/main', GITHUB_REF_NAME: 'main' },
};

const cases: readonly Case[] = [
  {
    name: 'GitHub Actions on a pull request',
    env: {
      GITHUB_REF: 'refs/pull/12/merge',
      GITHUB_REF_NAME: '12/merge',
      GITHUB_HEAD_REF: 'feature/x',
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'example-org/example-app',
      GITHUB_RUN_ID: '99',
      githubPullRequest: { number: 12, headSha: sha },
    },
    job: {
      branch: 'feature/x',
      prNumber: 12,
      commit: sha,
      url: 'https://github.com/example-org/example-app/actions/runs/99',
    },
  },
  {
    name: 'GitHub Actions on pull_request_target, whose ref is the base branch',
    env: {
      GITHUB_REF: 'refs/heads/main',
      GITHUB_REF_NAME: 'main',
      GITHUB_HEAD_REF: 'feature/x',
      githubPullRequest: { number: 12, headSha: sha },
    },
    job: { branch: 'feature/x', prNumber: 12, commit: sha },
  },
  {
    name: 'GitHub Actions on workflow_run, whose ref is the default branch, after a push to it',
    env: {
      ...onDefaultBranch,
      githubWorkflowRun: { event: 'push', branch: 'main', headSha: sha },
    },
    job: { branch: 'main', commit: sha, isElsewhere: true },
  },
  {
    name: 'GitHub Actions on workflow_run after a pull request',
    env: {
      ...onDefaultBranch,
      githubWorkflowRun: {
        ...{ event: 'pull_request', branch: 'feat', headSha: sha, prNumber: 7 },
      },
    },
    job: { branch: 'feat', prNumber: 7, commit: sha, isElsewhere: true },
  },
  {
    name: 'GitHub Actions on workflow_run after a workflow_run, which says nothing of the first one',
    env: {
      ...onDefaultBranch,
      githubWorkflowRun: { event: 'workflow_run', branch: 'main', headSha: sha },
    },
    job: { branch: 'main', commit: sha, isElsewhere: true, codeFrom: 'workflow_run' },
  },
  {
    name: 'CircleCI',
    env: {
      CIRCLE_BRANCH: 'feature/x',
      CIRCLE_PULL_REQUEST: 'https://github.com/example-org/example-app/pull/5',
      CIRCLE_SHA1: sha,
      CIRCLE_BUILD_URL: 'https://circleci.com/gh/example-org/example-app/3',
    },
    job: {
      branch: 'feature/x',
      prNumber: 5,
      isOfOwnBranch: true,
      commit: sha,
      url: 'https://circleci.com/gh/example-org/example-app/3',
    },
  },
  {
    name: 'Bitrise',
    env: {
      BITRISE_GIT_BRANCH: 'feature/x',
      BITRISE_PULL_REQUEST: '8',
      BITRISE_GIT_COMMIT: sha,
      BITRISE_BUILD_URL: 'https://app.bitrise.io/build/1',
    },
    job: {
      branch: 'feature/x',
      prNumber: 8,
      commit: sha,
      url: 'https://app.bitrise.io/build/1',
    },
  },
  {
    name: 'Buildkite without a pull request, on a commit it does not name',
    env: {
      BUILDKITE_BRANCH: 'main',
      BUILDKITE_PULL_REQUEST: 'false',
      BUILDKITE_COMMIT: 'HEAD',
      BUILDKITE_BUILD_URL: 'https://buildkite.com/example-org/app/builds/4',
    },
    job: { branch: 'main', url: 'https://buildkite.com/example-org/app/builds/4' },
  },
  {
    name: 'Codemagic',
    env: {
      CM_BRANCH: 'feature/x',
      CM_PULL_REQUEST_NUMBER: '3',
      CM_COMMIT: sha,
      CM_PROJECT_ID: 'p1',
      CM_BUILD_ID: 'b2',
    },
    job: {
      branch: 'feature/x',
      prNumber: 3,
      commit: sha,
      url: 'https://codemagic.io/app/p1/build/b2',
    },
  },
  { name: 'Codemagic without its ids', env: { CM_BRANCH: 'main' }, job: { branch: 'main' } },
  { name: 'EAS', env: { EAS_BUILD_GIT_COMMIT_HASH: sha }, job: { commit: sha } },
  {
    name: 'GitLab CI on a GitHub pull request',
    env: {
      CI_COMMIT_REF_NAME: 'feature/x',
      CI_EXTERNAL_PULL_REQUEST_IID: '21',
      CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_NAME: 'feature/x',
      CI_EXTERNAL_PULL_REQUEST_SOURCE_BRANCH_SHA: sha,
      CI_JOB_URL: 'https://gitlab.com/example-org/app/-/jobs/1',
    },
    job: {
      branch: 'feature/x',
      prNumber: 21,
      commit: sha,
      url: 'https://gitlab.com/example-org/app/-/jobs/1',
    },
  },
  {
    name: 'GitLab CI on a merge request, whose number is not a GitHub one',
    env: {
      ...{ CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'feature/x', CI_COMMIT_REF_NAME: 'other' },
      CI_MERGE_REQUEST_SOURCE_PROJECT_PATH: 'example-org/app',
      CI_MERGE_REQUEST_PROJECT_PATH: 'example-org/app',
    },
    job: { branch: 'feature/x' },
  },
  {
    name: 'GitLab CI on a merge request from a fork',
    env: {
      CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'main',
      CI_MERGE_REQUEST_SOURCE_PROJECT_PATH: 'somebody/app',
      CI_MERGE_REQUEST_PROJECT_PATH: 'example-org/app',
    },
    job: { branch: 'main', codeFrom: 'somebody/app' },
  },
  {
    name: 'GitLab CI on a merge request that does not say where it is from',
    env: {
      CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'main',
      CI_MERGE_REQUEST_PROJECT_PATH: 'example-org/app',
    },
    job: { branch: 'main', codeFrom: 'merge_request' },
  },
  { name: 'GitLab CI on a tag', env: { CI_COMMIT_REF_NAME: 'v1' }, job: { branch: 'v1' } },
  {
    name: 'an EAS build made in a GitHub Actions job',
    env: { GITHUB_REF: 'refs/heads/main', EAS_BUILD_GIT_COMMIT_HASH: sha },
    job: { branch: 'main' },
  },
  { name: 'no CI', env: { CIRCLE_BRANCH: ' ' }, job: {} },
];

describe('readCiJob', () => {
  it.each(cases)('$name', ({ env, job }) => {
    const known = Object.entries(readCiJob(env)).filter(([, value]) => value !== undefined);

    expect(Object.fromEntries(known)).toEqual(job);
  });
});
