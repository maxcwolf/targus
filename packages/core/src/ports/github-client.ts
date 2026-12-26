/** The commit and repository a check belongs to. */
export interface CheckRunTarget {
  readonly installationId: number;
  readonly repo: string;
  readonly headSha: string;
}

/**
 * The state of a build's check (plan.md section 5.2). The check is a commit status (ADR 0040):
 * `in_progress` is reported as `pending`, and `summary` is its description.
 */
export type CheckRunState =
  | { readonly status: 'in_progress'; readonly summary: string }
  | {
      readonly status: 'completed';
      readonly conclusion: 'success' | 'failure';
      readonly summary: string;
    };

/** The account, an org or a user, that an App installation is on. */
export interface InstallationAccount {
  /** GitHub's numeric id, which never changes hands (ADR 0024). */
  readonly id: number;
  readonly login: string;
}

/** A GitHub user, by the id that never changes hands and the login they were last seen with. */
export interface GitHubUserRef {
  readonly id: number;
  /** May be out of date: a user can rename themselves, and someone else can take the old name. */
  readonly login: string;
}

/** A repository an App installation was given access to. */
export interface AccessibleRepo {
  /** `owner/name`. */
  readonly repo: string;
  readonly defaultBranch: string;
  /** Whether GitHub hides it from people without access to it. */
  readonly private: boolean;
}

/** What a user may do with a repository; `none` also when they cannot see it. */
export type RepoPermission = 'none' | 'read' | 'write' | 'admin';

/**
 * The GitHub App operations targus needs. The adapter, `OctokitGitHubClient`, mints an
 * installation token per request from the App's private key.
 */
export interface GitHubClient {
  /**
   * Report the commit status named `name` (`checkRunName`) on the commit for the first time, and
   * return the id GitHub gave it. `detailsUrl` is where GitHub sends whoever clicks the check
   * on a pull request (ADR 0040).
   */
  createCheckRun(
    target: CheckRunTarget,
    name: string,
    state: CheckRunState,
    detailsUrl: string,
  ): Promise<{ id: number }>;
  /**
   * Move the commit status named `name` to a new state. A status is replaced, not edited, so
   * the name and the link are sent again.
   */
  updateCheckRun(
    target: CheckRunTarget,
    name: string,
    state: CheckRunState,
    detailsUrl: string,
  ): Promise<void>;
  /**
   * Whether `user` is a member of `org`; used to authorize review sessions. The user is the one
   * with that id, whatever their login is now.
   */
  isOrgMember(installationId: number, org: string, user: GitHubUserRef): Promise<boolean>;
  /**
   * The account, org or user, the App installation is on, or null when the App has no such
   * installation. Its id is an org's identity; its login only the name it has now (ADR 0024).
   * Rejects when GitHub cannot say.
   */
  installationAccount(installationId: number): Promise<InstallationAccount | null>;
  /** Every repository the installation was given access to. */
  listInstallationRepos(installationId: number): Promise<AccessibleRepo[]>;
  /** What `user` may do with each of `repos`, in the same order. */
  repoPermissions(
    installationId: number,
    user: GitHubUserRef,
    repos: readonly string[],
  ): Promise<RepoPermission[]>;
}
