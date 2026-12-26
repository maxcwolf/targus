import type { InstallationAccount } from '@targus/core';

import {
  RepoTakenError,
  type NewProject,
  type NewProjectToken,
  type OrgRecord,
  type Project,
  type ProjectRepository,
} from '../../src/ports/project-repository.ts';
import type {
  ProjectTokenRecord,
  ProjectTokenRepository,
} from '../../src/ports/project-token-repository.ts';
import type { UserRepository } from '../../src/ports/user-repository.ts';
import { compareText, foreignKeyViolation, uniqueViolation } from './d1-semantics.ts';

/** A token row: the record without its creator's login, which is joined when listed. */
interface TokenRow extends Omit<ProjectTokenRecord, 'createdBy'> {
  readonly projectId: string;
  readonly tokenHash: string;
  readonly createdById: string | null;
}

/** The projects double, which also keeps the orgs and tokens its projects create. */
export interface InMemoryProjects extends ProjectRepository {
  /** The projects that are not deleted. */
  readonly all: Project[];
  readonly orgs: OrgRecord[];
  readonly tokens: TokenRow[];
  /** Whether an org row with this id exists, for the doubles whose rows name an org. */
  orgExists(orgId: string): boolean;
  /** Call `forget` with every org id whose cached memberships `connectOrg` drops. */
  onOrgConnected(forget: (orgId: string) => void): void;
}

/** GitHub ignores case in logins and repository names, and so do the lookups by them. */
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The org rows, oldest first; every stored project of an org sees a change of its row. */
class OrgRows {
  readonly rows: OrgRecord[] = [];

  constructor(private readonly projects: Project[]) {}

  /** Store `row`, and move every project of org `from` to it. */
  put(row: OrgRecord, from = row.orgId): OrgRecord {
    const index = this.rows.findIndex((org) => org.orgId === row.orgId);
    if (index === -1) this.rows.push(row);
    else this.rows[index] = row;
    const { orgId, ...org } = row;
    this.projects.forEach((project, at) => {
      if (project.orgId === orgId || project.orgId === from) {
        this.projects[at] = { ...project, orgId, org };
      }
    });
    return row;
  }

  /** As `upsertOrg` in the D1 adapter. */
  upsert(input: NewProject): OrgRecord {
    const { newOrgId: orgId, githubOrg, installationId, githubAccountId } = input;
    const row = { orgId, githubOrg, installationId, githubAccountId };
    if (githubAccountId !== null) {
      const known = this.rows.find((org) => org.githubAccountId === githubAccountId);
      return this.put({ ...row, orgId: known?.orgId ?? orgId });
    }
    const existing = this.rows.find(
      (org) =>
        sameName(org.githubOrg, githubOrg) &&
        (org.installationId ?? installationId) === (installationId ?? org.installationId),
    );
    if (existing === undefined) return this.put(row);
    return this.put({ ...existing, installationId: installationId ?? existing.installationId });
  }

  remove(orgId: string): void {
    this.rows.splice(
      this.rows.findIndex((org) => org.orgId === orgId),
      1,
    );
  }

  mayBe(installationId: number, account: InstallationAccount): OrgRecord[] {
    return this.rows.filter(
      (org) =>
        org.githubAccountId === account.id ||
        (org.githubAccountId === null &&
          (org.installationId === installationId || sameName(org.githubOrg, account.login))),
    );
  }
}

function tokenRow(projectId: string, token: NewProjectToken, createdAt: Date): TokenRow {
  const { createdBy: createdById, ...rest } = token;
  return { ...rest, projectId, createdById, createdAt, lastUsedAt: null, revokedAt: null };
}

/** The org half of the double: `findOrgsFor` and `connectOrg`. */
function orgHalf(
  orgs: OrgRows,
  forgetters: ((orgId: string) => void)[],
): Pick<InMemoryProjects, 'connectOrg' | 'findOrgsFor' | 'onOrgConnected' | 'orgExists' | 'orgs'> {
  return {
    orgs: orgs.rows,
    orgExists: (orgId) => orgs.rows.some((org) => org.orgId === orgId),
    onOrgConnected: (forget) => forgetters.push(forget),
    findOrgsFor: ({ installationId, account }) =>
      Promise.resolve(orgs.mayBe(installationId, account)),
    connectOrg(orgId, { installationId, account }) {
      const known = orgs.rows.find((org) => org.githubAccountId === account.id);
      const left = known?.orgId ?? orgId;
      for (const forget of forgetters) [orgId, left].forEach(forget);
      const row = { orgId: left, githubOrg: account.login, githubAccountId: account.id };
      orgs.put({ ...row, installationId }, orgId);
      if (left !== orgId) orgs.remove(orgId);
      return Promise.resolve(left);
    },
  };
}

