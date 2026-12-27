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
import type { Project } from '../../src/ports/project-repository.ts';
import type { ServiceDeps } from '../../src/services/deps.ts';
import type { Principal } from '../../src/services/principal.ts';
import {
  createFakeOAuth,
  createInMemoryMemberships,
  createInMemorySessions,
  createInMemoryUsers,
  type FakeOAuth,
} from './in-memory-auth.ts';
import { knowsOrgs } from './github-recorder.ts';
import { createInMemoryApprovals, type InMemoryApprovals } from './in-memory-approvals.ts';
import { createInMemoryBuilds, type InMemoryBuilds } from './in-memory-builds.ts';
import { createInMemoryComments, type InMemoryComments } from './in-memory-comments.ts';
import { createInMemoryImages, type InMemoryImages } from './in-memory-images.ts';
import {
  createInMemoryProjects,
  createInMemoryProjectTokens,
  type InMemoryProjects,
} from './in-memory-projects.ts';
import {
  createInMemoryNotifications,
  createInMemoryWebhooks,
  type InMemoryNotifications,
  type InMemoryWebhooks,
} from './in-memory-notifications.ts';
import { createInMemoryQuarantine } from './in-memory-quarantine.ts';
import {
  createInMemoryFiles,
  createInMemoryStorybooks,
  type InMemoryFiles,
  type InMemoryStorybooks,
} from './in-memory-storybooks.ts';
import { createRecordingLog, type RecordingLog } from './logs.ts';
import { createRecordingSender, type RecordingSender } from './webhook-sender.ts';

export { createInMemoryApprovals, type InMemoryApprovals } from './in-memory-approvals.ts';
export { createInMemoryBuilds, type InMemoryBuilds } from './in-memory-builds.ts';
export { createInMemoryProjects, type InMemoryProjects } from './in-memory-projects.ts';

// In-memory doubles of the API's repositories, for service unit tests. Each double and its D1
// adapter run the same contract suite (test/support/contracts/), so the two cannot drift.

export const testConfig: ApiConfig = {
  version: '0.0.0-test',
  publicUrl: 'https://targus.test',
  maxDiffPixels: 20,
  retentionDays: 90,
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
  readonly comments: InMemoryComments;
  readonly notifications: InMemoryNotifications;
  readonly webhooks: InMemoryWebhooks;
  readonly webhookSender: RecordingSender;
  /** The projects whose messages were to be sent after the request, in order. */
  readonly delivering: string[];
  readonly images: InMemoryImages;
  readonly imageStore: InMemoryImages;
  readonly files: InMemoryFiles;
  readonly fileStore: InMemoryFiles;
  readonly storybooks: InMemoryStorybooks;
  readonly users: ReturnType<typeof createInMemoryUsers>;
  readonly sessions: ReturnType<typeof createInMemorySessions>;
  readonly memberships: ReturnType<typeof createInMemoryMemberships>;
  readonly oauth: FakeOAuth | null;
  readonly log: RecordingLog;
  /** The work that no answer waited for, in the order it was started. */
  readonly deferred: Promise<void>[];
}

/** What a test may replace; a replaced projects double is the parent of the other doubles. */
export type TestOverrides = Partial<Omit<ServiceDeps, 'projects'>> & {
  readonly projects?: InMemoryProjects;
};

/** Records what a request leaves for after its answer. */
function afterTheAnswer(): Pick<TestDeps, 'deferred' | 'defer' | 'delivering' | 'deliverSoon'> {
  const deferred: Promise<void>[] = [];
  const delivering: string[] = [];
  return {
    deferred,
    defer: (work) => {
      deferred.push(work());
    },
    delivering,
    deliverSoon: (projectId) => {
      delivering.push(projectId);
    },
  };
}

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
  const builds = createInMemoryBuilds(projects, approvals);
  // The images double answers `uploaderOrgs` from the same projects and membership cache.
  const images = createInMemoryImages({ projects, memberships }, { builds, approvals });
  const github = overrides.github ?? new NoopGitHubClient();
  // GitHub names an installation's account as the test's projects do, unless the test says else.
  if (knowsOrgs(github)) {
    github.nameAccounts((id) => projects.orgs.find((org) => org.installationId === id)?.githubOrg);
  }
  const notifications = createInMemoryNotifications(projects);
  const storybooks = createInMemoryStorybooks(projects);
  const files = createInMemoryFiles(projects, { storybooks, builds, images });
  return {
    config: testConfig,
    clock: createFakeClock(),
    ids: createFakeIdGenerator(),
    tokens: webCryptoTokens,
    projects,
    projectTokens: createInMemoryProjectTokens(projects, users),
    builds,
    approvals,
    comments: createInMemoryComments({ builds, users }),
    quarantine: createInMemoryQuarantine({ builds, users }),
    notifications,
    webhooks: createInMemoryWebhooks({ users, projects, notifications }),
    webhookSender: createRecordingSender(),
    images,
    imageStore: images,
    files,
    fileStore: files,
    storybooks,
    users,
    sessions: createInMemorySessions(users),
    memberships,
    oauth: createFakeOAuth(),
    log: createRecordingLog(),
    ...afterTheAnswer(),
    ...overrides,
    github,
  } as TestDeps;
}

/** The CLI reading as `project`. */
export function asProject(project: Project): Principal {
  return { kind: 'project', project };
}

/** A `completeWithResults` completion with an empty tally. */
export function completion(status: BuildStatus, completedAt: Date): BuildCompletion {
  return {
    status,
    tally: emptyTally,
    completedAt,
    resultsDigest: `digest-${status}`,
    partial: false,
    unaffectedCount: 0,
    firstBuild: false,
    checkDueAt: null,
  };
}
