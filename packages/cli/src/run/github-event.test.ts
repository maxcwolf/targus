import { describe, expect, it } from 'vitest';

import { parseGitHubEvent } from './github-event.ts';

const sha = 'e'.repeat(40);
const [own, other] = [
  { id: 1, full_name: 'example-org/example-app' },
  { id: 2, full_name: 'somebody/example-app' },
];

describe('parseGitHubEvent on a pull request', () => {
  const event = (repo: unknown) => ({
    action: 'opened',
    repository: own,
    pull_request: { number: 7, head: { ref: 'main', sha, repo } },
  });

  it('reads its number and commit, and whether it is from a fork', () => {
    const pullRequest = { number: 7, headSha: sha };

    expect(parseGitHubEvent(event(own))).toEqual({
      githubPullRequest: { ...pullRequest },
    });
    expect(parseGitHubEvent(event(other))).toEqual({
      githubPullRequest: { ...pullRequest, forkOwner: 'somebody' },
    });
  });

  it('takes a fork that was deleted for a fork', () => {
    expect(parseGitHubEvent(event(null))).toMatchObject({
      githubPullRequest: { forkOwner: 'unknown' },
    });
  });

  it('is empty for another event', () => {
    expect(parseGitHubEvent({ ref: 'refs/heads/main', repository: own })).toEqual({});
    expect(parseGitHubEvent(null)).toEqual({});
  });
});

describe('parseGitHubEvent on a workflow_run', () => {
  const pull = (number: number, repo: object) => ({ number, base: { ref: 'main', repo } });
  const parse = (run: object) =>
    parseGitHubEvent({
      repository: own,
      workflow_run: {
        ...{ event: 'pull_request', head_branch: 'feat', head_sha: sha, head_repository: own },
        ...run,
      },
    }).githubWorkflowRun;

  it('is for the pull request of this repository that the run was for', () => {
    expect(parse({ pull_requests: [pull(9, other), pull(7, own)] })).toEqual({
      ...{ event: 'pull_request', branch: 'feat', headSha: sha, prNumber: 7 },
    });
  });

  it('names no pull request where GitHub names none, or more than one', () => {
    const fork = parse({ head_branch: 'main', head_repository: other, pull_requests: [] });

    expect(fork).toEqual({
      ...{ event: 'pull_request', branch: 'main', headSha: sha, forkOwner: 'somebody' },
    });
    expect(parse({ pull_requests: [pull(7, own), pull(8, own)] })).not.toHaveProperty('prNumber');
  });

  it('does not take a push for the pull request that is open from the same branch', () => {
    const push = parse({ event: 'push', head_branch: 'main', pull_requests: [pull(7, own)] });

    expect(push).toEqual({ event: 'push', branch: 'main', headSha: sha });
  });

  it('takes a repository it cannot tell for a fork', () => {
    expect(parse({ head_repository: null, head_branch: null })).toMatchObject({
      branch: null,
      forkOwner: 'unknown',
    });
  });
});
