import { checkRunName, type SkipReviewRequest, type SkipReviewResponse } from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { awaitsResults } from './build-lifetime.ts';
import { bestEffort, resendCheckRun } from './check-run.ts';
import { buildToOpen } from './check-state.ts';
import type { ServiceDeps } from './deps.ts';

type SkipDeps = Pick<ServiceDeps, 'builds' | 'clock' | 'config' | 'github' | 'log'>;

/** What the check of a commit without a build says. */
const states = {
  skipped: {
    status: 'completed',
    conclusion: 'success',
    summary: 'Skipped: nothing to review for this commit',
  },
  failed: { status: 'completed', conclusion: 'failure', summary: 'The run did not finish' },
} as const;

/** The build with results that the check of the commit is about, if there is one. */
async function buildOfCommit(
  deps: Pick<ServiceDeps, 'builds'>,
  project: Project,
  request: SkipReviewRequest,
): Promise<BuildRecord | undefined> {
  const newest = await deps.builds.listNewestForSha(project.id, request, request.sha);
  return buildToOpen(newest.filter((build) => !awaitsResults(build)));
}

/**
 * `POST /api/builds/skip`: let the check of a commit pass without a capture (ADR 0058), or fail
 * when a capture did not get as far as results, which nothing else would say (ADR 0069). No build is
 * stored, so the next one is compared with what it would have been compared with anyway. A commit
 * that has a build keeps the check of that build, whatever it says: skipping must not turn a change
 * green that somebody denied or has yet to look at, nor a second run that failed turn it red. The
 * builds are looked at once more after GitHub answered, for one whose results came in meanwhile.
 */
export async function skipReview(
  deps: SkipDeps,
  project: Project,
  request: SkipReviewRequest,
): Promise<SkipReviewResponse> {
  const check = checkRunName(request);
  const installationId = project.org.installationId;
  if ((await buildOfCommit(deps, project, request)) !== undefined) {
    return { check, notPosted: 'has_build' };
  }
  if (installationId === null) return { check, notPosted: 'no_installation' };
  const target = { installationId, repo: project.repo, headSha: request.sha };
  const { outcome, ciUrl } = request;
  const projectUrl = `${deps.config.publicUrl}/projects/${project.id}`;
  const url = outcome === 'failed' ? (ciUrl ?? projectUrl) : projectUrl;
  const created = await bestEffort(deps, 'check_run_create_failed', () =>
    deps.github.createCheckRun(target, check, states[outcome], url),
  );
  if (created === null) return { check, notPosted: 'failed' };
  // The no-op client of a server without a GitHub App answers 0.
  if (created.id === 0) return { check, notPosted: 'no_github_app' };
  const arrived = await buildOfCommit(deps, project, request);
  if (arrived === undefined) return { check, notPosted: null };
  await resendCheckRun(deps, installationId, project, arrived);
  return { check, notPosted: 'has_build' };
}
