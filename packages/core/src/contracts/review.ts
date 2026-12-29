import { z } from 'zod';

import { FeatureFlags } from '../features.ts';
import { Build } from './build.ts';
import { BuildStatusSummary, SnapshotCounts } from './build-summary.ts';
import { CommentBody } from './comment.ts';
import { ProjectSummary } from './project.ts';
import { Snapshot } from './snapshot.ts';

/** A reviewer, as GitHub login identified them. */
export const ReviewerUser = z.object({
  id: z.string().min(1),
  githubId: z.number().int().positive(),
  login: z.string().min(1),
  avatarUrl: z.url(),
});
export type ReviewerUser = z.infer<typeof ReviewerUser>;

/** `GET /api/me` response; 401 when there is no session. */
/** The signed-in reviewer, and which features this server has turned on (ADR 0048). */
export const MeResponse = z.object({ user: ReviewerUser, features: FeatureFlags });
export type MeResponse = z.infer<typeof MeResponse>;

/**
 * `GET /api/projects` response: the projects whose org the reviewer belongs to. `incomplete` when
 * the reviewer may belong to an org that could not be checked this time, so a project of theirs may
 * be missing; asking again checks further ones.
 */
export const ListProjectsResponse = z.object({
  projects: z.array(ProjectSummary),
  incomplete: z.boolean().default(false),
});
export type ListProjectsResponse = z.infer<typeof ListProjectsResponse>;

/**
 * A reviewer's decision on a snapshot. `undo` takes back whatever was decided: the snapshot waits for
 * a review again, and an approval of its change is withdrawn, as a denial does.
 */
export const ReviewDecision = z.enum(['approve', 'deny', 'undo']);
export type ReviewDecision = z.infer<typeof ReviewDecision>;

/**
 * `POST /api/snapshots/:id/review` request body. The `reason` of a denial is kept as a comment of
 * kind `denial`, so it needs the `comments` feature.
 */
export const ReviewRequest = z
  .object({ decision: ReviewDecision, reason: CommentBody.optional() })
  .refine(({ decision, reason }) => reason === undefined || decision === 'deny', {
    path: ['reason'],
    message: 'only a denial has a reason',
  });
export type ReviewRequest = z.infer<typeof ReviewRequest>;

/** `POST /api/snapshots/:id/review` response: the snapshot and its build after the decision. */
export const ReviewSnapshotResponse = z.object({
  snapshot: Snapshot,
  build: Build,
  summary: BuildStatusSummary,
  counts: SnapshotCounts,
});
export type ReviewSnapshotResponse = z.infer<typeof ReviewSnapshotResponse>;

/**
 * `POST /api/builds/:id/approve-all` response. `approvedCount` is how many pending changes this
 * request approved; `skippedCount` is how many were pending when it started but were decided by
 * another review before it committed, and so were left as that review decided them (ADR 0026).
 */
export const ApproveAllResponse = z.object({
  build: Build,
  summary: BuildStatusSummary,
  counts: SnapshotCounts,
  approvedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
});
export type ApproveAllResponse = z.infer<typeof ApproveAllResponse>;

/** The most snapshots one `POST /api/builds/:id/review` may decide. */
export const maxReviewSnapshots = 500;

/**
 * `POST /api/builds/:id/review` request body: one decision on several snapshots of the build,
 * such as every unreviewed story of a component. With `onlyPending`, a snapshot somebody has
 * decided meanwhile keeps that decision: send it when the reviewer saw all of them unreviewed.
 */
export const ReviewSnapshotsRequest = z.object({
  decision: ReviewDecision,
  snapshotIds: z.array(z.string().min(1)).min(1).max(maxReviewSnapshots),
  onlyPending: z.boolean().optional(),
});
export type ReviewSnapshotsRequest = z.infer<typeof ReviewSnapshotsRequest>;

/**
 * `POST /api/builds/:id/review` response: the build after the decision. `decidedCount` is how
 * many of the snapshots it changed; one already decided that way is left as it was and not
 * counted. `skippedCount` is how many keep another decision than this one because of `onlyPending`;
 * a server that predates it sends none.
 */
export const ReviewSnapshotsResponse = z.object({
  build: Build,
  summary: BuildStatusSummary,
  counts: SnapshotCounts,
  decidedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative().default(0),
});
export type ReviewSnapshotsResponse = z.infer<typeof ReviewSnapshotsResponse>;
