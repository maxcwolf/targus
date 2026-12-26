import { createAppAuth } from '@octokit/auth-app';
import { request as octokitRequest } from '@octokit/request';
import type {
  AccessibleRepo,
  CheckRunState,
  CheckRunTarget,
  CommentAccessAnswer,
  GitHubClient,
  GitHubUserRef,
  InstallationAccount,
  PullRequestCommentText,
  RepoPermission,
} from '@targus/core';

import { isRateLimit, readCommentAccess, writeComment } from './github-comments.ts';
import { InstallationTokenCache, type InstallationToken } from './installation-token-cache.ts';
import { retryTransient } from './retry-transient.ts';
import { systemClock } from './system-clock.adapter.ts';

export interface GitHubAppCredentials {
  readonly appId: string;
  /** PKCS#8 PEM; WebCrypto cannot import the PKCS#1 key GitHub hands out (see README). */
  readonly privateKey: string;
  /** REST API origin; defaults to `https://api.github.com` (a stub in the e2e suite). */
  readonly baseUrl?: string;
}

type Fetch = typeof fetch;
type Request = typeof octokitRequest;

function splitRepo(repo: string): { owner: string; repo: string } {
  const [owner = '', name = ''] = repo.split('/');
  return { owner, repo: name };
}

/** A reviewer waits for the status to be sent, so an attempt that takes longer has failed. */
const statusTimeoutMs = 5_000;

/** GitHub rejects a status description longer than this. */
const descriptionLimit = 140;

/** The commit-status fields that change with the build state. */
function stateFields(state: CheckRunState) {
  return {
    state: state.status === 'in_progress' ? ('pending' as const) : state.conclusion,
    description: state.summary.slice(0, descriptionLimit),
  };
}

function hasStatus(error: unknown, status: number): boolean {
  return (
    typeof error === 'object' && error !== null && 'status' in error && error.status === status
  );
}

/** The answer of a GitHub call, or null when it answered 404. */
async function nullOn404<T>(answer: Promise<T>): Promise<T | null> {
  try {
    return await answer;
  } catch (error) {
    if (hasStatus(error, 404)) return null;
    throw error;
  }
}

/** What GitHub's permission endpoint says; it reports `maintain` as write and `triage` as read. */
const permissions: readonly RepoPermission[] = ['none', 'read', 'write', 'admin'];

/** GitHub's largest page, and how many pages of an installation's repositories are read. */
const repoPageSize = 100;
const maxRepoPages = 10;

/** The id and login of an installation's account; GitHub types it loosely, so it is checked. */
function accountOf(account: unknown, installationId: number): InstallationAccount {
  if (typeof account === 'object' && account !== null && 'id' in account && 'login' in account) {
    const { id, login } = account;
    if (typeof id === 'number' && typeof login === 'string') return { id, login };
  }
  throw new Error(`installation ${String(installationId)} names no account`);
}

/** GitHub was asked too often. It says so with a 403, which would read as a refusal. */
class GitHubBusyError extends Error {
  readonly status = 429;

  constructor() {
    super('GitHub was asked too often');
  }
}

/** Request headers carrying the installation token (Octokit's headers are an open record). */
interface AuthHeaders {
  [name: string]: string;
  authorization: string;
}

/** Installation tokens shared by every client of this isolate (see `InstallationTokenCache`). */
const isolateTokens = new InstallationTokenCache(systemClock);

/**
 * `GitHubClient` for the targus GitHub App. Calls carry an installation access token minted from
 * the App's private key (plan.md section 5.2), against the same `baseUrl`. Tokens come from
 * `tokens`, by default one cache per isolate, so a token is minted about once an hour per
 * installation rather than per call; a 401 drops the cached token so the next call mints a new
 * one. `fetch` is injectable so tests never touch the network.
 */
export class OctokitGitHubClient implements GitHubClient {
  private readonly request: Request;
  private readonly auth;
  private readonly cacheKey: string;
  private readonly appId: string;

