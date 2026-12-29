import { emptyTally } from '@targus/core';
import { env } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';

import { newBuild } from '../../test/support/fixtures.ts';
import type { NewsLine } from '../ports/build-repository.ts';
import { createApprovalRepository } from './approval.repository.ts';
import { D1BuildRepository } from './build.repository.ts';
import { createCommentRepository } from './comment.repository.ts';
import { createImageRepository } from './image.repository.ts';
import { createNotificationRepository } from './notification.repository.ts';
import { createProjectRepository } from './project.repository.ts';
import { createProjectTokenRepository } from './project-token.repository.ts';
import { createQuarantineRepository } from './quarantine.repository.ts';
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

/** The database, with every statement prepared on it given to `record`. */
function recordingDatabase(record: (query: string) => unknown): D1Database {
  return new Proxy(env.DB, {
    get(target, key) {
      if (key === 'batch') return target.batch.bind(target);
      if (key !== 'prepare') return Reflect.get(target, key) as unknown;
      return (query: string) => {
        record(query);
        return target.prepare(query);
      };
    },
  });
}

/** The plan of the last statement `run` sends to D1, or of the last that begins with `verb`. */
async function planOf(run: (database: D1Database) => Promise<unknown>, verb = ''): Promise<string> {
  let last = '';
  await run(
    recordingDatabase((query) => {
      if (query.startsWith(verb)) last = query;
    }),
  );
  return explain(last);
}

describe('query plans on D1', () => {
  it('reads the history of a story from its own snapshots, not from every build', async () => {
    const story = { storyId: 'card', variant: 'default', platform: 'ios' } as const;

    const plan = await planOf((db) =>
      new D1BuildRepository(db).listStoryHistory('p', story, { limit: 20 }),
    );

    expect(plan).toMatch(/^SEARCH snapshots USING INDEX snapshots_story_history_idx/);
    expect(plan).not.toContain('SCAN');
  });

  it('looks up the approvals of the stories asked for, not all the project ever gave', async () => {
    const change = { storyId: 'card', variant: 'default', fromHash: null };

    const plan = await planOf((db) => createApprovalRepository(db).listFrom('p', [change]));

    expect(plan).toMatch(/^SCAN change VIRTUAL TABLE/);
    expect(plan).toContain('(project_id=? AND story_id=? AND variant=? AND from_hash=?)');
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

    expect(scopes).toContain(
      'builds_branch_platform_target_idx (project_id=? AND branch=? AND platform=? AND target>?)',
    );
    expect(latest).toMatch(/^SEARCH builds USING INDEX builds_branch_platform_target_idx/);
    // Newest first straight from the index, so the walk can stop at the first that qualifies.
    expect(`${scopes}\n${latest}`).not.toMatch(/SCAN (?!scopes)|USE TEMP B-TREE FOR ORDER BY/);
  });
});

describe('query plans of what a page or a run asks for by name', () => {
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
      createStorybookRepository(db).findReady('p', { branch: 'main', pullRequests: false }),
    );

    expect(byCommit).toContain(
      'storybooks_project_sha_branch_manifest_unique (project_id=? AND sha=?)',
    );
    expect(byBranch).toContain('storybooks_project_branch_idx (project_id=? AND branch=?)');
  });
});

describe('query plans about how stories did', () => {
  it('reads how a story did lately from the last builds only', async () => {
    const story = { storyId: 'card', variants: ['default', 'dark'], platform: 'ios' } as const;

    const plan = await planOf((db) => new D1BuildRepository(db).listRecentCaptures('p', story, 50));

    expect(plan).toContain('SEARCH builds USING INDEX builds_project_number_unique (project_id=?)');
    expect(plan).toContain('snapshots_build_story_variant_unique');
    expect(plan).not.toMatch(/SCAN (builds|snapshots)/);
  });

  it('reads the quarantined stories and when each last gave trouble from their indexes', async () => {
    const plan = await planOf((db) => createQuarantineRepository(db).listForProject('p'));

    expect(plan).toContain('SEARCH s USING INDEX snapshots_story_history_idx');
    expect(plan).not.toContain('SCAN');
  });
});

