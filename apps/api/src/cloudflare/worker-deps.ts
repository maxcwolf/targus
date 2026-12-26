import { waitUntil } from 'cloudflare:workers';

import { createAppDeps, type AppDeps, type StorageDeps } from '../composition.ts';
import { loadConfig, type ApiConfig } from '../config.ts';
import { createApprovalRepository } from '../repositories/approval.repository.ts';
import { D1BuildRepository } from '../repositories/build.repository.ts';
import { createCommentRepository } from '../repositories/comment.repository.ts';
import { createFileRepository } from '../repositories/file.repository.ts';
import { createImageRepository } from '../repositories/image.repository.ts';
import { createMembershipRepository } from '../repositories/membership.repository.ts';
import { createNotificationRepository } from '../repositories/notification.repository.ts';
import { createProjectRepository } from '../repositories/project.repository.ts';
import { createProjectTokenRepository } from '../repositories/project-token.repository.ts';
import { createQuarantineRepository } from '../repositories/quarantine.repository.ts';
import { createSessionRepository } from '../repositories/session.repository.ts';
import { createStorybookRepository } from '../repositories/storybook.repository.ts';
import { createUserRepository } from '../repositories/user.repository.ts';
import { createWebhookRepository } from '../repositories/webhook.repository.ts';
import { R2FileStore } from '../storage/r2-file-store.ts';
import { R2ImageStore } from '../storage/r2-image-store.ts';
import { S3FileStore } from '../storage/s3-file-store.ts';
import { S3ImageStore } from '../storage/s3-image-store.ts';
import type { Bindings } from './bindings.ts';

/** The object stores `config` names (ADR 0041): its S3 bucket when set, else the R2 binding. */
function objectStoresFor(
  config: Pick<ApiConfig, 's3'>,
  bucket: R2Bucket,
  images: ReturnType<typeof createImageRepository>,
): Pick<StorageDeps, 'imageStore' | 'fileStore'> {
  if (config.s3 === null) {
    return { imageStore: new R2ImageStore(bucket, images), fileStore: new R2FileStore(bucket) };
  }
  const send = (request: Request) => fetch(request);
  return {
    imageStore: new S3ImageStore(config.s3, images, send),
    fileStore: new S3FileStore(config.s3, send),
  };
}

/** The D1 repositories and the object stores (R2, or S3 when configured) over the bindings. */
export function createCloudflareStorage(
  env: Pick<Bindings, 'DB' | 'IMAGES'>,
  config: Pick<ApiConfig, 's3'>,
): StorageDeps {
  const images = createImageRepository(env.DB);
  return {
    projects: createProjectRepository(env.DB),
    projectTokens: createProjectTokenRepository(env.DB),
    builds: new D1BuildRepository(env.DB),
    approvals: createApprovalRepository(env.DB),
    comments: createCommentRepository(env.DB),
    quarantine: createQuarantineRepository(env.DB),
    webhooks: createWebhookRepository(env.DB),
    notifications: createNotificationRepository(env.DB),
    images,
    ...objectStoresFor(config, env.IMAGES, images),
    files: createFileRepository(env.DB),
    storybooks: createStorybookRepository(env.DB),
    users: createUserRepository(env.DB),
    sessions: createSessionRepository(env.DB),
    memberships: createMembershipRepository(env.DB),
  };
}

/** Turn the Worker `env` into the app's plain dependencies; throws when the config is invalid. */
export function createWorkerDeps(env: Bindings): AppDeps {
  const config = loadConfig(env);
  return createAppDeps(config, createCloudflareStorage(env, config), {
    defer: (work) => {
      waitUntil(work());
    },
  });
}
