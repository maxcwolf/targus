import type {
  AccessibleRepo,
  CheckRunState,
  CheckRunTarget,
  CommentAccessAnswer,
  GitHubClient,
  GitHubUserRef,
  PullRequestCommentText,
  RepoPermission,
} from '@targus/core';

import { defaultAccountId } from './github-stub.ts';
import { isMemberOf, type OrgMembers } from './org-members.ts';

/** The login of the account an installation is on, or undefined when it is not known. */
type AccountNames = (installationId: number) => string | undefined | Promise<string | undefined>;

/**
 * A `GitHubClient` that records what it was asked and knows a fixed set of org members, per org
 * (see `OrgMembers`).
 */
export interface RecordingGitHub extends GitHubClient {
  readonly membershipChecks: { readonly org: string; readonly login: string }[];
  /** The installation ids whose account was asked for, in order. */
  readonly accountLookups: number[];
  /** The checks (commit statuses) created, in order; each gets id 901, 902, ... */
  readonly creates: {
    readonly target: CheckRunTarget;
    readonly name: string;
    readonly state: CheckRunState;
    readonly detailsUrl: string;
  }[];
  readonly updates: {
    readonly target: CheckRunTarget;
    readonly name: string;
    readonly state: CheckRunState;
    readonly detailsUrl: string;
  }[];
  /** The comments written on pull requests, in order; a new one gets id 501, 502, ... */
  readonly comments: {
    readonly target: Pick<CheckRunTarget, 'installationId' | 'repo'>;
    readonly prNumber: number;
    readonly comment: PullRequestCommentText;
  }[];
  /** The repositories permission was asked for, in order. */
  readonly permissionChecks: { readonly repo: string; readonly login: string }[];
  /** Where to find the login of an installation the options do not name. */
  nameAccounts(names: AccountNames): void;
}

/** Whether `github` is a recording client, whose accounts can be named. */
export function knowsOrgs(github: GitHubClient): github is RecordingGitHub {
  return 'nameAccounts' in github;
}

interface RecordingGitHubOptions {
  /** The error each write of a comment fails with, first to last; the ones after it work. */
  readonly failComments?: readonly Error[];
  /** Whether the App may comment; `ready` otherwise. */
  readonly commentAccess?: CommentAccessAnswer | Error;
  readonly failUpdates?: boolean;
  /** How many of the first check run creations fail, as when GitHub has a hiccup. */
  readonly failCreates?: number;
  /**
   * Each org's App installation. When an org is listed here, a membership check through any
   * other installation answers false, as GitHub only lets an installation see its own org.
   */
  readonly installations?: Readonly<Record<string, number>>;
  /**
   * The account id of each installation, by installation id: a personal account's installation
   * gets its owner's GitHub id. Others get `defaultAccountId`, an org no reviewer is.
   */
  readonly accounts?: Readonly<Record<number, number>>;
  /**
   * The login of each installation's account, by installation id. Otherwise it is the org the
   * test's own data has on that installation, or `example-org`. An id mapped to null is an
   * installation the App does not have.
   */
  readonly logins?: Readonly<Record<number, string | null>>;
  /** The repositories each installation can see, by installation id; none otherwise. */
  readonly repos?: Readonly<Record<number, readonly AccessibleRepo[]>>;
  /** What each user may do with a repository, by `owner/name` and login; `write` otherwise. */
  readonly permissions?: Readonly<Record<string, Readonly<Record<string, RepoPermission>>>>;
  /** The login a user has now, by GitHub id, for one who signed in under another. */
  readonly renamed?: Readonly<Record<number, string>>;
}

type Statuses = Pick<RecordingGitHub, 'creates' | 'updates' | 'createCheckRun' | 'updateCheckRun'>;

/** The part that records commit statuses, failing the ones the options say. */
function recordStatuses(options: RecordingGitHubOptions): Statuses {
  const updates: RecordingGitHub['updates'] = [];
  const creates: RecordingGitHub['creates'] = [];
  let createCalls = 0;
  return {
    creates,
    updates,
    createCheckRun(target, name, state, detailsUrl) {
      createCalls += 1;
      if (createCalls <= (options.failCreates ?? 0)) {
        return Promise.reject(new Error('GitHub is down'));
      }
      creates.push({ target, name, state, detailsUrl });
      return Promise.resolve({ id: 900 + creates.length });
    },
    updateCheckRun(target, name, state, detailsUrl) {
      if (options.failUpdates === true) return Promise.reject(new Error('GitHub is down'));
      updates.push({ target, name, state, detailsUrl });
      return Promise.resolve();
    },
  };
}

type Comments = Pick<RecordingGitHub, 'comments' | 'commentAccess' | 'putPullRequestComment'>;

/** The part that records comments, failing the ones the options say. */
function recordComments(options: RecordingGitHubOptions): Comments {
  const comments: RecordingGitHub['comments'] = [];
  const failures = [...(options.failComments ?? [])];
  let created = 0;
  return {
    comments,
    commentAccess() {
      const answer = options.commentAccess ?? { status: 'ready', settingsUrl: null };
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
    putPullRequestComment(target, prNumber, comment) {
      const failure = failures.shift();
      if (failure !== undefined) return Promise.reject(failure);
      comments.push({ target, prNumber, comment });
      if (comment.id === null) created += 1;
      return Promise.resolve({ id: comment.id ?? 500 + created });
    },
  };
}

export function createRecordingGitHub(
  members: OrgMembers = ['octocat'],
  options: RecordingGitHubOptions = {},
): RecordingGitHub {
  const membershipChecks: RecordingGitHub['membershipChecks'] = [];
  const accountLookups: number[] = [];
  const permissionChecks: RecordingGitHub['permissionChecks'] = [];
  let accountName: AccountNames = () => undefined;
  const loginNow = (user: GitHubUserRef) => options.renamed?.[user.id] ?? user.login;
  return {
    ...recordStatuses(options),
    ...recordComments(options),
    permissionChecks,
    nameAccounts(names) {
      accountName = names;
    },
    membershipChecks,
    accountLookups,
    async installationAccount(installationId) {
      accountLookups.push(installationId);
      const named = options.logins?.[installationId];
      if (named === null) return null;
      const login = named ?? (await accountName(installationId));
      const id = options.accounts?.[installationId] ?? defaultAccountId(installationId);
      return { id, login: login ?? 'example-org' };
    },
    repoPermissions(_installationId, user, repos) {
      const login = loginNow(user);
      permissionChecks.push(...repos.map((repo) => ({ repo, login })));
      return Promise.resolve(repos.map((repo) => options.permissions?.[repo]?.[login] ?? 'write'));
    },
    listInstallationRepos(installationId) {
      return Promise.resolve([...(options.repos?.[installationId] ?? [])]);
    },
    isOrgMember(installationId, org, user) {
      const login = loginNow(user);
      membershipChecks.push({ org, login });
      const installation = options.installations?.[org];
      const reachable = installation === undefined || installation === installationId;
      return Promise.resolve(reachable && isMemberOf(members, org, login));
    },
  };
}
