import { describe, expect, it } from 'vitest';

import {
  commitUnderTest,
  resolveCiContext,
  unprovenBranchNote,
  type CiContext,
  type CiEnv,
  type CiOverrides,
} from './ci-context.ts';

interface Case {
  readonly name: string;
  readonly env: CiEnv;
  readonly overrides?: Partial<CiOverrides>;
  readonly expected: Partial<CiContext>;
}

const cases: readonly Case[] = [
  {
    name: 'CircleCI PR build',
    env: {
      CIRCLE_BRANCH: 'feature/button',
      CIRCLE_PULL_REQUEST: 'https://github.com/example-org/example-app/pull/42',
    },
    expected: { branch: 'feature/button', prNumber: 42, trigger: 'pr' },
  },
  {
    name: 'CircleCI fork PR number',
    env: { CIRCLE_BRANCH: 'pull/7', CIRCLE_PR_NUMBER: '7' },
    expected: { branch: 'pull/7', prNumber: 7, trigger: 'pr' },
  },
  {
    name: 'CircleCI main push',
    env: { CIRCLE_BRANCH: 'main', CIRCLE_PULL_REQUEST: '' },
    expected: { branch: 'main', prNumber: null, trigger: 'main' },
  },
  {
    name: 'CircleCI branch push without a PR',
    env: { CIRCLE_BRANCH: 'feature/wip' },
    expected: { branch: 'feature/wip', prNumber: null, trigger: 'pr' },
  },
  {
    name: 'GitHub Actions pull_request',
    env: {
      GITHUB_HEAD_REF: 'feature/button',
      GITHUB_REF_NAME: '12/merge',
      GITHUB_REF: 'refs/pull/12/merge',
      githubPullRequest: { number: 12, headSha: 'c'.repeat(40) },
    },
    expected: { branch: 'feature/button', prNumber: 12, trigger: 'pr', commit: 'c'.repeat(40) },
  },
  {
    name: 'GitHub Actions push to main',
    env: { GITHUB_HEAD_REF: '', GITHUB_REF_NAME: 'main', GITHUB_REF: 'refs/heads/main' },
    expected: { branch: 'main', prNumber: null, trigger: 'main' },
  },
  {
    name: 'GitHub Actions with only GITHUB_REF',
    env: { GITHUB_REF: 'refs/heads/release/1.2' },
    expected: { branch: 'release/1.2', prNumber: null, trigger: 'pr' },
  },
  {
    name: 'GitHub pull ref without a head ref falls back to git',
    env: { GITHUB_REF: 'refs/pull/3/merge' },
    overrides: { gitBranch: 'local' },
    expected: { branch: 'local', prNumber: 3, trigger: 'pr' },
  },
  {
    name: 'no CI: git branch',
    env: {},
    overrides: { gitBranch: 'main' },
    expected: { branch: 'main', prNumber: null, trigger: 'main' },
  },
  {
    name: 'no CI, detached HEAD',
    env: {},
    overrides: { gitBranch: null },
    expected: { branch: null, prNumber: null, trigger: 'pr' },
  },
  {
    name: 'overrides win over CI',
    env: { CIRCLE_BRANCH: 'main', CIRCLE_PULL_REQUEST: 'https://github.com/o/r/pull/1' },
    overrides: { branch: 'feature/x', pr: 99 },
    expected: { branch: 'feature/x', prNumber: 99, trigger: 'pr' },
  },
  {
    name: 'custom base branch',
    env: { CIRCLE_BRANCH: 'develop' },
    overrides: { baseBranch: 'develop' },
    expected: { branch: 'develop', prNumber: null, trigger: 'main' },
  },
  {
    name: 'a malformed PR URL is ignored',
    env: { CIRCLE_BRANCH: 'x', CIRCLE_PULL_REQUEST: 'https://github.com/o/r/pull/abc' },
    expected: { branch: 'x', prNumber: null, trigger: 'pr' },
  },
  {
    name: 'PR number 0 is not a PR',
    env: { CIRCLE_BRANCH: 'main', CIRCLE_PR_NUMBER: '0' },
    expected: { branch: 'main', prNumber: null, trigger: 'main' },
  },
];

