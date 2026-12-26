import { env } from 'cloudflare:workers';

import { describeNotificationContract } from '../../test/support/contracts/notification.contract.ts';
import { describeWebhookContract } from '../../test/support/contracts/webhook.contract.ts';
import { newProject } from '../../test/support/fixtures.ts';
import { createTestDeps } from '../../test/support/in-memory.ts';
import { createNotificationRepository } from './notification.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createUserRepository } from './user.repository.ts';
import { createWebhookRepository } from './webhook.repository.ts';

const seedProject = async (key: string) =>
  (await createProjectRepository(env.DB).create(newProject(key))).id;

describeNotificationContract('createNotificationRepository (local D1)', () => ({
  repository: createNotificationRepository(env.DB),
  seedProject,
}));
describeWebhookContract('createWebhookRepository (local D1)', () => ({
  repository: createWebhookRepository(env.DB),
  notifications: createNotificationRepository(env.DB),
  users: createUserRepository(env.DB),
  seedProject,
}));

/** One set of doubles for a whole suite, as the tests of one D1 file share its database. */
const doubles = createTestDeps();
const seedDouble = async (key: string) => (await doubles.projects.create(newProject(key))).id;

describeNotificationContract('in-memory notifications double', () => ({
  repository: doubles.notifications,
  seedProject: seedDouble,
}));
describeWebhookContract('in-memory webhooks double', () => ({
  ...doubles,
  repository: doubles.webhooks,
  seedProject: seedDouble,
}));
