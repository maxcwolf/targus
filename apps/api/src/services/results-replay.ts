import {
  buildStatusFromTally,
  TargusError,
  type SubmitResultsRequest,
  type SubmitResultsResponse,
} from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { announceResults, type AnnounceDeps } from './announce.ts';
import { acceptIfAsked } from './auto-accept.ts';
import { createCheckRun, reviewUrlOf, syncCheckRun } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';

type ReplayDeps = AnnounceDeps & Pick<ServiceDeps, 'approvals' | 'github'>;

type CheckRunPart = Pick<SubmitResultsResponse, 'checkRun' | 'checkRunMissing'>;

/**
 * What tells a resend of a results submission from other results (ADR 0031): the SHA-256 of
 * the validated request as JSON. The schema fixes the key order, and the CLI resends the body
 * it sent first, so every attempt of one submission has the same digest.
 */
export function resultsDigest(request: SubmitResultsRequest): Promise<string> {
  return sha256Hex(JSON.stringify(request));
}

function storedCheckRun(checkRunId: number | null): CheckRunPart | null {
  return checkRunId === null ? null : { checkRun: { id: checkRunId }, checkRunMissing: null };
}

/**
 * The check run of a replayed submission. A build that has none yet (creating it failed when the
 * results first came in) gets one now, in the state the build is in now. When another request holds
 * the claim on creating it, as the first attempt does while it waits on GitHub, the build is read
 * once more: the check run it stored since is answered, and one still being created is left to its
 * creator, with `pending`.
 */
async function replayCheckRun(
  deps: ReplayDeps,
  project: Project,
  build: BuildRecord,
): Promise<CheckRunPart> {
  const stored = storedCheckRun(build.checkRunId);
  if (stored !== null) return stored;
  const outcome = await createCheckRun(deps, project, build);
  if ('id' in outcome) return { checkRun: { id: outcome.id }, checkRunMissing: null };
  if (outcome.missing !== 'pending') return { checkRun: null, checkRunMissing: outcome.missing };
  const reread = await deps.builds.findAnyById(build.id);
  return (
    storedCheckRun(reread?.checkRunId ?? null) ?? { checkRun: null, checkRunMissing: 'pending' }
  );
}

/**
 * Answer a submission for a build that already has results. The same request as the one that
 * completed it (a retry after a lost response) answers as that one did, with the build's
 * summary as of now, since a review may have decided some changes since. Any other request is
 * a `conflict`, and so is every request for a build completed before digests were stored.
 */
export async function replayResults(
  deps: ReplayDeps,
  project: Project,
  build: BuildRecord,
  { request, digest }: { readonly request: SubmitResultsRequest; readonly digest: string },
): Promise<SubmitResultsResponse> {
  if ((await deps.builds.findResultsDigest(build.id)) !== digest) {
    throw new TargusError('conflict', `build ${build.id} already has other results`);
  }
  const accepted = await acceptIfAsked(deps, project, build, request);
  // The first attempt may have ended before it could.
  await announceResults(deps, project, build);
  // Accepted only now, so a check that was created before still asks for the review.
  if (accepted !== build && build.checkRunId !== null) await syncCheckRun(deps, project, build);
  const checkRun = await replayCheckRun(deps, project, build);
  return {
    build: { id: build.id, number: build.number },
    summary: buildStatusFromTally(accepted.tally),
    counts: accepted.tally.counts,
    reviewUrl: reviewUrlOf(deps, build.id),
    ...checkRun,
  };
}
