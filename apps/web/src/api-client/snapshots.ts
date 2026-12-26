import {
  type ReviewDecision,
  type ReviewRequest,
  ReviewSnapshotResponse,
} from '@targus/core/browser';

import { postJson } from './http.ts';

/** `POST /api/snapshots/:id/review`: approve or deny one snapshot, or take that back. */
export function reviewSnapshot(
  snapshotId: string,
  decision: ReviewDecision,
): Promise<ReviewSnapshotResponse> {
  const body: ReviewRequest = { decision };
  return postJson(
    `/api/snapshots/${encodeURIComponent(snapshotId)}/review`,
    ReviewSnapshotResponse,
    body,
  );
}