  constructor(
    credentials: GitHubAppCredentials,
    fetchImpl: Fetch = fetch,
    private readonly tokens: InstallationTokenCache = isolateTokens,
  ) {
    const baseUrl = credentials.baseUrl ?? 'https://api.github.com';
    this.request = octokitRequest.defaults({
      baseUrl,
      headers: { 'user-agent': 'targus' },
      request: { fetch: fetchImpl },
    });
    this.auth = createAppAuth({
      appId: credentials.appId,
      privateKey: credentials.privateKey,
      request: this.request,
    });
    this.cacheKey = `${baseUrl} app ${credentials.appId}`;
    this.appId = credentials.appId;
  }

  /** A fresh token, bypassing `@octokit/auth-app`'s own cache, which reads `Date` directly. */
  private async mint(installationId: number): Promise<InstallationToken> {
    const auth = await this.auth({ type: 'installation', installationId, refresh: true });
    return { token: auth.token, expiresAt: new Date(auth.expiresAt) };
  }

  private tokenKey(installationId: number): string {
    return `${this.cacheKey} installation ${String(installationId)}`;
  }

  /** Send a request with the installation's token, dropping the token if GitHub rejects it. */
  private async withToken<T>(
    installationId: number,
    send: (headers: AuthHeaders) => Promise<T>,
  ): Promise<T> {
    const key = this.tokenKey(installationId);
    const token = await this.tokens.get(key, () => this.mint(installationId));
    try {
      return await send({ authorization: `token ${token}` });
    } catch (error) {
      if (hasStatus(error, 401)) this.tokens.evict(key);
      throw error;
    }
  }

  /**
   * The build's check is a commit status, not a check run: on a pull request GitHub links a
   * status straight to its `target_url`, the review UI, where a check run opens GitHub's own
   * page first (ADR 0040). The newest status of a context is the one GitHub shows, so sending one
   * twice does no harm.
   */
  async createCheckRun(
    target: CheckRunTarget,
    name: string,
    state: CheckRunState,
    detailsUrl: string,
  ): Promise<{ id: number }> {
    const response = await retryTransient(() =>
      this.withToken(target.installationId, (headers) =>
        this.request('POST /repos/{owner}/{repo}/statuses/{sha}', {
          ...splitRepo(target.repo),
          sha: target.headSha,
          headers,
          context: name,
          target_url: detailsUrl,
          ...stateFields(state),
          request: { signal: AbortSignal.timeout(statusTimeoutMs) },
        }),
      ),
    );
    return { id: response.data.id };
  }

  async updateCheckRun(
    target: CheckRunTarget,
    name: string,
    state: CheckRunState,
    detailsUrl: string,
  ): Promise<void> {
    await this.createCheckRun(target, name, state, detailsUrl);
  }

  /**
   * The login the user with this id has now, or null when GitHub has no such user. Every question
   * about a user names them by login, and the one they signed in with may be someone else's by now.
   */
  private async currentLogin(installationId: number, user: GitHubUserRef): Promise<string | null> {
    const response = await this.withToken(installationId, (headers) =>
      nullOn404(this.request('GET /user/{account_id}', { account_id: user.id, headers })),
    );
    return response === null ? null : response.data.login;
  }

  /**
   * Whether the user is a public or private member of `org`: a 204, and nothing else. GitHub
   * redirects a question it will not answer to the public members list, where anyone can appear,
   * so the redirect is not followed. A 404 means no, and that includes a 404 from minting the
   * token, which is what GitHub answers for a deleted installation. Any other failure (a suspended
   * installation answers 403) is thrown.
   */
  async isOrgMember(installationId: number, org: string, user: GitHubUserRef): Promise<boolean> {
    const response = await nullOn404(
      this.currentLogin(installationId, user).then((username) =>
        username === null
          ? null
          : this.withToken(installationId, (headers) =>
              this.request('GET /orgs/{org}/members/{username}', {
                org,
                username,
                headers,
                request: { redirect: 'manual' },
              }),
            ),
      ),
    );
    // Octokit types the only success, 204; a redirect that was not followed comes back too.
    return (response?.status as number | undefined) === 204;
  }

  /**
   * The account the installation is on, from `GET /app/installations/{id}`, which authenticates as
   * the App itself (a JWT), not as the installation. Null for a 404: the App has no such
   * installation. Any other failure is thrown.
   */
  async installationAccount(installationId: number): Promise<InstallationAccount | null> {
    const { token } = await this.auth({ type: 'app' });
    const response = await nullOn404(
      this.request('GET /app/installations/{installation_id}', {
        installation_id: installationId,
        headers: { authorization: `bearer ${token}` },
      }),
    );
    return response === null ? null : accountOf(response.data.account, installationId);
  }

