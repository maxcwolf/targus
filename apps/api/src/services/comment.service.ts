import {
  TargusError,
  type BuildCommentsResponse,
  type Comment,
  type CommentThread,
  type CommentThreadResponse,
  type ListCommentsResponse,
  type SnapshotCommentCounts,
} from '@targus/core';

import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { CommentRecord } from '../ports/comment-repository.ts';
import {
  requireBuildAccess,
  requireProjectAccess,
  requireSnapshotAccess,
} from './access.service.ts';
import { announceComment, type AnnounceDeps } from './announce.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';

type CommentDeps = AnnounceDeps &
  Pick<ServiceDeps, 'comments' | 'github' | 'memberships' | 'projects'>;

/** What a comment is written on. */
interface CommentedOn {
  readonly build: BuildRecord;
  readonly snapshot: SnapshotRecord;
}

function toComment({ id, kind, body, author, createdAt, editedAt }: CommentRecord): Comment {
  return { id, kind, body, author, createdAt, editedAt };
}

/** The threads of `records`, which hold each one's first comment, ordered by when that was written. */
function toThreads(records: readonly CommentRecord[]): CommentThread[] {
  return records
    .filter(({ parentId }) => parentId === null)
    .map((first) => {
      const replies = records.filter(({ parentId }) => parentId === first.id);
      return {
        id: first.id,
        snapshotId: first.snapshotId,
        build: { id: first.buildId, number: first.buildNumber },
        comments: [first, ...replies].map(toComment),
        resolvedAt: first.resolvedAt,
        resolvedBy: first.resolvedBy,
      };
    });
}

/** A comment of a project the reviewer may open. */
async function requireComment(
  deps: CommentDeps,
  reviewer: Reviewer,
  commentId: string,
): Promise<CommentRecord> {
  const comment = await deps.comments.findById(commentId);
  const project = comment === null ? null : await deps.projects.findById(comment.projectId);
  if (comment === null || project === null) {
    throw new TargusError('not_found', `no comment ${commentId}`);
  }
  await requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project);
  return comment;
}

/** As `requireComment`, for the comment that opened a thread. */
async function requireThread(
  deps: CommentDeps,
  reviewer: Reviewer,
  threadId: string,
): Promise<CommentRecord> {
  const comment = await requireComment(deps, reviewer, threadId);
  if (comment.parentId === null) return comment;
  throw new TargusError('bad_request', `comment ${threadId} is a reply: name its thread instead`);
}

async function threadResponse(
  deps: CommentDeps,
  { id, parentId }: Pick<CommentRecord, 'id' | 'parentId'>,
): Promise<CommentThreadResponse> {
  const [thread] = toThreads(await deps.comments.listThread(parentId ?? id));
  if (thread === undefined) throw new TargusError('not_found', `no comment ${id}`);
  return { thread };
}

/** Store a comment on a snapshot, which opens a thread without a `parentId`; resolves to its id. */
async function writeComment(
  deps: Pick<ServiceDeps, 'clock' | 'comments' | 'ids'>,
  { user }: Reviewer,
  { build, snapshot }: CommentedOn,
  { parentId, kind, body }: Pick<CommentRecord, 'parentId' | 'kind' | 'body'>,
): Promise<string> {
  const id = deps.ids.next();
  await deps.comments.create({
    id,
    projectId: build.projectId,
    buildId: build.id,
    snapshotId: snapshot.id,
    platform: build.platform,
    storyId: snapshot.storyId,
    variant: snapshot.variant,
    parentId,
    kind,
    body,
    authorId: user.id,
    createdAt: deps.clock.now(),
  });
  return id;
}

/** Keep why the reviewer denied a snapshot, when they said so. */
export async function addDenialReason(
  deps: Pick<ServiceDeps, 'clock' | 'comments' | 'ids'>,
  reviewer: Reviewer,
  on: CommentedOn,
  reason: string | undefined,
): Promise<void> {
  if (reason === undefined) return;
  await writeComment(deps, reviewer, on, { parentId: null, kind: 'denial', body: reason });
}