describe('query plans of the lists of builds', () => {
  it('reads the newest builds of a branch from the builds of the branch', async () => {
    const newest = await planOf((db) =>
      new D1BuildRepository(db).listNewestCompletedOnBranch('p', 'dev', { pullRequests: true }),
    );

    expect(newest).toContain(
      'SEARCH of_scope USING INDEX builds_branch_platform_target_idx (project_id=? AND branch=? AND platform=? AND target=?)',
    );
    expect(newest).not.toMatch(/SCAN (?!scopes)/);
  });

  it('reads the builds to pick from off the branch, and stops at the last of them', async () => {
    const dev = { branch: 'dev', platform: 'ios', target: '' } as const;
    const plan = await planOf((db) =>
      new D1BuildRepository(db).listCompletedOnBranch('p', dev, { pullRequests: true, limit: 20 }),
    );

    expect(plan).toBe(
      'SEARCH builds USING INDEX builds_branch_platform_target_idx (project_id=? AND branch=? AND platform=? AND target=?)',
    );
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

/** Any build of a pull request. */
const build = {
  ...newBuild('b', 'p', { prNumber: 7 }),
  number: 1,
  tally: emptyTally,
  storiesHash: null,
  modulesHash: null,
  unaffectedCount: 0,
  checkDueAt: null,
};

describe('query plans of what came after a build', () => {
  it('finds a newer build of the line straight from its index', async () => {
    const plan = await planOf((db) => new D1BuildRepository(db).findNewerOnLine(build));

    expect(plan).toMatch(/^SEARCH builds USING INDEX builds_pr_idx/);
    expect(plan).not.toMatch(/SCAN|USE TEMP B-TREE FOR ORDER BY/);

    const onBranch = { ...build, prNumber: null, trigger: 'pr' } as const;
    const next = await planOf((db) => new D1BuildRepository(db).findNewerOnLine(onBranch));
    expect(next).toMatch(/^SEARCH builds USING INDEX builds_branch_platform_target_idx/);
    expect(next).not.toMatch(/SCAN|USE TEMP B-TREE FOR ORDER BY/);
  });

  it('finds the other builds of a commit from those of the commit', async () => {
    const plan = await planOf((db) => new D1BuildRepository(db).listSiblings(build));

    expect(plan).toContain('SEARCH builds USING INDEX builds_project_sha_idx');
    expect(plan).not.toMatch(/SCAN builds/);
  });

  it('finds the same change in later builds from the stories, not from the builds', async () => {
    const plan = await planOf((db) =>
      new D1BuildRepository(db).listLaterSnapshots('p', 1, ['card'], 'pending', 10),
    );

    expect(plan).toMatch(
      /^SEARCH snapshots USING INDEX snapshots_story_history_idx \(project_id=\? AND story_id=\?/,
    );
    expect(plan).not.toMatch(/SCAN (builds|snapshots)/);
  });

  it('finds the checks that are due among those alone', async () => {
    const plan = await planOf((db) =>
      new D1BuildRepository(db).listDueChecks(new Date(1), new Date(0), 10),
    );

    expect(plan).toBe('SEARCH builds USING INDEX builds_check_due_at_idx (check_due_at<?)');
  });

  it("finds a snapshot's threads and the open ones of the pull request without a scan", async () => {
    const plans: string[] = [];
    const recording = recordingDatabase((query) => plans.push(query));
    await createCommentRepository(recording).listForSnapshot(build, {
      id: 's',
      storyId: 'card',
      variant: 'default',
    });
    await createCommentRepository(recording).listThread('c');
    const [own = '', carried = '', ...threads] = await Promise.all(plans.map(explain));

    expect(own).toBe('SEARCH comments USING INDEX comments_snapshot_id_idx (snapshot_id=?)');
    // Through the branch, as its builds from before the pull request count too.
    expect(carried).toContain('SEARCH builds USING INDEX builds_branch_platform_target_idx');
    expect(carried).not.toContain('USE TEMP B-TREE');
    expect(carried).toContain('SEARCH comments USING INDEX comments_project_build_idx');
    expect(threads.join('\n')).toContain('comments_parent_id_idx');
    expect([carried, ...threads].join('\n')).not.toMatch(/SCAN (builds|comments|users)/);
  });
});

describe('query plans of notifications', () => {
  const news = {
    projectId: 'p',
    subject: '["pr",7,"ios",""]',
    buildNumber: 1,
    buildVersion: 0,
    state: 'approved',
    event: null,
  };

  it('takes on what is due from the due messages alone', async () => {
    const claim = { at: new Date(1), until: new Date(2), limit: 10 };
    const plan = await planOf((db) => createNotificationRepository(db).claimDue(claim));

    expect(plan).toContain('SEARCH notifications USING INDEX notifications_due_at_idx (due_at<?)');
    expect(plan).not.toMatch(/SCAN|USE TEMP B-TREE/);
  });

  it('finds the rows of a subject, and the newest builds of a pull request, from their index', async () => {
    const settle = await planOf((db) => createNotificationRepository(db).settle(news, new Date(1)));
    const planOfLine = (line: NewsLine) =>
      planOf((db) => new D1BuildRepository(db).listNewestOnLine('p', line));
    const newest = await planOfLine({ prNumber: 7 });
    const branch = await planOfLine({ branch: 'dev' });

    expect(settle).toContain('notifications_subject_channel_unique (project_id=? AND subject=?)');
    expect(newest).toContain('builds_pr_idx (project_id=? AND pr_number=?');
    expect(branch).toContain('builds_branch_platform_target_idx (project_id=? AND branch=?');
    expect(`${settle}\n${newest}\n${branch}`).not.toMatch(/SCAN (?!scopes)/);
  });
});

describe('query plans of the comments of a build', () => {
  it('counts them, and the ones carried over to it, without a scan', async () => {
    const plans: string[] = [];
    const recording = recordingDatabase((query) => plans.push(query));
    await createCommentRepository(recording).countForBuild(build);
    const [own = '', carried = ''] = await Promise.all(plans.map(explain));

    for (const plan of [own, carried]) {
      expect(plan).toContain('SEARCH comments USING INDEX comments_project_build_idx');
      expect(plan).toContain('comments_parent_id_idx');
      expect(plan).not.toMatch(/SCAN (builds|comments|reply|snapshots)/);
    }
    expect(carried).toMatch(/SEARCH snapshots USING .*snapshots_build_story_variant/);
  });
});

describe('query plans of thumbnails', () => {
  it('looks up the images asked for, not all the project ever sent', async () => {
    const plans = [
      await planOf((db) => createImageRepository(db).withoutThumbnail('p', ['hash'])),
      await planOf((db) => createImageRepository(db).findUpload('p', 'hash')),
    ];

    for (const plan of plans) {
      expect(plan).toMatch(/SEARCH project_images USING .*\(project_id=\? AND hash=\?\)/);
      expect(plan).toMatch(/SEARCH images USING .*\(hash=\?\)/);
      expect(plan).not.toMatch(/SCAN (project_)?images/);
    }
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
  it('finds builds that never got their results among those in progress', async () => {
    const plan = await explain(
      "SELECT * FROM builds WHERE status = 'in_progress' AND created_at < ? ORDER BY created_at",
    );

    expect(plan).toBe('SEARCH builds USING INDEX builds_in_progress_created_at_idx (created_at<?)');
  });
});

describe('query plans of the retention job', () => {
  it('counts the commits of every line in one pass, not once per old build', async () => {
    const request = { createdBefore: new Date(1), maxSnapshots: 10 };
    const plan = await planOf(
      (db) => new D1BuildRepository(db).prune(request, new Date(2)),
      'update',
    );

    const reads = plan.split('\n').filter((step) => / (builds|old|later) USING/.test(step));
    expect(reads.filter((step) => step.startsWith('SCAN'))).toHaveLength(1);
    expect(plan).toContain('SEARCH old USING INDEX builds_branch_platform_target_idx');
    expect(plan).toContain('SEARCH later USING INDEX builds_baseline_build_id_idx');
  });

  it('finds the images unused for longest from their index', async () => {
    const plan = await planOf((db) =>
      createImageRepository(db).forgetUnused(new Date(1), new Date(2), 10),
    );

    expect(plan).toMatch(/^SEARCH images USING (COVERING )?INDEX images_last_referenced_at_idx/);
    expect(plan).not.toContain('SCAN');
  });
});
