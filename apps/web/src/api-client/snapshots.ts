import {
  type ReviewDecision,
  type ReviewRequest,
  ReviewSnapshotResponse,
} from '@targus/core/browser';

import { postJson } from './http.ts';

/**
 * `POST /api/snapshots/:id/review`: approve or deny one snapshot, or take that back. The `reason` of a
 * denial becomes a comment on it.
 */
export function reviewSnapshot(
  snapshotId: string,
  decision: ReviewDecision,
  reason?: string,
): Promise<ReviewSnapshotResponse> {
  const body: ReviewRequest = reason === undefined ? { decision } : { decision, reason };
  return postJson(
    `/api/snapshots/${encodeURIComponent(snapshotId)}/review`,
    ReviewSnapshotResponse,
    body,
  );
}
