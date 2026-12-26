import { type BuildStatusSummary, type SubmitResultsRequest } from '@targus/core';

import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { acceptChanges } from './review.service.ts';

/** Who approves a first build, or what a run accepts by itself: nobody did, so the server signs. */
export const serverApprover = 'targus';

/**
 * Approve what still waits on a stored build when the run asked for it (ADR 0058), and answer the
 * summary the build then has. Accepting is a write after the results, so a resend of the request
 * asks again: the first attempt may have ended between the two.
 */
export async function acceptIfAsked(
  deps: Pick<ServiceDeps, 'approvals' | 'builds' | 'clock' | 'ids' | 'quarantine'>,
  project: Project,
  build: BuildRecord,
  request: SubmitResultsRequest,
  summary: BuildStatusSummary,
): Promise<BuildStatusSummary> {
  if (request.autoAccept !== true || summary.pendingCount === 0) return summary;
  return acceptChanges(deps, project, build, serverApprover);
}
