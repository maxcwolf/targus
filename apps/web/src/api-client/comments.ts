import {
  BuildCommentsResponse,
  type CommentRequest,
  CommentThreadResponse,
  ListCommentsResponse,
  type ResolveThreadRequest,
} from '@targus/core/browser';

import { getJson, postJson, sendJson } from './http.ts';

const snapshotPath = (id: string): string => `/api/snapshots/${encodeURIComponent(id)}/comments`;
const commentPath = (id: string): string => `/api/comments/${encodeURIComponent(id)}`;

/** `GET /api/builds/:id/comments`: how many comments each snapshot of the build shows. */
export function countComments(buildId: string): Promise<BuildCommentsResponse> {
  return getJson(`/api/builds/${encodeURIComponent(buildId)}/comments`, BuildCommentsResponse);
}

/** `GET /api/snapshots/:id/comments`: its threads, and those carried over from earlier builds. */
export function listComments(snapshotId: string): Promise<ListCommentsResponse> {
  return getJson(snapshotPath(snapshotId), ListCommentsResponse);
}

/** `POST /api/snapshots/:id/comments`: opens a thread. */
export function openThread(snapshotId: string, text: string): Promise<CommentThreadResponse> {
  const body: CommentRequest = { body: text };
  return postJson(snapshotPath(snapshotId), CommentThreadResponse, body);
}

/** `POST /api/comments/:id/replies`. */
export function replyToThread(threadId: string, text: string): Promise<CommentThreadResponse> {
  const body: CommentRequest = { body: text };
  return postJson(`${commentPath(threadId)}/replies`, CommentThreadResponse, body);
}

/** `PATCH /api/comments/:id`: only a comment of one's own. */
export function editComment(commentId: string, text: string): Promise<CommentThreadResponse> {
  const body: CommentRequest = { body: text };
  return sendJson('PATCH', commentPath(commentId), CommentThreadResponse, body);
}

/** `PUT /api/comments/:id/resolved`: resolves a thread, or opens it again. */
export function resolveThread(threadId: string, resolved: boolean): Promise<CommentThreadResponse> {
  const body: ResolveThreadRequest = { resolved };
  return sendJson('PUT', `${commentPath(threadId)}/resolved`, CommentThreadResponse, body);
}
