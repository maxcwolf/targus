import type { StorageDeps } from '../composition.ts';
import { createPostgresApprovalRepository } from './approval.repository.ts';
import { PostgresBuildRepository } from './build.repository.ts';
import { createPostgresCommentRepository } from './comment.repository.ts';
import type { PostgresDatabase } from './database.ts';
import { createPostgresFileRepository } from './file.repository.ts';
import { createPostgresImageRepository } from './image.repository.ts';
import { createPostgresMembershipRepository } from './membership.repository.ts';
import { createPostgresNotificationRepository } from './notification.repository.ts';
import { createPostgresProjectRepository } from './project.repository.ts';
import { createPostgresProjectTokenRepository } from './project-token.repository.ts';
import { createPostgresQuarantineRepository } from './quarantine.repository.ts';
import { createPostgresSessionRepository } from './session.repository.ts';
import { createPostgresStorybookRepository } from './storybook.repository.ts';
import { createPostgresUserRepository } from './user.repository.ts';
import { createPostgresWebhookRepository } from './webhook.repository.ts';

/** Every repository a host needs, over one Postgres client; the host adds its object stores. */
export type PostgresRepositories = Omit<StorageDeps, 'imageStore' | 'fileStore'>;

/** The Postgres repositories over `db`, whose schema the host has already migrated. */
export function createPostgresRepositories(db: PostgresDatabase): PostgresRepositories {
  return {
    projects: createPostgresProjectRepository(db),
    projectTokens: createPostgresProjectTokenRepository(db),
    builds: new PostgresBuildRepository(db),
    approvals: createPostgresApprovalRepository(db),
    comments: createPostgresCommentRepository(db),
    quarantine: createPostgresQuarantineRepository(db),
    webhooks: createPostgresWebhookRepository(db),
    notifications: createPostgresNotificationRepository(db),
    images: createPostgresImageRepository(db),
    files: createPostgresFileRepository(db),
    storybooks: createPostgresStorybookRepository(db),
    users: createPostgresUserRepository(db),
    sessions: createPostgresSessionRepository(db),
    memberships: createPostgresMembershipRepository(db),
  };
}
