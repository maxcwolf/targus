import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { D1BuildRepository } from './build.repository.ts';
import { createImageRepository } from './image.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createProjectTokenRepository } from './project-token.repository.ts';
import { createStorybookRepository } from './storybook.repository.ts';

// D1 bills every row a query reads, so the lookups that would otherwise walk all of a project's
// builds, or every tenant's rows, must stay on their index (ADR 0050).

/** How D1 would run `query`, one line per step; what its parameters are bound to is no matter. */
async function explain(query: string): Promise<string> {
  const parameters = Array<null>(query.split('?').length - 1).fill(null);
  const { results } = await env.DB.prepare(`EXPLAIN QUERY PLAN ${query}`)
    .bind(...parameters)
    .all<{ detail: string }>();
  return results.map((step) => step.detail).join('\n');
}

/** The plan of the last statement `run` sends to D1. */
async function planOf(run: (database: D1Database) => Promise<unknown>): Promise<string> {
  let last = '';
  const recording = new Proxy(env.DB, {
    get(target, key) {
      if (key !== 'prepare') return Reflect.get(target, key) as unknown;
      return (query: string) => {
        last = query;
        return target.prepare(query);
      };
    },
  });
  await run(recording);
  return explain(last);
}

describe('query plans on D1', () => {
  it('reads the history of a story from its own snapshots, not from every build', async () => {
    const story = { storyId: 'card', variant: 'default', platform: 'ios' } as const;

    const plan = await planOf((db) => new D1BuildRepository(db).listStoryHistory('p', story, 20));

    expect(plan).toMatch(/^SEARCH snapshots USING INDEX snapshots_story_history_idx/);
    expect(plan).not.toContain('SCAN');
  });

  it('reads the library from the builds of the branch', async () => {
    const scope = { platform: 'ios', target: '' } as const;
    const scopes = await planOf((db) =>
      new D1BuildRepository(db).listBaselineScopesOnBranch('p', 'main'),
    );
    const latest = await planOf((db) =>
      new D1BuildRepository(db).findLatestBaselineOnLine('p', scope, {
        branch: 'main',
        prNumber: null,
      }),
    );

    expect(scopes).toContain('builds_branch_platform_target_idx');
    expect(latest).toMatch(/^SEARCH builds USING INDEX builds_branch_platform_target_idx/);
    // Newest first straight from the index, so the walk can stop at the first that qualifies.
    expect(`${scopes}\n${latest}`).not.toMatch(/SCAN|USE TEMP B-TREE FOR ORDER BY/);
  });

  it('finds a project by its repository or a token without a scan', async () => {
    const byRepo = await planOf((db) => createProjectRepository(db).findByRepo('example-org/app'));
    const byToken = await planOf((db) => createProjectTokenRepository(db).findLive('hash'));

    expect(byRepo).toContain('projects_repo_lower_unique');
    expect(byToken).toContain('project_tokens_token_hash_unique');
    expect(`${byRepo}\n${byToken}`).not.toContain('SCAN');
  });

  it('finds the Storybook of a commit or a branch without a scan', async () => {
    const byCommit = await planOf((db) =>
      createStorybookRepository(db).findReady('p', { sha: 'a' }),
    );
    const byBranch = await planOf((db) =>
      createStorybookRepository(db).findReady('p', { branch: 'main' }),
    );

    expect(byCommit).toContain(
      'storybooks_project_sha_branch_manifest_unique (project_id=? AND sha=?)',
    );
    expect(byBranch).toContain('storybooks_project_branch_idx (project_id=? AND branch=?)');
  });
});

describe('query plans of the lists of builds', () => {
  it('reads the newest builds of a branch from the builds of the branch', async () => {
    const newest = await planOf((db) =>
      new D1BuildRepository(db).listNewestCompletedOnBranch('p', 'dev', { pullRequests: true }),
    );

    expect(newest).toContain('builds_branch_platform_target_idx (project_id=? AND branch=?)');
    expect(newest).toContain('builds_project_number_unique (project_id=? AND number=?)');
    expect(newest).not.toContain('SCAN');
  });

  it('reads the builds list and the branches from the newest builds of the project', async () => {
    const page = await planOf((db) =>
      new D1BuildRepository(db).listForProject('p', { limit: 50, branch: 'dev' }),
    );
    const branches = await planOf((db) => new D1BuildRepository(db).listRecentBranches('p'));

    // Newest first straight from the index, so the walk ends with the page, or at the 500th build.
    const walk = 'SEARCH builds USING INDEX builds_project_number_unique (project_id=?)';
    expect(page).toBe(walk);
    expect(branches).toMatch(/^CO-ROUTINE recent\n/);
    expect(branches.split('\n').filter((step) => step.includes('builds'))).toEqual([walk]);
  });
});

describe('query plan of an image read by a reviewer', () => {
  it('starts from the uploads of the one image, not from every tenant', async () => {
    const plan = await planOf((db) => createImageRepository(db).uploaderOrgs('hash', 'user'));

    expect(plan).toMatch(/^SEARCH project_images USING .*project_images_hash_idx/);
    expect(plan).not.toContain('SCAN');
  });
});

// Lookups the features built on the new tables need; no repository sends them yet.
describe('query plans the schema was made for', () => {
  it('finds the newest build of a branch, platform and target in order', async () => {
    const plan = await explain(
      `SELECT * FROM builds WHERE project_id = ? AND branch = ? AND platform = ? AND target = ?
       AND status <> 'in_progress' ORDER BY number DESC LIMIT 1`,
    );

    expect(plan).toContain('builds_branch_platform_target_idx');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  it('finds builds that never got their results among those in progress', async () => {
    const plan = await explain(
      "SELECT * FROM builds WHERE status = 'in_progress' AND created_at < ? ORDER BY created_at",
    );

    expect(plan).toBe('SEARCH builds USING INDEX builds_in_progress_created_at_idx (created_at<?)');
  });

  it("finds a snapshot's thread, and the open threads of a pull request", async () => {
    const thread = await explain(
      'SELECT * FROM comments WHERE snapshot_id = ? ORDER BY created_at',
    );
    const open = await explain(
      `SELECT comments.* FROM builds JOIN comments
       ON comments.project_id = builds.project_id AND comments.build_id = builds.id
       WHERE builds.project_id = ? AND builds.branch = ?
       AND comments.resolved_at IS NULL AND comments.parent_id IS NULL`,
    );

    expect(thread).toBe('SEARCH comments USING INDEX comments_snapshot_id_idx (snapshot_id=?)');
    expect(open).not.toContain('SCAN');
  });
});
