import { describe, expect, it } from 'vitest';

import { replayMigrations } from '../../test/support/replay-migrations.ts';

// Migration 0012 (ADR 0050) on a database that already holds projects, builds and snapshots.

const org = (id: string, login: string, accountId: number | null, createdAt: number) =>
  `INSERT INTO \`orgs\` (id, github_org, installation_id, github_account_id, created_at)
   VALUES ('${id}', '${login}', 7, ${String(accountId)}, ${String(createdAt)})`;

const project = (id: string, repo: string) =>
  `INSERT INTO \`projects\` (id, org_id, repo, name, default_branch, token_hash, created_at)
   VALUES ('${id}', 'o1', '${repo}', 'App', 'trunk', 'hash-${id}', 5)`;

const build = (id: string, projectId: string) =>
  `INSERT INTO \`builds\` (id, project_id, number, sha, branch, "trigger", device, status, created_at)
   VALUES ('${id}', '${projectId}', 1, 'sha', 'trunk', 'main', 'iPhone 16', 'passed', 6)`;

const snapshot = (id: string, buildId: string, state: string) =>
  `INSERT INTO \`snapshots\` (id, build_id, story_id, variant, state, review)
   VALUES ('${id}', '${buildId}', 'card--${id}', 'default', '${state}', 'approved')`;

describe('migration 0012 on existing rows', () => {
  it('keeps each project and its token, which project_tokens now holds too', async () => {
    const db = replayMigrations('m12a_');
    await db.applyBefore('0012');
    await db.run(org('o1', 'example-org', 1, 1));
    await db.run(project('p1', 'Example-Org/App'));
    await db.run(project('p2', 'example-org/web'));

    await db.apply('0012');

    const projects = await db.run('SELECT * FROM `projects` ORDER BY id');
    const kept = { org_id: 'o1', name: 'App', default_branch: 'trunk', created_at: 5 };
    const added = { max_diff_pixels: null, pr_comments: 0, deleted_at: null };
    expect(projects.results).toEqual([
      { id: 'p1', repo: 'Example-Org/App', token_hash: 'hash-p1', ...kept, ...added },
      { id: 'p2', repo: 'example-org/web', token_hash: 'hash-p2', ...kept, ...added },
    ]);
    const tokens = await db.run('SELECT * FROM `project_tokens` ORDER BY id');
    const unknown = { hint: null, created_by: null, last_used_at: null, revoked_at: null };
    const first = { name: 'Default', created_at: 5, ...unknown };
    expect(tokens.results).toEqual([
      { id: 'p1', project_id: 'p1', token_hash: 'hash-p1', ...first },
      { id: 'p2', project_id: 'p2', token_hash: 'hash-p2', ...first },
    ]);
    // Builds still reference the table: a build of a project that does not exist is refused.
    await expect(db.run(build('b0', 'nope'))).rejects.toThrow(/FOREIGN KEY/);
  });

  it('gives the snapshots history shows the project of their build, and each build the defaults', async () => {
    const db = replayMigrations('m12b_');
    await db.applyBefore('0012');
    await db.run(org('o1', 'example-org', 1, 1));
    await db.run(project('p1', 'example-org/app'));
    await db.run(project('p2', 'example-org/web'));
    await db.run(build('b1', 'p1'));
    await db.run(build('b2', 'p2'));
    await db.run(snapshot('s1', 'b1', 'unchanged'));
    await db.run(snapshot('s2', 'b2', 'changed'));
    await db.run(snapshot('s3', 'b1', 'removed'));

    await db.apply('0012');

    const snapshots = await db.run('SELECT id, project_id FROM `snapshots` ORDER BY id');
    expect(snapshots.results).toEqual([
      // Most rows are unchanged, no query reads their project, and D1 bills each row written.
      { id: 's1', project_id: null },
      { id: 's2', project_id: 'p2' },
      { id: 's3', project_id: 'p1' },
    ]);
    const builds = await db.run(
      'SELECT target, runtime, partial, first_build, skipped_count, abandoned_at FROM `builds`',
    );
    const defaults = { target: '', runtime: null, partial: 0, first_build: 0, skipped_count: 0 };
    expect(builds.results).toEqual(Array(2).fill({ ...defaults, abandoned_at: null }));
  });
});

describe('migration 0012 on duplicates', () => {
  it('leaves an account id with its newest org, and lets two orgs share a login', async () => {
    const db = replayMigrations('m12c_');
    await db.applyBefore('0012');
    await db.run(org('o1', 'old-name', 9, 1));
    await db.run(org('o2', 'new-name', 9, 2));
    await db.run(org('o3', 'newest-name', 9, 2));
    await db.run(org('o4', 'other', 10, 1));
    await db.run(org('o5', 'never-read', null, 1));
    await db.run(org('o6', 'never-read-2', null, 1));

    await db.apply('0012');

    const orgs = await db.run('SELECT id, github_account_id AS account FROM `orgs` ORDER BY id');
    expect(orgs.results).toEqual([
      { id: 'o1', account: null },
      { id: 'o2', account: null },
      { id: 'o3', account: 9 },
      { id: 'o4', account: 10 },
      { id: 'o5', account: null },
      { id: 'o6', account: null },
    ]);
    await db.run(org('o7', 'other', 11, 3));
    await expect(db.run(org('o8', 'again', 10, 3))).rejects.toThrow(/UNIQUE/);
  });

  it('changes nothing when a repository has two projects in different cases', async () => {
    const db = replayMigrations('m12d_');
    await db.applyBefore('0012');
    await db.run(org('o1', 'example-org', 1, 1));
    await db.run(project('p1', 'Example-Org/App'));
    await db.run(project('p2', 'example-org/app'));

    await expect(db.apply('0012')).rejects.toThrow(/UNIQUE/);

    await expect(db.run('SELECT * FROM `project_tokens`')).rejects.toThrow(/no such table/);
    const projects = await db.run('SELECT id, token_hash FROM `projects` ORDER BY id');
    expect(projects.results).toEqual([
      { id: 'p1', token_hash: 'hash-p1' },
      { id: 'p2', token_hash: 'hash-p2' },
    ]);
  });
});
