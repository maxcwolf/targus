import {
  createFakeClock,
  createFakeIdGenerator,
  defaultFeatureFlags,
  emptyTally,
  type BuildStatus,
  type FakeClock,
} from '@targus/core';

import { NoopGitHubClient } from '../../src/adapters/github-client.adapter.ts';
import { webCryptoTokens } from '../../src/adapters/token.adapter.ts';
import type { ApiConfig } from '../../src/config.ts';
import type { BuildCompletion } from '../../src/ports/build-repository.ts';
import type {
  NewProject,
  Project,
  ProjectOrg,
  ProjectRepository,
} from '../../src/ports/project-repository.ts';
import type { ServiceDeps } from '../../src/services/deps.ts';
import type { Principal } from '../../src/services/principal.ts';
import {
  createFakeOAuth,
  createInMemoryMemberships,
  createInMemorySessions,
  createInMemoryUsers,
  type FakeOAuth,
} from './in-memory-auth.ts';
import { compareText, uniqueViolation } from './d1-semantics.ts';
import { createInMemoryApprovals, type InMemoryApprovals } from './in-memory-approvals.ts';
import { createInMemoryBuilds, type InMemoryBuilds } from './in-memory-builds.ts';
import { createInMemoryImages, type InMemoryImages } from './in-memory-images.ts';
import {
  createInMemoryFiles,
  createInMemoryStorybooks,
  type InMemoryFiles,
} from './in-memory-storybooks.ts';
import { createRecordingLog, type RecordingLog } from './logs.ts';

export { createInMemoryApprovals, type InMemoryApprovals } from './in-memory-approvals.ts';
export { createInMemoryBuilds, type InMemoryBuilds } from './in-memory-builds.ts';

// In-memory doubles of the API's repositories, for service unit tests. Each double and its D1
// adapter run the same contract suite (test/support/contracts/), so the two cannot drift.

/** An org row, with the fields every project of the org carries. */
interface OrgRow extends ProjectOrg {
  readonly orgId: string;
}

/** GitHub ignores case in logins and repository names, and so do the lookups by them. */
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** Store `row`. Projects read the org through a join, so every stored project of it sees `row`. */
function putOrg(orgs: OrgRow[], all: Project[], row: OrgRow): OrgRow {
  const index = orgs.findIndex((org) => org.orgId === row.orgId);
  if (index === -1) orgs.push(row);
  else orgs[index] = row;
  const { orgId, ...org } = row;
  all.forEach((project, at) => {
    if (project.orgId === orgId) all[at] = { ...project, org };
  });
  return row;
}

/**
 * As `upsertOrg` in the D1 adapter: create the org, or fill in a non-null installation id,
 * clearing the account id when the installation changes. It runs before the project insert
 * and stays when that insert fails, as in D1.
 */
function upsertOrg(orgs: OrgRow[], all: Project[], input: NewProject): OrgRow {
  const { newOrgId: orgId, githubOrg, installationId } = input;
  const existing = orgs.find((org) => sameName(org.githubOrg, githubOrg));
  if (existing === undefined) {
    return putOrg(orgs, all, { orgId, githubOrg, installationId, githubAccountId: null });
  }
  if (installationId === null) return existing;
  const same = existing.installationId === installationId;
  const githubAccountId = same ? existing.githubAccountId : null;
  return putOrg(orgs, all, { ...existing, installationId, githubAccountId });
}

/** The projects double, which also keeps the orgs its projects create. */
export interface InMemoryProjects extends ProjectRepository {
  readonly all: Project[];
  /** Whether an org row with this id exists, for the doubles whose rows name an org. */
  orgExists(orgId: string): boolean;
}