describe('resolveCiContext', () => {
  it.each(cases)('$name', ({ env, overrides, expected }) => {
    expect(resolveCiContext(env, { baseBranch: 'main', ...overrides })).toEqual({
      commit: null,
      url: null,
      isBranchProven: true,
      ...expected,
    });
  });
});

const headSha = 'c'.repeat(40);
const onMain = { GITHUB_REF: 'refs/heads/main', GITHUB_REF_NAME: 'main' };
const followed: CiEnv = { ...onMain, GITHUB_EVENT_NAME: 'workflow_run' };
const forked = { event: 'pull_request', branch: 'main', headSha, forkOwner: 'somebody' };
const resolve = (env: CiEnv, overrides: Partial<CiOverrides> = {}) =>
  resolveCiContext(env, { baseBranch: 'main', ...overrides });

describe('resolveCiContext in a GitHub Actions job that may run the code of a pull request', () => {
  it('counts a workflow_run after a push to main as main, on the commit that was pushed', () => {
    const push = { event: 'push', branch: 'main', headSha };

    expect(resolve({ ...followed, githubWorkflowRun: push })).toMatchObject({
      ...{ branch: 'main', trigger: 'main', isBranchProven: true, commit: headSha },
    });
  });

  it("never counts one after a fork's main as main, nor one whose event cannot be read", () => {
    expect(resolve({ ...followed, githubWorkflowRun: forked })).toMatchObject({
      ...{ branch: 'somebody:main', trigger: 'pr', isBranchProven: false, commit: headSha },
    });
    expect(resolve(followed, { gitBranch: 'main' })).toMatchObject({
      ...{ branch: 'workflow_run:main', trigger: 'pr', isBranchProven: false, commit: null },
    });
  });

  it("never counts pull_request_target from a fork's main as main", () => {
    const target = { ...onMain, GITHUB_EVENT_NAME: 'pull_request_target', GITHUB_HEAD_REF: 'main' };
    const githubPullRequest = { number: 7, headSha, forkOwner: 'somebody' };
    const pr = { trigger: 'pr', isBranchProven: false };

    expect(resolve({ ...target, githubPullRequest })).toMatchObject({
      ...{ ...pr, branch: 'main', prNumber: 7 },
    });
    expect(resolve(target)).toMatchObject({
      ...{ ...pr, branch: 'pull_request_target:main', prNumber: null },
    });
  });

  it('says so when that is why a build is not one of main', () => {
    const noteOf = (env: CiEnv) =>
      unprovenBranchNote({ ...resolve(env), branch: resolve(env).branch ?? '' }, 'main');

    expect(noteOf({ ...followed, githubWorkflowRun: forked })).toMatch(
      /^warning: .* so its build is on somebody:main and not on main: pass --branch main if/,
    );
    expect(noteOf({ ...followed, githubWorkflowRun: { ...forked, branch: 'x' } })).toBeNull();
  });
});

describe('resolveCiContext on CircleCI, which names any pull request that is open from the branch', () => {
  const pull = { CIRCLE_PULL_REQUEST: 'https://github.com/example-org/example-app/pull/5' };
  const onDevelop = { ...pull, CIRCLE_BRANCH: 'develop' };
  const base = { baseBranch: 'develop' };

  it('counts a build of the default branch as one while a release pull request is open', () => {
    const main = { branch: 'develop', prNumber: null, trigger: 'main', isBranchProven: true };

    expect(resolve(onDevelop, base)).toMatchObject(main);
    expect(resolve(onDevelop, { ...base, branch: 'develop' })).toMatchObject(main);
  });

  it('keeps the number of --pr, of another branch and of a fork', () => {
    const pr = { prNumber: 5, trigger: 'pr' };

    expect(resolve(onDevelop, { ...base, pr: 5 })).toMatchObject(pr);
    expect(resolve({ ...pull, CIRCLE_BRANCH: 'feature/x' }, base)).toMatchObject(pr);
    expect(resolve({ ...onDevelop, CIRCLE_PR_NUMBER: '5' }, base)).toMatchObject(pr);
    expect(
      resolve({ ...pull, CIRCLE_BRANCH: 'pull/5' }, { ...base, branch: 'develop' }),
    ).toMatchObject(pr);
  });

  it('keeps it on a service that may name the branch of a fork like that', () => {
    const env = { BUILDKITE_BRANCH: 'develop', BUILDKITE_PULL_REQUEST: '5' };

    expect(resolve(env, base)).toMatchObject({ prNumber: 5, trigger: 'pr' });
  });
});

