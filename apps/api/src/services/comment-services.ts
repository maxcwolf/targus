import type {
  BuildCommentsResponse,
  CommentThreadResponse,
  ListCommentsResponse,
} from '@targus/core';

import {
  addComment,
  countComments,
  editComment,
  listComments,
  replyToThread,
  resolveThread,
} from './comment.service.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';

/** The use-cases of comments, part of `Services`. */
export interface CommentServices {
  listComments(reviewer: Reviewer, snapshotId: string): Promise<ListCommentsResponse>;
  countComments(reviewer: Reviewer, buildId: string): Promise<BuildCommentsResponse>;
  addComment(reviewer: Reviewer, snapshotId: string, body: string): Promise<CommentThreadResponse>;
  replyToThread(reviewer: Reviewer, threadId: string, body: string): Promise<CommentThreadResponse>;
  editComment(reviewer: Reviewer, commentId: string, body: string): Promise<CommentThreadResponse>;
  resolveThread(
    reviewer: Reviewer,
    threadId: string,
    resolved: boolean,
  ): Promise<CommentThreadResponse>;
}

export function bindCommentServices(deps: ServiceDeps): CommentServices {
  return {
    listComments: (reviewer, snapshotId) => listComments(deps, reviewer, snapshotId),
    countComments: (reviewer, buildId) => countComments(deps, reviewer, buildId),
    addComment: (reviewer, snapshotId, body) => addComment(deps, reviewer, snapshotId, body),
    replyToThread: (reviewer, threadId, body) => replyToThread(deps, reviewer, threadId, body),
    editComment: (reviewer, commentId, body) => editComment(deps, reviewer, commentId, body),
    resolveThread: (reviewer, threadId, resolved) =>
      resolveThread(deps, reviewer, threadId, resolved),
  };
}
