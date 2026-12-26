import { describe, expect, it } from 'vitest';

import { postgresMaxBoundParameters } from '../../src/postgres/database.ts';
import { completionOf, openBuild, records } from '../support/contracts/build-harness.ts';
import { describeBuildAbandonContract } from '../support/contracts/build-abandon.contract.ts';
import { describeBuildBaselineContract } from '../support/contracts/build-baseline.contract.ts';
import { describeLaterBuilds } from '../support/contracts/build-later.contract.ts';
import { describeBuildHistory } from '../support/contracts/build-history.contract.ts';
import { describeBuildLists } from '../support/contracts/build-lists.contract.ts';
import { describeBuildPaging } from '../support/contracts/build-paging.contract.ts';
import { describeBuildPruneContract } from '../support/contracts/build-prune.contract.ts';
import { describeBuildResultsContract } from '../support/contracts/build-results.contract.ts';
import { describeBuildReviewContract } from '../support/contracts/build-review.contract.ts';
import { describeBuildContract } from '../support/contracts/build.contract.ts';
import { newBuild } from '../support/fixtures.ts';
import { postgresBuildHarness } from './build-harness.ts';
import { openTestPostgres } from './database.ts';

const postgres = await openTestPostgres('builds');
const harness = () => postgresBuildHarness(postgres);

describeBuildContract('PostgresBuildRepository (Postgres)', harness);
describeBuildBaselineContract('PostgresBuildRepository (Postgres)', harness);
describeBuildResultsContract('PostgresBuildRepository (Postgres)', harness);
describeBuildReviewContract('PostgresBuildRepository (Postgres)', harness);
describeBuildPaging('PostgresBuildRepository (Postgres)', harness);
describeBuildAbandonContract('PostgresBuildRepository (Postgres)', harness);
describeBuildPruneContract('PostgresBuildRepository (Postgres)', harness);
describeBuildLists('PostgresBuildRepository (Postgres)', harness);
describeBuildHistory('PostgresBuildRepository (Postgres)', harness);
describeLaterBuilds('PostgresBuildRepository (Postgres)', harness);

describe('PostgresBuildRepository.completeWithResults (Postgres)', () => {
  // A database copied from D1 may still hold a build the old non-atomic write wedged.
  it('replaces snapshots left on an in_progress build', async () => {
    const { buildId } = await openBuild(harness(), 'wedged');
    await postgres.rows(
      `INSERT INTO snapshots (id, build_id, story_id, variant, state, review)
       VALUES ('wedged-stale', $1, 'story-wedged-000', 'default', 'new', 'pending')`,
      [buildId],
    );
    const fresh = records(buildId, 'wedged', 1);
    const { repository } = harness();

    expect(await repository.completeWithResults(buildId, fresh, completionOf(fresh))).toBe(true);
    expect(await repository.listSnapshots(buildId)).toEqual(fresh);
  });

  it('stores more snapshots than one statement can bind parameters for', async () => {
    const { buildId } = await openBuild(harness(), 'many');
    const columns = 24;
    const many = records(buildId, 'many', Math.floor(postgresMaxBoundParameters / columns) + 5);
    const { repository } = harness();

    expect(await repository.completeWithResults(buildId, many, completionOf(many))).toBe(true);
    expect(await repository.listSnapshots(buildId)).toHaveLength(many.length);
  });

  it('answers false for a build that does not exist', async () => {
    const { repository } = harness();
    expect(await repository.completeWithResults('build-none', [], completionOf([]))).toBe(false);
  });
});

describe('PostgresBuildRepository.findLatestBaselineOnLine (Postgres)', () => {
  // A table nobody analyzed yet, as after a restore: Postgres then guesses, and must not guess a plan
  // that compares every build with every other. That took 8 seconds for these.
  it('is quick on a branch with many builds and no statistics', async () => {
    const { repository, seedProject } = harness();
    const projectId = await seedProject('long');
    await postgres.rows(
      `INSERT INTO builds (id, project_id, number, sha, branch, trigger, device, platform, target, status, created_at)
       SELECT 'long-' || i, $1, i, lpad(i::text, 40, '0'), 'main', 'main', 'iPhone 17', 'ios', '', 'passed', now()
       FROM generate_series(1, 300) AS i`,
      [projectId],
    );
    const scope = { platform: 'ios', target: '' } as const;
    const startedAt = performance.now();

    const latest = await repository.findLatestBaselineOnLine(projectId, scope, {
      branch: 'main',
      prNumber: null,
    });

    expect(latest?.number).toBe(300);
    expect(performance.now() - startedAt).toBeLessThan(2000);
  });
});

describe('PostgresBuildRepository.create (Postgres)', () => {
  // On a server these run on separate connections at once; without the lock on the project's
  // row two of them read the same highest number and one fails on the unique index.
  it('numbers builds opened at the same time 1 to n, with no number taken twice', async () => {
    const { repository, seedProject } = harness();
    const projectId = await seedProject('at-once');
    const ids = Array.from({ length: 12 }, (_, index) => `build-at-once-${String(index)}`);

    const created = await Promise.all(ids.map((id) => repository.create(newBuild(id, projectId))));

    expect(created.map((build) => build.number).sort((a, b) => a - b)).toEqual(
      ids.map((_, index) => index + 1),
    );
  });
});
