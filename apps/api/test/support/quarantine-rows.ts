import { createUserRepository } from '../../src/repositories/user.repository.ts';
import type { QuarantineRow } from './in-memory-quarantine.ts';

/** Who the stored rows say quarantined a story. */
const quarantiner = {
  id: 'user-quarantiner',
  githubId: 9601,
  login: 'octocat',
  avatarUrl: 'https://avatars.test/octocat',
  now: new Date('2026-01-01T00:00:00.000Z'),
};

/** Store a quarantined story in D1, which no repository does yet. */
export async function quarantineInD1(database: D1Database, row: QuarantineRow): Promise<void> {
  const user = await createUserRepository(database).upsertByGithubId(quarantiner);
  await database
    .prepare(
      `INSERT INTO quarantined_stories
       (project_id, platform, story_id, variant, reason, created_by, created_at)
       VALUES (?, ?, ?, ?, 'flaky', ?, 0)`,
    )
    .bind(row.projectId, row.platform, row.storyId, row.variant, user.id)
    .run();
}
