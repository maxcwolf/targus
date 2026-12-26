import type { InstallationAccount } from '@targus/core';

/** The fields of a project's org that check runs and access checks need. */
export interface ProjectOrg {
  /** The account's login when it was last read: for display, never for a decision (ADR 0053). */
  readonly githubOrg: string;
  readonly installationId: number | null;
  /** The installation's account id, the org's identity; null until read from GitHub. */
  readonly githubAccountId: number | null;
}

/** An org row on its own. */
export interface OrgRecord extends ProjectOrg {
  readonly orgId: string;
}

/** A GitHub App installation and the account GitHub says it is on. */
export interface Installation {
  readonly installationId: number;
  readonly account: InstallationAccount;
}

/** The settings of a project that a member changes. */
export interface ProjectChanges {
  readonly name?: string | undefined;
  readonly defaultBranch?: string | undefined;
  readonly maxDiffPixels?: number | null | undefined;
  readonly prComments?: boolean | undefined;
}

/** A project with the org fields the API needs (GitHub App installation for check runs). */
export interface Project {
  readonly id: string;
  readonly orgId: string;
  readonly repo: string;
  readonly name: string;
  readonly defaultBranch: string;
  /** Differing pixels a story may have and still be `unchanged`; null for the server's default. */
  readonly maxDiffPixels: number | null;
  /** Whether targus comments on the project's pull requests. */
  readonly prComments: boolean;
  readonly createdAt: Date;
  readonly org: ProjectOrg;
}

/** A project token to store: never the token itself. */
export interface NewProjectToken {
  readonly id: string;
  readonly name: string;
  readonly tokenHash: string;
  /** The token's last four characters, to tell one from another in a list. */
  readonly hint: string;
  /** The id of the reviewer who made it; null for one made with the admin token. */
  readonly createdBy: string | null;
}

/** What `ProjectRepository.create` needs; ids and timestamps come from the ports. */
export interface NewProject {
  readonly id: string;
  /** Used only when the org row does not exist yet. */
  readonly newOrgId: string;
  readonly githubOrg: string;
  readonly installationId: number | null;
  /** The id of the account the installation is on; null when GitHub has not been asked. */
  readonly githubAccountId: number | null;
  readonly repo: string;
  readonly name: string;
  readonly defaultBranch: string;
  /** The project's first token, stored with it. */
  readonly token: NewProjectToken;
  readonly createdAt: Date;
}

/** What `create` rejects with when the repository already has a project that is not deleted. */
export class RepoTakenError extends Error {
  override readonly name = 'RepoTakenError';

  constructor(repo: string, options?: ErrorOptions) {
    super(`${repo} already has a project`, options);
  }
}

/**
 * `projects`, each joined with its org (ADR 0007: every project hangs off an org). A deleted
 * project (`deleted_at` set) is never found.
 */
export interface ProjectRepository {
  /**
   * Insert the project with its first token. Its org is the row with `githubAccountId`, whose login
   * and installation become the given ones, or a new row (ADR 0053). Without an account id, which
   * only the admin route may leave out, it is the oldest row with the login `githubOrg`, whatever
   * its case, that has no other installation; its missing installation is filled in. Rejects with
   * `RepoTakenError` when the repository has a project, also when both are created at once.
   */
  create(project: NewProject): Promise<Project>;
  /**
   * The org rows that are or may be the installation's account: the one with its account id, and
   * those without an account id that have its login or its installation.
   */
  findOrgsFor(installation: Installation): Promise<OrgRecord[]>;
  /**
   * Record that org `orgId` is the installation's account: its account id, its login now and its
   * installation. When another row has the account id already, `orgId`'s projects move to that row
   * and `orgId` is deleted. Forgets every cached membership of the org. The caller has checked that
   * the row is that account's. Resolves to the id of the row that is left.
   */
  connectOrg(orgId: string, installation: Installation): Promise<string>;
  findById(id: string): Promise<Project | null>;
  /** The project of `repo`, in any case. */
  findByRepo(repo: string): Promise<Project | null>;
  /** Every project, ordered by name; the review UI filters them by org membership. */
  listAll(): Promise<Project[]>;
  /** Change the settings that are not undefined; null when there is no such project. */
  update(id: string, changes: ProjectChanges): Promise<Project | null>;
  /** Mark the project deleted, which frees its repository for another one. */
  markDeleted(id: string, at: Date): Promise<void>;
}
