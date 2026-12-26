import type { CommentThread, CommentThreadResponse } from '@targus/core/browser';

import { isRefusal, listComments } from '../../api-client/index.ts';
import { sendChange, type SentChange } from './changes.ts';

/** Whether the thread has what `change` was to make of it. */
function hasChange(thread: CommentThread, change: SentChange, userId: string): boolean {
  if (change.kind === 'resolve') {
    return thread.id === change.threadId && (thread.resolvedAt !== null) === change.resolved;
  }
  if (change.kind === 'edit') {
    return thread.comments.some(({ id, body }) => id === change.commentId && body === change.body);
  }
  const { known, body } = change;
  const candidates = change.kind === 'open' ? thread.comments.slice(0, 1) : thread.comments;
  if (known === undefined || (change.kind === 'reply' && thread.id !== change.threadId))
    return false;
  return candidates.some(
    (one) => one.author.id === userId && one.body === body && !known.includes(one.id),
  );
}

/** The thread with the change, if the API has stored it; undefined too when it cannot be asked. */
async function findStored(change: SentChange, userId: string): Promise<CommentThread | undefined> {
  try {
    const { threads } = await listComments(change.snapshotId);
    return threads.find((thread) => hasChange(thread, change, userId));
  } catch {
    return undefined;
  }
}

/**
 * Sends a change of the reviewer `userId`. On a bad connection the change can be stored and only its
 * answer be lost. So the threads are read before it counts as failed, and before it is sent again: a
 * comment would be there twice, and cannot be deleted.
 */
export async function storeChange(
  change: SentChange,
  userId: string,
): Promise<CommentThreadResponse> {
  const before = change.again ? await findStored(change, userId) : undefined;
  if (before) return { thread: before };
  try {
    return await sendChange(change);
  } catch (error) {
    const stored = isRefusal(error) ? undefined : await findStored(change, userId);
    if (stored) return { thread: stored };
    throw error;
  }
}

/** Whether the snapshot has `reason` as one of the reviewer's reasons to deny it. */
export async function isReasonStored(
  snapshotId: string,
  reason: string,
  userId: string,
): Promise<boolean> {
  const { threads } = await listComments(snapshotId);
  return threads.some(({ snapshotId: on, comments: [first] }) => {
    return (
      on === snapshotId &&
      first?.kind === 'denial' &&
      first.author.id === userId &&
      first.body === reason
    );
  });
}
