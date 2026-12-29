import type { SubmitResultsRequest } from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { acceptChanges, type AcceptDeps } from './review.service.ts';

/** Who approves a first build, or what a run accepts by itself: nobody did, so the server signs. */
export const serverApprover = 'targus';

/**
 * Approve what still waits on a stored build when the run asked for it (ADR 0058), and answer the
 * build as it then is: the same one when there was nothing to accept. Accepting is a write after the results, so a resend of the request
 * asks again: the first attempt may have ended between the two.
 */
export async function acceptIfAsked(
  deps: AcceptDeps,
  project: Project,
  build: BuildRecord,
  request: SubmitResultsRequest,
): Promise<BuildRecord> {
  if (request.autoAccept !== true || build.tally.pendingCount === 0) return build;
  return acceptChanges(deps, project, build, serverApprover);
}
