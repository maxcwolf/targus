import {
  baselineShaOrder,
  canBeBaseline,
  carriesOver,
  TargusError,
  type CreateBuildRequest,
  type FindBaselineRequest,
  type FindBaselineResponse,
} from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';

type BaselineDeps = Pick<ServiceDeps, 'builds'>;

/**
 * The baseline of the build `request` asks for (plan.md section 6, rule 1): the one its commit was
 * branched from, found by the shas the CLI sent, or, when none of those was ever built, the latest
 * of the same branch or pull request, so that what was approved there is not asked for again.
 */
async function resolveFor(
  deps: BaselineDeps,
  project: Project,
  request: FindBaselineRequest,
): Promise<BuildRecord | null> {
  const near = baselineShaOrder(request.mergeBaseSha, request.ancestors);
  const older = request.olderAncestors;
  // Asked for apart, as nearly every build is found among the first.
  return (
    (await deps.builds.findBaselineForShas(project.id, request, near)) ??
    (older.length === 0
      ? null
      : await deps.builds.findBaselineForShas(project.id, request, older)) ??
    (await deps.builds.findLatestBaselineOnLine(project.id, request, request))
  );
}

/** Whether `resolveFor` could have chosen `build` for `request`, now or when it had not a better. */
function isPermitted(build: BuildRecord, request: FindBaselineRequest): boolean {
  const { platform, target, branch, prNumber, mergeBaseSha, ancestors, olderAncestors } = request;
  const isInScope = build.platform === platform && build.target === target;
  const isOnLine = build.branch === branch && build.prNumber === prNumber;
  const isBefore = [mergeBaseSha, ...ancestors, ...olderAncestors].includes(build.sha);
  return isInScope && canBeBaseline(build) && (isOnLine || isBefore);
}

/**
 * The baseline a new build is compared with. A run that left stories out names the one it left them
 * out against, and gets that one even when the default branch has a newer build by now: the images it
 * did not capture are only known to be right there (ADR 0064).
 */
export async function baselineOf(
  deps: BaselineDeps,
  project: Project,
  request: CreateBuildRequest,
): Promise<BuildRecord | null> {
  const { baselineBuildId } = request;
  if (baselineBuildId === undefined) return resolveFor(deps, project, request);
  const build = await deps.builds.findById(project.id, baselineBuildId);
  if (build !== null && isPermitted(build, request)) return build;
  throw new TargusError(
    'conflict',
    `build ${baselineBuildId}, which this run was compared with, is not a baseline of it: run ` +
      '`targus run` again',
  );
}

/** `POST /api/builds/baseline`: the baseline such a build would have, and what it says of each story. */
export async function findBaseline(
  deps: BaselineDeps,
  project: Project,
  request: FindBaselineRequest,
): Promise<FindBaselineResponse> {
  const build = await resolveFor(deps, project, request);
  if (build === null) return { baseline: null };
  const snapshots = await deps.builds.listSnapshots(build.id);
  return {
    baseline: {
      id: build.id,
      number: build.number,
      sha: build.sha,
      device: build.device,
      runtime: build.runtime,
      hasModules: build.modulesHash !== null,
      partial: build.partial,
      stories: snapshots
        .filter(({ state }) => state !== 'removed')
        .map((snapshot) => ({
          storyId: snapshot.storyId,
          variant: snapshot.variant,
          carriesOver: carriesOver(snapshot),
        })),
    },
  };
}