export function createInMemoryProjects(): InMemoryProjects {
  const all: Project[] = [];
  const orgs: OrgRow[] = [];
  /** Each token's project, by the token's hash. */
  const tokens = new Map<string, string>();
  const find = (match: (project: Project) => boolean) => Promise.resolve(all.find(match) ?? null);
  // The primary key and the unique indexes on the repository and the token hash.
  const clashes = ({ id, repo, token }: NewProject) =>
    all.some((project) => project.id === id || sameName(project.repo, repo)) ||
    tokens.has(token.tokenHash);
  return {
    all,
    create(input) {
      const { orgId, ...org } = upsertOrg(orgs, all, input);
      if (clashes(input)) return uniqueViolation('projects');
      const { id, repo, name, defaultBranch, createdAt } = input;
      const project: Project = { id, orgId, repo, name, defaultBranch, createdAt, org };
      all.push(project);
      tokens.set(input.token.tokenHash, id);
      return Promise.resolve(project);
    },
    orgExists: (orgId) => orgs.some((org) => org.orgId === orgId),
    setOrgAccountId(orgId, installationId, githubAccountId) {
      const org = orgs.find((row) => row.orgId === orgId && row.installationId === installationId);
      const taken = orgs.some((row) => row.githubAccountId === githubAccountId);
      if (org !== undefined && !taken) putOrg(orgs, all, { ...org, githubAccountId });
      return Promise.resolve();
    },
    findById: (id) => find((project) => project.id === id),
    findByRepo: (repo) => find((project) => sameName(project.repo, repo)),
    findByTokenHash: (hash) => find((project) => project.id === tokens.get(hash)),
    listAll: () =>
      Promise.resolve(
        [...all].sort((a, b) => compareText(a.name, b.name) || compareText(a.id, b.id)),
      ),
  };
}

export const testConfig: ApiConfig = {
  version: '0.0.0-test',
  publicUrl: 'https://targus.test',
  diffThreshold: 0.001,
  adminToken: 'admin-secret',
  githubApp: null,
  sessionSecret: 'session-secret',
  githubOAuth: { clientId: 'client-id', clientSecret: 'client-secret' },
  githubAppInstallUrl: 'https://github.test/apps/targus-test/installations/new',
  githubOAuthOrigin: 'https://github.test',
  githubApiOrigin: 'https://api.github.test',
  s3: null,
  features: defaultFeatureFlags(),
};

export interface TestDeps extends ServiceDeps {
  readonly clock: FakeClock;
  readonly projects: InMemoryProjects;
  readonly builds: InMemoryBuilds;
  readonly approvals: InMemoryApprovals;
  readonly images: InMemoryImages;
  readonly imageStore: InMemoryImages;
  readonly files: InMemoryFiles;
  readonly fileStore: InMemoryFiles;
  readonly users: ReturnType<typeof createInMemoryUsers>;
  readonly sessions: ReturnType<typeof createInMemorySessions>;
  readonly memberships: ReturnType<typeof createInMemoryMemberships>;
  readonly oauth: FakeOAuth | null;
  readonly log: RecordingLog;
}

/** What a test may replace; a replaced projects double is the parent of the other doubles. */
export type TestOverrides = Partial<Omit<ServiceDeps, 'projects'>> & {
  readonly projects?: InMemoryProjects;
};

/**
 * Service deps of in-memory doubles that check their foreign keys against each other, as D1
 * does: a build, approval or upload needs its project, a cached membership its user and org.
 */
export function createTestDeps(overrides: TestOverrides = {}): TestDeps {
  const users = createInMemoryUsers();
  const projects = overrides.projects ?? createInMemoryProjects();
  const memberships = overrides.memberships ?? createInMemoryMemberships({ users, orgs: projects });
  // A review commits its approvals with its decision, so the builds double writes to this one.
  const approvals = createInMemoryApprovals(projects);
  // The images double answers `uploaderOrgs` from the same projects and membership cache.
  const images = createInMemoryImages({ projects, memberships });
  const files = createInMemoryFiles(projects);
  return {
    config: testConfig,
    clock: createFakeClock(),
    ids: createFakeIdGenerator(),
    tokens: webCryptoTokens,
    projects,
    builds: createInMemoryBuilds(projects, approvals),
    approvals,
    images,
    imageStore: images,
    files,
    fileStore: files,
    storybooks: createInMemoryStorybooks(projects),
    users,
    sessions: createInMemorySessions(users),
    memberships,
    github: new NoopGitHubClient(),
    oauth: createFakeOAuth(),
    log: createRecordingLog(),
    ...overrides,
  } as TestDeps;
}

/** The CLI reading as `project`. */
export function asProject(project: Project): Principal {
  return { kind: 'project', project };
}

/** A `completeWithResults` completion with an empty tally. */
export function completion(status: BuildStatus, completedAt: Date): BuildCompletion {
  return { status, tally: emptyTally, completedAt, resultsDigest: `digest-${status}` };
}
