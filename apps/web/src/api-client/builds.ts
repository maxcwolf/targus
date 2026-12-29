import {
  ApproveAllResponse,
  BuildStories,
  GetBuildResponse,
  ListSnapshotsResponse,
  maxReviewSnapshots,
  type ReviewDecision,
  type ReviewSnapshotsRequest,
  ReviewSnapshotsResponse,
} from '@targus/core/browser';

import { ApiRequestError, getJson, postJson } from './http.ts';

function buildPath(buildId: string): string {
  return `/api/builds/${encodeURIComponent(buildId)}`;
}

/** `GET /api/builds/:id`: the build with its status summary and counts. */
export function getBuild(buildId: string): Promise<GetBuildResponse> {
  return getJson(buildPath(buildId), GetBuildResponse);
}

/** `GET /api/builds/:id/snapshots`, sorted by story id. */
export function listSnapshots(buildId: string): Promise<ListSnapshotsResponse> {
  return getJson(`${buildPath(buildId)}/snapshots`, ListSnapshotsResponse);
}

/** `GET /api/builds/:id/stories`: the props, args and more of its stories, or null for none. */
export async function getBuildStories(buildId: string): Promise<BuildStories | null> {
  try {
    return await getJson(`${buildPath(buildId)}/stories`, BuildStories);
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

/** `POST /api/builds/:id/approve-all`: approves every pending change in the build. */
export function approveAll(buildId: string): Promise<ApproveAllResponse> {
  return postJson(`${buildPath(buildId)}/approve-all`, ApproveAllResponse);
}

/**
 * `POST /api/builds/:id/review`: one decision on several snapshots of the build, in as many requests
 * as that takes. Answers with the build after the last one, and the numbers of all of them. With
 * `onlyPending`, snapshots another review decided stay as they are and are counted as skipped. A
 * failure leaves the parts before it decided.
 */
export async function reviewSnapshots(
  buildId: string,
  decision: ReviewDecision,
  snapshotIds: readonly string[],
  onlyPending = false,
): Promise<ReviewSnapshotsResponse> {
  const body: ReviewSnapshotsRequest = {
    decision,
    snapshotIds: snapshotIds.slice(0, maxReviewSnapshots),
    onlyPending,
  };
  const answer = await postJson(`${buildPath(buildId)}/review`, ReviewSnapshotsResponse, body);
  const rest = snapshotIds.slice(maxReviewSnapshots);
  if (rest.length === 0) return answer;
  const last = await reviewSnapshots(buildId, decision, rest, onlyPending);
  return {
    ...last,
    decidedCount: answer.decidedCount + last.decidedCount,
    skippedCount: answer.skippedCount + last.skippedCount,
  };
}
