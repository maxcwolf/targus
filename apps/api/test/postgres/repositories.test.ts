import { createFakeClock, createFakeIdGenerator } from '@targus/core';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createPostgresOrgRepository } from '../../src/postgres/org.repository.ts';
import { projects } from '../../src/postgres/schema.ts';
import { describeApprovalContract } from '../support/contracts/approval.contract.ts';
import {
  describeCommentContract,
  describeCommentsOfPrunedBuilds,
} from '../support/contracts/comment.contract.ts';
import { describeFileContract } from '../support/contracts/file.contract.ts';
import { describeImageContract } from '../support/contracts/image.contract.ts';
import { describeImageRetention } from '../support/contracts/image-retention.contract.ts';
import { describeMembershipContract } from '../support/contracts/membership.contract.ts';
import { describeNotificationContract } from '../support/contracts/notification.contract.ts';
import { describeProjectContract } from '../support/contracts/project.contract.ts';
import { describeProjectOrgContract } from '../support/contracts/project-org.contract.ts';
import { describeProjectTokenContract } from '../support/contracts/project-token.contract.ts';
import { describeQuarantineContract } from '../support/contracts/quarantine.contract.ts';
import { describeSessionContract } from '../support/contracts/session.contract.ts';
import { describeStorybookContract } from '../support/contracts/storybook.contract.ts';
import { describeUserContract } from '../support/contracts/user.contract.ts';
import { describeWebhookContract } from '../support/contracts/webhook.contract.ts';
import { newProject, newToken } from '../support/fixtures.ts';
import { openTestPostgres } from './database.ts';

const postgres = await openTestPostgres('repositories');
const { repositories } = postgres;
const orgs = createPostgresOrgRepository(postgres.db);
const at = new Date('2026-01-01T00:00:00.000Z');
let githubId = 9400;
const seedProject = async (key: string) => (await repositories.projects.create(newProject(key))).id;

describeProjectContract('createPostgresProjectRepository (Postgres)', () => repositories.projects);
describeProjectOrgContract('createPostgresProjectRepository (Postgres)', () => repositories);
describeProjectTokenContract('createPostgresProjectTokenRepository (Postgres)', () => ({
  ...repositories,
  tokens: repositories.projectTokens,
}));
describeUserContract('createPostgresUserRepository (Postgres)', () => repositories.users);

describeSessionContract('createPostgresSessionRepository (Postgres)', () => ({
  repository: repositories.sessions,
  users: repositories.users,
}));

describeApprovalContract('createPostgresApprovalRepository (Postgres)', () => ({
  repository: repositories.approvals,
  seedProject,
}));

describeQuarantineContract('createPostgresQuarantineRepository (Postgres)', () => ({
  repository: repositories.quarantine,
  builds: repositories.builds,
  users: repositories.users,
  seedProject,
}));

describeNotificationContract('createPostgresNotificationRepository (Postgres)', () => ({
  repository: repositories.notifications,
  seedProject,
}));

describeWebhookContract('createPostgresWebhookRepository (Postgres)', () => ({
  repository: repositories.webhooks,
  notifications: repositories.notifications,
  users: repositories.users,
  seedProject,
}));

const comments = () => ({
  repository: repositories.comments,
  builds: repositories.builds,
  users: repositories.users,
  seedProject,
});
describeCommentContract('createPostgresCommentRepository (Postgres)', comments);
describeCommentsOfPrunedBuilds('createPostgresCommentRepository (Postgres)', comments);

describeFileContract('createPostgresFileRepository (Postgres)', () => ({
  ...repositories,
  repository: repositories.files,
  seedProject,
}));

describeStorybookContract('createPostgresStorybookRepository (Postgres)', () => ({
  repository: repositories.storybooks,
  seedProject,
}));

describeMembershipContract('createPostgresMembershipRepository (Postgres)', () => ({
  repository: repositories.memberships,
  async seed(userId, orgId) {
    githubId += 1;
    await orgs.insert({
      id: orgId,
      githubOrg: orgId,
      installationId: null,
      githubAccountId: null,
      createdAt: at,
    });
    const avatarUrl = `https://avatars.test/${userId}`;
    await repositories.users.upsertByGithubId({
      id: userId,
      githubId,
      login: userId,
      avatarUrl,
      now: at,
    });
  },
}));

interface ImageRow {
  hash: string;
  size_bytes: number;
  width: number;
  height: number;
  last_referenced_at: Date;
}

const imageHarness = () => ({
  ...repositories,
  seedProject,
  async stored(hash: string) {
    const [row] = await postgres.rows<ImageRow>('SELECT * FROM images WHERE hash = $1', [hash]);
    if (row === undefined) return null;
    const { size_bytes: sizeBytes, width, height, last_referenced_at: lastReferencedAt } = row;
    return { hash: row.hash, sizeBytes, width, height, lastReferencedAt };
  },
});

describeImageContract('createPostgresImageRepository (Postgres)', imageHarness);
describeImageRetention('createPostgresImageRepository (Postgres)', imageHarness);