  /** Every page of `GET /installation/repositories`, up to `maxRepoPages` of them. */
  async listInstallationRepos(installationId: number): Promise<AccessibleRepo[]> {
    const repos: AccessibleRepo[] = [];
    for (let page = 1; page <= maxRepoPages; page += 1) {
      const response = await this.withToken(installationId, (headers) =>
        this.request('GET /installation/repositories', { per_page: repoPageSize, page, headers }),
      );
      const { repositories } = response.data;
      repos.push(
        ...repositories.map((repository) => ({
          repo: repository.full_name,
          defaultBranch: repository.default_branch,
          private: repository.private,
        })),
      );
      if (repositories.length < repoPageSize) break;
    }
    return repos;
  }

  /** One request per repository, after one for the user's current login. */
  async repoPermissions(
    installationId: number,
    user: GitHubUserRef,
    repos: readonly string[],
  ): Promise<RepoPermission[]> {
    const username = await this.currentLogin(installationId, user);
    if (username === null) return repos.map(() => 'none');
    const permissionOf = async (repo: string): Promise<RepoPermission> => {
      const response = await this.withToken(installationId, (headers) =>
        nullOn404(
          this.request('GET /repos/{owner}/{repo}/collaborators/{username}/permission', {
            ...splitRepo(repo),
            username,
            headers,
          }),
        ),
      );
      const permission = permissions.find((known) => known === response?.data.permission);
      return permission ?? 'none';
    };
    return Promise.all(repos.map(permissionOf));
  }

  async commentAccess(repo: string): Promise<CommentAccessAnswer> {
    const { token } = await this.auth({ type: 'app' });
    return readCommentAccess(this.request, { authorization: `bearer ${token}` }, splitRepo(repo));
  }

  /**
   * A refusal is tried once more with a new token. One that was made before the account accepted the
   * App's new permission does not have it, and may be kept for the best part of an hour.
   */
  async putPullRequestComment(
    { installationId, repo }: Pick<CheckRunTarget, 'installationId' | 'repo'>,
    prNumber: number,
    comment: PullRequestCommentText,
  ): Promise<{ id: number }> {
    const calls = {
      request: this.request,
      withToken: <T>(send: (headers: AuthHeaders) => Promise<T>) =>
        this.withToken(installationId, send),
      appId: this.appId,
    };
    const write = async () => {
      try {
        return await writeComment(calls, { ...splitRepo(repo), issue_number: prNumber }, comment);
      } catch (error) {
        throw isRateLimit(error) ? new GitHubBusyError() : error;
      }
    };
    try {
      return await write();
    } catch (error) {
      if (!hasStatus(error, 401) && !hasStatus(error, 403)) throw error;
      this.tokens.evict(this.tokenKey(installationId));
      return write();
    }
  }
}

/**
 * `GitHubClient` used when the GitHub App is not configured. `createCheckRun` answers id 0,
 * which the results use-case treats as "no check".
 */
export class NoopGitHubClient implements GitHubClient {
  createCheckRun(): Promise<{ id: number }> {
    return Promise.resolve({ id: 0 });
  }

  updateCheckRun(): Promise<void> {
    return Promise.resolve();
  }

  isOrgMember(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /** There is no installation to ask, so no account is ever recognised. */
  installationAccount(): Promise<null> {
    return Promise.resolve(null);
  }

  listInstallationRepos(): Promise<AccessibleRepo[]> {
    return Promise.resolve([]);
  }

  repoPermissions(
    _installationId: number,
    _user: GitHubUserRef,
    repos: readonly string[],
  ): Promise<RepoPermission[]> {
    return Promise.resolve(repos.map(() => 'none'));
  }

  commentAccess(): Promise<CommentAccessAnswer> {
    return Promise.resolve({ status: 'not_configured', settingsUrl: null });
  }

  /** Writes nothing: 0 is no id of GitHub's. */
  putPullRequestComment(): Promise<{ id: number }> {
    return Promise.resolve({ id: 0 });
  }
}
