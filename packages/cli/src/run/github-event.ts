import { GitSha } from '@targus/core';
import { z } from 'zod';

/** The pull request in the event file GitHub Actions writes for a job. */
export interface GitHubPullRequest {
  readonly number: number;
  /** The commit pushed to the pull request, which `actions/checkout` merges with the base. */
  readonly headSha: string;
  /** Who has the repository its branch is in, when that is not this one. */
  readonly forkOwner?: string;
}

/** The run whose end started a job on `workflow_run`: the job may handle what that run made. */
export interface GitHubWorkflowRun {
  /** What the run was started by. */
  readonly event: string;
  readonly branch: string | null;
  readonly headSha: string;
  readonly forkOwner?: string;
  /** The pull request it ran for; GitHub does not say for one from a fork. */
  readonly prNumber?: number;
}

/** What the event file says of the code a job is for, as far as targus uses it. */
export interface GitHubEvent {
  readonly githubPullRequest?: GitHubPullRequest;
  readonly githubWorkflowRun?: GitHubWorkflowRun;
}

/** Null for a fork that was deleted. */
const Repository = z.object({ id: z.number(), full_name: z.string() }).nullish();
const PrNumber = z.number().int().positive();

const PullRequestEvent = z.object({
  repository: Repository,
  pull_request: z.object({
    number: PrNumber,
    head: z.object({ sha: GitSha, repo: Repository }),
  }),
});

const WorkflowRunEvent = z.object({
  repository: Repository,
  workflow_run: z.object({
    event: z.string(),
    head_branch: z.string().nullish(),
    head_sha: GitSha,
    head_repository: Repository,
    pull_requests: z
      .array(z.object({ number: PrNumber, base: z.object({ repo: Repository }) }))
      .default([]),
  }),
});

type Repository = z.output<typeof Repository>;

/** Whether `head` is another repository than the event's own, or cannot be told from one. */
const isOther = (head: Repository, own: Repository): boolean => head == null || head.id !== own?.id;

function forkOwner(head: Repository, own: Repository): { readonly forkOwner?: string } {
  return isOther(head, own) ? { forkOwner: head?.full_name.split('/')[0] ?? 'unknown' } : {};
}

function workflowRun({
  repository,
  workflow_run: run,
}: z.output<typeof WorkflowRunEvent>): GitHubWorkflowRun {
  // GitHub lists every pull request with this head: also of other repositories, and for a push.
  const own = run.pull_requests.filter(({ base }) => !isOther(base.repo, repository));
  const [pullRequest] = own;
  const isForOne = run.event.startsWith('pull_request') && own.length === 1;
  return {
    event: run.event,
    branch: run.head_branch ?? null,
    headSha: run.head_sha,
    ...forkOwner(run.head_repository, repository),
    ...(isForOne && pullRequest !== undefined ? { prNumber: pullRequest.number } : {}),
  };
}

/** Read the event of a GitHub Actions job; empty for one that names no code but the job's own. */
export function parseGitHubEvent(event: unknown): GitHubEvent {
  const run = WorkflowRunEvent.safeParse(event);
  if (run.success) return { githubWorkflowRun: workflowRun(run.data) };
  const pull = PullRequestEvent.safeParse(event);
  if (!pull.success) return {};
  const { repository, pull_request: pullRequest } = pull.data;
  const { number, head } = pullRequest;
  return {
    githubPullRequest: { number, headSha: head.sha, ...forkOwner(head.repo, repository) },
  };
}