export function createInMemoryProjects(): InMemoryProjects {
  const all: Project[] = [];
  const orgs = new OrgRows(all);
  const tokens: TokenRow[] = [];
  const find = (match: (project: Project) => boolean) => Promise.resolve(all.find(match) ?? null);
  return {
    ...orgHalf(orgs, []),
    all,
    tokens,
    create(input) {
      const { orgId, ...org } = orgs.upsert(input);
      const { id, repo, name, defaultBranch, createdAt, token } = input;
      if (all.some((project) => sameName(project.repo, repo))) {
        return Promise.reject(new RepoTakenError(repo));
      }
      // The primary key and the unique index on the token hash.
      if (all.some((project) => project.id === id)) return uniqueViolation('projects.id');
      if (tokens.some(({ tokenHash }) => tokenHash === token.tokenHash)) {
        return uniqueViolation('project_tokens.token_hash');
      }
      const settings = { maxDiffPixels: null, prComments: false };
      const project = { id, orgId, repo, name, defaultBranch, ...settings, createdAt, org };
      all.push(project);
      tokens.push(tokenRow(id, token, createdAt));
      return Promise.resolve(project);
    },
    findById: (id) => find((project) => project.id === id),
    findByRepo: (repo) => find((project) => sameName(project.repo, repo)),
    listAll: () =>
      Promise.resolve(
        [...all].sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id)),
      ),
    update(id, changes) {
      const index = all.findIndex((project) => project.id === id);
      const project = all[index];
      if (project === undefined) return Promise.resolve(null);
      const set = Object.entries(changes).filter(([, value]) => value !== undefined);
      const updated = { ...project, ...(Object.fromEntries(set) as Partial<Project>) };
      all[index] = updated;
      return Promise.resolve(updated);
    },
    markDeleted(id) {
      const index = all.findIndex((project) => project.id === id);
      if (index !== -1) all.splice(index, 1);
      return Promise.resolve();
    },
  };
}

/** The tokens double, over the rows and projects of the projects double. */
export function createInMemoryProjectTokens(
  { all, tokens }: Pick<InMemoryProjects, 'all' | 'tokens'>,
  users: Pick<UserRepository, 'findById'>,
): ProjectTokenRepository {
  const change = (match: (row: TokenRow) => boolean, set: Partial<TokenRow>): boolean => {
    const matching = tokens.filter(match);
    for (const row of matching) tokens[tokens.indexOf(row)] = { ...row, ...set };
    return matching.length > 0;
  };
  return {
    create(projectId, token, at) {
      if (!all.some((project) => project.id === projectId)) {
        return foreignKeyViolation('project_tokens.project_id');
      }
      tokens.push(tokenRow(projectId, token, at));
      return Promise.resolve();
    },
    findLive(tokenHash) {
      const row = tokens.find((token) => token.tokenHash === tokenHash && token.revokedAt === null);
      const project = all.find(({ id }) => id === row?.projectId);
      if (row === undefined || project === undefined) return Promise.resolve(null);
      return Promise.resolve({ id: row.id, lastUsedAt: row.lastUsedAt, project });
    },
    async list(projectId) {
      const rows = tokens
        .filter((row) => row.projectId === projectId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || compareText(b.id, a.id));
      return Promise.all(
        rows.map(async ({ id, name, hint, createdById, createdAt, lastUsedAt, revokedAt }) => {
          const user = createdById === null ? null : await users.findById(createdById);
          const createdBy = user?.login ?? null;
          return { id, name, hint, createdBy, createdAt, lastUsedAt, revokedAt };
        }),
      );
    },
    revoke(projectId, tokenId, at) {
      const mine = (row: TokenRow) => row.projectId === projectId && row.id === tokenId;
      change((row) => mine(row) && row.revokedAt === null, { revokedAt: at });
      return Promise.resolve(tokens.some(mine));
    },
    revokeAll(projectId, at) {
      change((row) => row.projectId === projectId && row.revokedAt === null, { revokedAt: at });
      return Promise.resolve();
    },
    markUsed(tokenId, at) {
      change((row) => row.id === tokenId, { lastUsedAt: at });
      return Promise.resolve();
    },
  };
}
