import { PGlite } from '@electric-sql/pglite';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { describe, expect, inject, it } from 'vitest';

// Migration 0001 (ADR 0050) on a database that already holds projects, builds and snapshots. It
// runs on PGlite even when the other tests run on a server: it needs a database half migrated.

const [initial, foundation] = readMigrationFiles({
  migrationsFolder: inject('postgresMigrationsFolder'),
});

/** Apply one migration as drizzle's migrator does: in a transaction. */
function apply(db: PGlite, migration: typeof initial): Promise<void> {
  return db.transaction(async (tx) => {
    for (const statement of migration?.sql ?? []) await tx.exec(statement);
  });
}

const at = "'2026-01-01T00:00:00Z'";

/** Two org rows of one account, a project of the newer, and a build with one snapshot. */
async function seeded(): Promise<PGlite> {
  const db = new PGlite();
  await apply(db, initial);
  await db.exec(`
    INSERT INTO orgs (id, github_org, installation_id, github_account_id, created_at)
      VALUES ('o1', 'old-name', 7, 9, ${at}), ('o2', 'new-name', 7, 9, '2026-01-02T00:00:00Z');
    INSERT INTO projects (id, org_id, repo, name, token_hash, created_at)
      VALUES ('p1', 'o2', 'New-Name/App', 'App', 'hash-p1', ${at});
    INSERT INTO builds (id, project_id, number, sha, branch, "trigger", device, status, created_at)
      VALUES ('b1', 'p1', 1, 'sha', 'main', 'main', 'iPhone 16', 'passed', ${at});
    INSERT INTO snapshots (id, build_id, story_id, variant, state, review)
      VALUES ('s1', 'b1', 'card', 'default', 'changed', 'approved'),
        ('s2', 'b1', 'form', 'default', 'unchanged', 'approved');`);
  return db;
}

describe('Postgres migration 0001 on existing rows', () => {
  it('backfills the token, the account id and the project of each snapshot', async () => {
    const db = await seeded();

    await apply(db, foundation);

    const rows = async (query: string) => (await db.query(query)).rows;
    expect(await rows('SELECT id, github_account_id FROM orgs ORDER BY id')).toEqual([
      { id: 'o1', github_account_id: null },
      { id: 'o2', github_account_id: 9 },
    ]);
    expect(await rows('SELECT token_hash, pr_comments, deleted_at FROM projects')).toEqual([
      { token_hash: 'hash-p1', pr_comments: false, deleted_at: null },
    ]);
    expect(await rows('SELECT id, project_id, name, token_hash, hint FROM project_tokens')).toEqual(
      [{ id: 'p1', project_id: 'p1', name: 'Default', token_hash: 'hash-p1', hint: null }],
    );
    expect(await rows('SELECT target, partial, skipped_count FROM builds')).toEqual([
      { target: '', partial: false, skipped_count: 0 },
    ]);
    expect(await rows('SELECT id, project_id FROM snapshots ORDER BY id')).toEqual([
      { id: 's1', project_id: 'p1' },
      { id: 's2', project_id: null },
    ]);
  });

  it('changes nothing when a repository has two projects in different cases', async () => {
    const db = await seeded();
    await db.exec(`INSERT INTO projects (id, org_id, repo, name, token_hash, created_at)
      VALUES ('p2', 'o2', 'new-name/app', 'App', 'hash-p2', ${at})`);

    await expect(apply(db, foundation)).rejects.toThrow('projects_repo_lower_unique');

    await expect(db.query('SELECT * FROM project_tokens')).rejects.toThrow('does not exist');
  });
});