/** `GET /api/snapshots/:id/comments`. */
export async function listComments(
  deps: CommentDeps,
  reviewer: Reviewer,
  snapshotId: string,
): Promise<ListCommentsResponse> {
  const { build, snapshot } = await requireSnapshotAccess(deps, reviewer, snapshotId);
  return { threads: toThreads(await deps.comments.listForSnapshot(build, snapshot)) };
}

/** `GET /api/builds/:id/comments`. */
export async function countComments(
  deps: CommentDeps,
  reviewer: Reviewer,
  buildId: string,
): Promise<BuildCommentsResponse> {
  const { build } = await requireBuildAccess(deps, { kind: 'reviewer', reviewer }, buildId);
  const counts = new Map<string, SnapshotCommentCounts>();
  for (const { snapshotId, comments, resolved } of await deps.comments.countForBuild(build)) {
    const before = counts.get(snapshotId);
    counts.set(snapshotId, {
      snapshotId,
      comments: (before?.comments ?? 0) + comments,
      unresolved: (before?.unresolved ?? 0) + (resolved ? 0 : 1),
    });
  }
  return { snapshots: [...counts.values()] };
}

/** `POST /api/snapshots/:id/comments`: open a thread. */
export async function addComment(
  deps: CommentDeps,
  reviewer: Reviewer,
  snapshotId: string,
  body: string,
): Promise<CommentThreadResponse> {
  const on = await requireSnapshotAccess(deps, reviewer, snapshotId);
  const id = await writeComment(deps, reviewer, on, { parentId: null, kind: 'comment', body });
  await announceComment(deps, on.project, on, { id, author: reviewer.user.login, body });
  return threadResponse(deps, { id, parentId: null });
}

/**
 * `POST /api/comments/:id/replies`. A reply belongs to the build and snapshot of its thread. A resolved
 * thread is opened again: whoever answers it did not see that it was resolved, and has more to say.
 */
export async function replyToThread(
  deps: CommentDeps,
  reviewer: Reviewer,
  threadId: string,
  body: string,
): Promise<CommentThreadResponse> {
  const thread = await requireThread(deps, reviewer, threadId);
  const on = await requireSnapshotAccess(deps, reviewer, thread.snapshotId);
  const id = await writeComment(deps, reviewer, on, { parentId: thread.id, kind: 'comment', body });
  if (thread.resolvedAt !== null) await deps.comments.setResolved(thread.id, null);
  await announceComment(deps, on.project, on, { id, author: reviewer.user.login, body });
  return threadResponse(deps, thread);
}

/** `PATCH /api/comments/:id`: only its author may change a comment. */
export async function editComment(
  deps: CommentDeps,
  reviewer: Reviewer,
  commentId: string,
  body: string,
): Promise<CommentThreadResponse> {
  const comment = await requireComment(deps, reviewer, commentId);
  if (comment.author.id !== reviewer.user.id) {
    throw new TargusError('forbidden', 'only the author of a comment can change it');
  }
  if (comment.body !== body) await deps.comments.edit(comment.id, body, deps.clock.now());
  return threadResponse(deps, comment);
}

/** `PUT /api/comments/:id/resolved`. Resolving a resolved thread leaves who resolved it. */
export async function resolveThread(
  deps: CommentDeps,
  reviewer: Reviewer,
  threadId: string,
  resolved: boolean,
): Promise<CommentThreadResponse> {
  const thread = await requireThread(deps, reviewer, threadId);
  if ((thread.resolvedAt !== null) !== resolved) {
    const by = { userId: reviewer.user.id, at: deps.clock.now() };
    await deps.comments.setResolved(thread.id, resolved ? by : null);
  }
  return threadResponse(deps, thread);
}
