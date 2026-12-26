import type { QuarantineRow } from '../support/in-memory-quarantine.ts';
import type { TestPostgres } from './database.ts';

/** Store a quarantined story, which no repository does yet. */
export async function quarantineInPostgres(
  { repositories, rows }: TestPostgres,
  { projectId, platform, storyId, variant }: QuarantineRow,
): Promise<void> {
  const user = await repositories.users.upsertByGithubId({
    id: 'user-quarantiner',
    githubId: 9601,
    login: 'octocat',
    avatarUrl: 'https://avatars.test/octocat',
    now: new Date('2026-01-01T00:00:00.000Z'),
  });
  await rows(
    `INSERT INTO quarantined_stories
     (project_id, platform, story_id, variant, reason, created_by, created_at)
     VALUES ($1, $2, $3, $4, 'flaky', $5, now())`,
    [projectId, platform, storyId, variant, user.id],
  );
}
