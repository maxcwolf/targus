import { describe, expect, it } from 'vitest';

import {
  commitUnderTest,
  resolveCiContext,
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
    },
    expected: { branch: 'feature/button', prNumber: 12, trigger: 'pr' },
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
      ...expected,
    });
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
      /cannot tell the commit of the pull request.*--sha "\$\{\{ github\.event\.pull_request\.head\.sha \}\}"/,
    );
    expect(commitOf(env, flag)).toBe(flag);
  });
});
