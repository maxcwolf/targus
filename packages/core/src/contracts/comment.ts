import { z } from 'zod';

/** The longest comment, in UTF-16 code units. */
export const maxCommentLength = 4000;

/**
 * What a reviewer writes, as plain text: it is stored and returned as it is, and shown as text, never
 * as HTML or Markdown. The NUL character is refused because Postgres cannot store it.
 */
export const CommentBody = z
  .string()
  .trim()
  .min(1)
  .max(maxCommentLength)
  .refine((body) => !body.includes('\u0000'), 'a comment cannot contain a NUL character');
export type CommentBody = z.infer<typeof CommentBody>;

/** A comment on a snapshot. A `denial` is the reason a reviewer gave when they denied it. */
export const Comment = z.object({
  id: z.string().min(1),
  kind: z.enum(['comment', 'denial']),
  body: z.string().min(1),
  /** `id` is the reviewer's own (`GET /api/me`), so the page knows which comments are theirs. */
  author: z.object({ id: z.string().min(1), login: z.string().min(1), avatarUrl: z.url() }),
  createdAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable(),
});
export type Comment = z.infer<typeof Comment>;

/** A comment that opened a thread, its replies, and where it was written. */
export const CommentThread = z.object({
  /** The id of its first comment. */
  id: z.string().min(1),
  /** The snapshot it is on; of an earlier build when the thread is still open there. */
  snapshotId: z.string().min(1),
  build: z.object({ id: z.string().min(1), number: z.number().int().positive() }),
  /** The first comment, then the replies, oldest first. */
  comments: z.array(Comment).min(1),
  /** When and by whom it was resolved; both null while it is open. */
  resolvedAt: z.iso.datetime().nullable(),
  resolvedBy: z.string().min(1).nullable(),
});
export type CommentThread = z.infer<typeof CommentThread>;

/**
 * `GET /api/snapshots/:id/comments` response, oldest thread first: every thread on the snapshot, and
 * those on the same story, variant, platform and target in earlier builds of the same pull request (or,
 * without one, the same branch) that were still open when this build was made.
 */
export const ListCommentsResponse = z.object({ threads: z.array(CommentThread) });
export type ListCommentsResponse = z.infer<typeof ListCommentsResponse>;

/** How many comments a snapshot shows, replies included, and how many of its threads are open. */
export const SnapshotCommentCounts = z.object({
  snapshotId: z.string().min(1),
  comments: z.number().int().positive(),
  unresolved: z.number().int().nonnegative(),
});
export type SnapshotCommentCounts = z.infer<typeof SnapshotCommentCounts>;

/**
 * `GET /api/builds/:id/comments` response: the snapshots of the build that have comments, counted over
 * the threads `ListCommentsResponse` has for each.
 */
export const BuildCommentsResponse = z.object({ snapshots: z.array(SnapshotCommentCounts) });
export type BuildCommentsResponse = z.infer<typeof BuildCommentsResponse>;

/**
 * Request body of `POST /api/snapshots/:id/comments`, which opens a thread, of
 * `POST /api/comments/:id/replies`, which answers the thread `:id`, and of `PATCH /api/comments/:id`,
 * which changes a comment of one's own.
 */
export const CommentRequest = z.object({ body: CommentBody });
export type CommentRequest = z.infer<typeof CommentRequest>;

/** `PUT /api/comments/:id/resolved` request body: whether the thread `:id` is resolved. */
export const ResolveThreadRequest = z.object({ resolved: z.boolean() });
export type ResolveThreadRequest = z.infer<typeof ResolveThreadRequest>;

/** The answer to every change of a comment: its thread as it now is. */
export const CommentThreadResponse = z.object({ thread: CommentThread });
export type CommentThreadResponse = z.infer<typeof CommentThreadResponse>;
