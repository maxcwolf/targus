import type { request as octokitRequest } from '@octokit/request';
import type { CommentAccessAnswer, PullRequestCommentText } from '@targus/core';

// The calls about the comment targus keeps on a pull request (ADR 0063), apart from the client that
// makes them only to keep files short. The endpoints are those of issues: to GitHub, a pull request is
// one. The App asks for "Pull requests: write", which they accept, and not for issues.

type Request = typeof octokitRequest;

interface AuthHeaders {
  [name: string]: string;
  authorization: string;
}

/** Nobody waits for these calls, but a Worker has only so long after it has answered. */
const timeout = () => ({ signal: AbortSignal.timeout(5_000) });

/** GitHub's largest page. The comment is one of the first of its pull request. */
const commentsRead = 100;

const isWrite = (permission: string | undefined): boolean => permission === 'write';

function statusOf(error: unknown): number | null {
  const has = typeof error === 'object' && error !== null && 'status' in error;
  return has && typeof error.status === 'number' ? error.status : null;
}

/** What GitHub says of the App's installation on `repo`, asked as the App itself. */
export async function readCommentAccess(
  request: Request,
  headers: AuthHeaders,
  { owner, repo }: { readonly owner: string; readonly repo: string },
): Promise<CommentAccessAnswer> {
  let installation;
  try {
    const options = { owner, repo, headers, request: timeout() };
    installation = (await request('GET /repos/{owner}/{repo}/installation', options)).data;
  } catch (error) {
    if (statusOf(error) === 404) return { status: 'no_access', settingsUrl: null };
    throw error;
  }
  const settingsUrl = installation.html_url;
  if (installation.suspended_at !== null) return { status: 'no_access', settingsUrl };
  if (isWrite(installation.permissions.pull_requests))
    return { status: 'ready', settingsUrl: null };
  const app = (await request('GET /app', { headers, request: timeout() })).data;
  // GitHub gives an installation a new permission only once the account's owner has accepted it.
  return isWrite(app?.permissions.pull_requests)
    ? { status: 'not_accepted', settingsUrl }
    : { status: 'not_requested', settingsUrl: null };
}

/** What writing a comment needs of the client. */
export interface CommentCalls {
  readonly request: Request;
  /** Send a request with a token of the installation. */
  readonly withToken: <T>(send: (headers: AuthHeaders) => Promise<T>) => Promise<T>;
  readonly appId: string;
}

/** A pull request, as GitHub's issue endpoints name it. */
export interface CommentedPullRequest {
  readonly owner: string;
  readonly repo: string;
  readonly issue_number: number;
}

/** The App's comment that starts with `marker`: one that was written, but whose id got lost. */
async function findComment(
  { request, withToken, appId }: CommentCalls,
  pullRequest: CommentedPullRequest,
  marker: string,
): Promise<number | null> {
  const { data } = await withToken((headers) =>
    request('GET /repos/{owner}/{repo}/issues/{issue_number}/comments', {
      ...pullRequest,
      per_page: commentsRead,
      headers,
      request: timeout(),
    }),
  );
  const own = data.find(
    ({ body, performed_via_github_app: app }) =>
      String(app?.id) === appId && body?.startsWith(marker) === true,
  );
  return own === undefined ? null : Number(own.id);
}

/** Write over comment `id`; false when it is not there any more. */
async function editComment(
  { request, withToken }: CommentCalls,
  { owner, repo }: CommentedPullRequest,
  id: number,
  body: string,
): Promise<boolean> {
  try {
    await withToken((headers) =>
      request('PATCH /repos/{owner}/{repo}/issues/comments/{comment_id}', {
        owner,
        repo,
        comment_id: id,
        body,
        headers,
        request: timeout(),
      }),
    );
    return true;
  } catch (error) {
    const status = statusOf(error);
    if (status === 404 || status === 410) return false;
    throw error;
  }
}

/** See `GitHubClient.putPullRequestComment`. */
export async function writeComment(
  calls: CommentCalls,
  pullRequest: CommentedPullRequest,
  { id, marker, body }: PullRequestCommentText,
): Promise<{ id: number }> {
  if (id !== null && (await editComment(calls, pullRequest, id, body))) return { id };
  const found = await findComment(calls, pullRequest, marker);
  if (found !== null && (await editComment(calls, pullRequest, found, body))) return { id: found };
  const { data } = await calls.withToken((headers) =>
    calls.request('POST /repos/{owner}/{repo}/issues/{issue_number}/comments', {
      ...pullRequest,
      body,
      headers,
      request: timeout(),
    }),
  );
  return { id: Number(data.id) };
}

/** Whether GitHub refused with a 403 because of how often it was asked, which passes. */
export function isRateLimit(error: unknown): boolean {
  if (statusOf(error) !== 403) return false;
  const { response } = error as { response?: { headers?: Record<string, unknown> } };
  const headers = response?.headers ?? {};
  return headers['retry-after'] !== undefined || String(headers['x-ratelimit-remaining']) === '0';
}