describe('createPostgresOrgRepository (Postgres)', () => {
  it('inserts an org and reads it back', async () => {
    const org = {
      id: createFakeIdGenerator('org').next(),
      githubOrg: 'example-org',
      installationId: 4242,
      githubAccountId: 7001,
      createdAt: createFakeClock().now(),
    };

    await orgs.insert(org);

    expect(await orgs.findById(org.id)).toEqual(org);
  });

  it('returns null for an org that does not exist', async () => {
    expect(await orgs.findById('org-missing')).toBeNull();
  });
});

describe('createPostgresImageRepository and deleted projects (Postgres)', () => {
  it('names no org by the uploads of a deleted project', async () => {
    const gone = await repositories.projects.create(newProject('gone'));
    const hash = 'e'.repeat(64);
    await repositories.images.recordUpload(gone.id, hash, gone.createdAt);
    expect(await repositories.images.uploaderOrgs(hash, 'user')).toHaveLength(1);

    await repositories.projects.markDeleted(gone.id, at);

    expect(await repositories.images.uploaderOrgs(hash, 'user')).toEqual([]);
  });

  it('reads how many pixels the project lets an unchanged story differ by', async () => {
    const { id } = await repositories.projects.create(newProject('rows-limit'));

    await postgres.rows('UPDATE projects SET max_diff_pixels = 0 WHERE id = $1', [id]);

    expect((await repositories.projects.findById(id))?.maxDiffPixels).toBe(0);
  });
});

// What the interfaces never return, so only the rows can show it.
describe('Postgres rows the interfaces do not return (Postgres)', () => {
  it('stores the time of the latest sign-in', async () => {
    const user = { id: 'user-ll', githubId: 9501, login: 'll', avatarUrl: 'https://a.test/ll' };
    await repositories.users.upsertByGithubId({ ...user, now: at });
    await repositories.users.upsertByGithubId({ ...user, now: new Date(at.getTime() + 1000) });

    const rows = await postgres.rows<{ last_login_at: Date }>(
      'SELECT last_login_at FROM users WHERE id = $1',
      ['user-ll'],
    );
    expect(rows).toEqual([{ last_login_at: new Date(at.getTime() + 1000) }]);
  });

  it('keeps the time of the first upload of an image by a project', async () => {
    await repositories.projects.create(newProject('up-first'));
    const hash = 'up-first'.padEnd(64, 'f');
    await repositories.images.recordUpload('project-up-first', hash, at);
    await repositories.images.recordUpload('project-up-first', hash, new Date(at.getTime() + 5));

    const rows = await postgres.rows<{ created_at: Date }>(
      'SELECT created_at FROM project_images WHERE project_id = $1 AND hash = $2',
      ['project-up-first', hash],
    );
    expect(rows).toEqual([{ created_at: at }]);
  });
});

describe('createPostgresStorybookRepository rows (Postgres)', () => {
  it('finds no Storybook of a deleted project', async () => {
    const projectId = await seedProject('sb-gone');
    await repositories.storybooks.open({
      id: 'sb-gone',
      projectId,
      sha: 'a'.repeat(40),
      branch: 'main',
      prNumber: null,
      storybookVersion: null,
      manifest: '[]',
      manifestHash: '0'.repeat(64),
      fileCount: 0,
      totalBytes: 0,
      createdAt: at,
    });
    expect(await repositories.storybooks.findById('sb-gone')).not.toBeNull();

    await postgres.rows("UPDATE projects SET deleted_at = now() WHERE id = 'project-sb-gone'");

    expect(await repositories.storybooks.findById('sb-gone')).toBeNull();
  });
});

describe('the hash of a revoked token in projects.token_hash (Postgres)', () => {
  // As in src/repositories/project-token.repository.test.ts.
  async function migrated(key: string): Promise<string> {
    const id = await seedProject(key);
    await postgres.db
      .update(projects)
      .set({ tokenHash: `token-hash-${key}` })
      .where(eq(projects.id, id));
    await repositories.projectTokens.create(id, newToken(`${key}-2`), at);
    return id;
  }

  async function oldHash(id: string): Promise<string | null | undefined> {
    const [row] = await postgres.db.select().from(projects).where(eq(projects.id, id));
    return row?.tokenHash;
  }

  it('stays when another token is revoked, and goes with its own', async () => {
    const id = await migrated('legacy');

    expect(await repositories.projectTokens.revoke(id, 'token-legacy-2', at)).toBe(true);
    expect(await oldHash(id)).toBe('token-hash-legacy');

    expect(await repositories.projectTokens.revoke(id, 'token-legacy', at)).toBe(true);
    expect(await oldHash(id)).toBeNull();
  });

  it('goes when every token of the project is revoked', async () => {
    const id = await migrated('legacy-all');

    await repositories.projectTokens.revokeAll(id, at);

    expect(await oldHash(id)).toBeNull();
  });
});
