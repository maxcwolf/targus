import { describe, expect, it } from 'vitest';

import { newBuild, newProject } from '../test/support/fixtures.ts';
import { createRecordingGitHub } from '../test/support/github-recorder.ts';
import { createTestDeps } from '../test/support/in-memory.ts';
import { createCapturingLogger } from '../test/support/logs.ts';
import { runJobs } from './jobs.ts';

const threeHours = 3 * 3_600_000;

/** Deps with one build whose run died, and a logger. */
async function setup(github = createRecordingGitHub()) {
  const deps = createTestDeps({ github });
  const logger = createCapturingLogger();
  const project = await deps.projects.create(newProject('jobs', { installationId: 42 }));
  await deps.builds.create(newBuild('dead', project.id));
  deps.clock.advance(threeHours);
  return { deps, logger, observe: { clock: deps.clock, logger } };
}

const parsed = (lines: readonly string[]) => lines.map((line) => JSON.parse(line) as unknown);

describe('runJobs', () => {
  it('runs each job and writes a line for it', async () => {
    const { deps, logger, observe } = await setup();

    await runJobs(deps, observe, ['abandoned-builds', 'retention']);

    const line = { level: 'info', event: 'job', durationMs: 0 };
    expect(parsed(logger.lines)).toEqual([
      { ...line, job: 'abandoned-builds', counts: { builds: 1 } },
      { ...line, job: 'retention', counts: { builds: 0, images: 0, files: 0 } },
    ]);
  });

  it('writes what a job noticed as warnings', async () => {
    const { deps, logger, observe } = await setup(createRecordingGitHub([], { failCreates: 1 }));

    await runJobs(deps, observe, ['abandoned-builds']);

    expect(parsed(logger.lines)).toMatchObject([
      {
        level: 'warn',
        counts: { builds: 1 },
        warnings: [{ event: 'check_run_create_failed', reason: 'GitHub is down' }],
      },
    ]);
  });

  it('goes on after a job that fails, and then fails', async () => {
    const { deps, logger, observe } = await setup();
    const abandon = () => Promise.reject(new Error('D1 is down'));
    const broken = { ...deps, builds: { ...deps.builds, abandon } };

    await expect(runJobs(broken, observe, ['abandoned-builds', 'retention'])).rejects.toThrow(
      'failed: abandoned-builds',
    );

    expect(parsed(logger.lines)).toMatchObject([
      {
        level: 'error',
        job: 'abandoned-builds',
        error: { code: 'internal', message: 'D1 is down' },
      },
      { level: 'info', job: 'retention' },
    ]);
  });
});

describe('the jobs of notifications', () => {
  it('sends the messages that are due, and forgets those of long ago', async () => {
    const { deps, logger, observe } = await setup();
    const row = { id: 'n', projectId: 'project-jobs', subject: 'pr:7' };
    await deps.notifications.touchPullRequest(row, deps.clock.now());

    await runJobs(deps, observe, ['notifications', 'old-notifications']);
    deps.clock.advance(91 * 24 * 3_600_000);
    await runJobs(deps, observe, ['old-notifications']);

    expect(parsed(logger.lines)).toMatchObject([
      { job: 'notifications', counts: { messages: 1 } },
      { job: 'old-notifications', counts: { forgotten: 0 } },
      { job: 'old-notifications', counts: { forgotten: 1 } },
    ]);
  });
});
