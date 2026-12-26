import type { Comment, CommentThread, CommentThreadResponse } from '@targus/core/browser';

import { editComment, openThread, replyToThread, resolveThread } from '../../api-client/index.ts';

/** What a reviewer does to the comments of the snapshot on screen. */
export type CommentChange = { readonly snapshotId: string } & (
  | { readonly kind: 'open'; readonly body: string }
  | { readonly kind: 'reply'; readonly threadId: string; readonly body: string }
  | { readonly kind: 'edit'; readonly commentId: string; readonly body: string }
  | { readonly kind: 'resolve'; readonly threadId: string; readonly resolved: boolean }
);

/** A change as it was sent, with what tells whether it was stored although its answer was lost. */
export type SentChange = CommentChange & {
  /** The ids of the comments that were there when it was first sent; undefined if they had not loaded. */
  readonly known: readonly string[] | undefined;
  /** It failed before, and is sent again unchanged. */
  readonly again: boolean;
};

export function sendChange(change: CommentChange): Promise<CommentThreadResponse> {
  switch (change.kind) {
    case 'open':
      return openThread(change.snapshotId, change.body);
    case 'reply':
      return replyToThread(change.threadId, change.body);
    case 'edit':
      return editComment(change.commentId, change.body);
    case 'resolve':
      return resolveThread(change.threadId, change.resolved);
  }
}

/** The draft of a new thread on a snapshot, of a reply, and of a new text for a comment. */
export const draftKeys = {
  open: (snapshotId: string) => `open:${snapshotId}`,
  reply: (threadId: string) => `reply:${threadId}`,
  edit: (commentId: string) => `edit:${commentId}`,
};

/** What a change is about. For one with a text it is the key of the draft that text came from. */
export function subjectOf(change: CommentChange): string {
  switch (change.kind) {
    case 'open':
      return draftKeys.open(change.snapshotId);
    case 'reply':
      return draftKeys.reply(change.threadId);
    case 'edit':
      return draftKeys.edit(change.commentId);
    case 'resolve':
      return `resolve:${change.threadId}`;
  }
}

/** A change that has been sent and not been answered. */
export interface PendingChange {
  readonly id: number;
  /** When it was sent, in milliseconds. */
  readonly sentAt: number;
  readonly change: CommentChange;
}

/** Whoever makes the change, and the build they make it on. */
export interface ChangeContext {
  readonly author: Comment['author'];
  readonly build: CommentThread['build'];
}

/** The start of the id of a comment, or a thread, that the server has not stored yet. */
const sending = 'sending-';

export const isSending = ({ id }: { readonly id: string }): boolean => id.startsWith(sending);

function newComment({ id, sentAt }: PendingChange, body: string, author: Comment['author']) {
  const createdAt = new Date(sentAt).toISOString();
  const comment: Comment = {
    id: `${sending}${String(id)}`,
    kind: 'comment',
    body,
    author,
    createdAt,
    editedAt: null,
  };
  return comment;
}

function changeThread(
  thread: CommentThread,
  pending: PendingChange,
  author: Comment['author'],
): CommentThread {
  const { change } = pending;
  if (change.kind === 'edit') {
    const comments = thread.comments.map((comment) =>
      comment.id === change.commentId ? { ...comment, body: change.body } : comment,
    );
    return { ...thread, comments };
  }
  if (change.kind === 'open' || change.threadId !== thread.id) return thread;
  if (change.kind === 'reply') {
    return { ...thread, comments: [...thread.comments, newComment(pending, change.body, author)] };
  }
  const now = new Date(pending.sentAt).toISOString();
  return change.resolved
    ? { ...thread, resolvedAt: now, resolvedBy: author.login }
    : { ...thread, resolvedAt: null, resolvedBy: null };
}

/**
 * The threads as they will be once the changes under way have been stored. Nothing has to be taken back
 * when one fails: it is then no longer under way.
 */
export function withPending(
  threads: readonly CommentThread[],
  pending: readonly PendingChange[],
  { author, build }: ChangeContext,
): readonly CommentThread[] {
  return pending.reduce<readonly CommentThread[]>((shown, one) => {
    if (one.change.kind !== 'open') {
      return shown.map((thread) => changeThread(thread, one, author));
    }
    const comment = newComment(one, one.change.body, author);
    const { snapshotId } = one.change;
    const comments = [comment];
    return [
      ...shown,
      { id: comment.id, snapshotId, build, comments, resolvedAt: null, resolvedBy: null },
    ];
  }, threads);
}