describe("resolveCiContext on GitLab, in a pipeline for a fork's merge request", () => {
  it('never counts the main of the fork as main', () => {
    const context = resolve({
      CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'main',
      CI_MERGE_REQUEST_SOURCE_PROJECT_PATH: 'somebody/app',
      CI_MERGE_REQUEST_PROJECT_PATH: 'example-org/app',
    });

    expect(context).toMatchObject({
      ...{ branch: 'somebody/app:main', prNumber: null, trigger: 'pr', isBranchProven: false },
    });
  });
});

describe('resolveCiContext and what --branch and the event say', () => {
  it('counts a push, a schedule or a manual run as main, and no job a comment starts', () => {
    const triggers = ['push', 'schedule', 'workflow_dispatch', 'issue_comment'].map(
      (GITHUB_EVENT_NAME) => resolve({ ...onMain, GITHUB_EVENT_NAME }).trigger,
    );

    expect(triggers).toEqual(['main', 'main', 'main', 'pr']);
  });

  it('takes the word of --branch, and names the branch as it is with --pr', () => {
    const env = { ...followed, githubWorkflowRun: forked };

    expect(resolve(env, { branch: 'main' })).toMatchObject({ branch: 'main', trigger: 'main' });
    expect(resolve(env, { pr: 7 })).toMatchObject({ branch: 'main', prNumber: 7, trigger: 'pr' });
  });
});

describe('the job and commit resolveCiContext finds', () => {
  const sha = 'a'.repeat(40);

  it('has the commit of a pull request only, since elsewhere HEAD is what was asked for', () => {
    const env = { CIRCLE_BRANCH: 'main', CIRCLE_SHA1: sha };

    expect(resolveCiContext(env, { baseBranch: 'main' }).commit).toBeNull();
    expect(resolveCiContext(env, { baseBranch: 'main', pr: 4 }).commit).toBe(sha);
  });

  it('has the link to the job, unless it is not one the build page may show', () => {
    const at = (CIRCLE_BUILD_URL: string) =>
      resolveCiContext({ CIRCLE_BUILD_URL }, { baseBranch: 'main' }).url;

    expect(at('https://ci.example.com/1')).toBe('https://ci.example.com/1');
    expect(at('javascript:alert(1)')).toBeNull();
  });
});

describe('commitUnderTest', () => {
  const [flag, head] = ['a'.repeat(40), 'b'.repeat(40)];
  const env: CiEnv = { GITHUB_REF: 'refs/pull/7/merge', GITHUB_HEAD_REF: 'feat' };
  const commitOf = (ci: CiEnv, sha?: string) =>
    commitUnderTest(ci, resolveCiContext(ci, { baseBranch: 'main' }), sha);

  it('is --sha, else the commit of the pull request, else HEAD', () => {
    const known = { ...env, githubPullRequest: { number: 7, headSha: head } };

    expect(commitOf(known, flag)).toBe(flag);
    expect(commitOf(known)).toBe(head);
    expect(commitOf({ GITHUB_REF: 'refs/heads/main' })).toBeUndefined();
  });

  it('stops on a merge GitHub made when the event does not name the commit', () => {
    expect(() => commitOf(env)).toThrow(
      /cannot tell the commit to publish.*--sha "\$\{\{ github\.event\.pull_request\.head\.sha \}\}"/,
    );
    expect(commitOf(env, flag)).toBe(flag);
  });

  it('stops where another commit is checked out than the event is for, when it cannot be read', () => {
    const on = (GITHUB_EVENT_NAME: string) => () =>
      commitOf({ GITHUB_EVENT_NAME, GITHUB_REF: 'refs/heads/main' });

    expect(on('workflow_run')).toThrow('--sha "${{ github.event.workflow_run.head_sha }}"');
    expect(on('pull_request_target')).toThrow('--sha "${{ github.event.pull_request.head.sha }}"');
  });
});
