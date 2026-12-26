import {
  type Comment,
  CommentRequest,
  type CommentThread,
  ResolveThreadRequest,
} from '@targus/core/browser';
import { http, HttpResponse } from 'msw';

import { reviewer } from './fixtures.ts';

/** A thread of the stub API, and the snapshots that show it: its own, and those of later builds. */
interface StoredThread extends CommentThread {
  readonly shownOn: readonly string[];
}

export const commentState: {
  threads: StoredThread[];
  /** `METHOD /path` and the body of every change, in order. */
  calls: [string, unknown][];
} = { threads: [], calls: [] };

export function resetComments(): void {
  commentState.threads = [];
  commentState.calls = [];
}

const writtenAt = '2026-11-03T12:00:00.000Z';

/** A comment as the API answers it: the reviewer's own unless it says otherwise. */
export function comment(id: string, fields: Partial<Comment> = {}): Comment {
  const { id: userId, login, avatarUrl } = reviewer;
  const author = { id: userId, login, avatarUrl };
  const written = { kind: 'comment', createdAt: writtenAt, editedAt: null } as const;
  return { id, body: `Text of ${id}`, author, ...written, ...fields };
}

export const hubot = {
  id: 'user-2',
  login: 'hubot',
  avatarUrl: 'https://avatars.githubusercontent.com/u/2',
};

/** Stores a thread on `snapshotId` of build 12. */
export function storeThread(
  snapshotId: string,
  comments: [Comment, ...Comment[]],
  fields: Partial<StoredThread> = {},
): void {
  commentState.threads.push({
    id: comments[0].id,
    snapshotId,
    shownOn: [snapshotId],
    build: { id: 'build-12', number: 12 },
    comments,
    resolvedAt: null,
    resolvedBy: null,
    ...fields,
  });
}

const shownOn = (snapshotId: unknown): StoredThread[] =>
  commentState.threads.filter((thread) => thread.shownOn.some((id) => id === snapshotId));

/** Stores what `change` makes of the thread, and answers it. */
function answer(isIt: (thread: StoredThread) => boolean, change: Partial<StoredThread>) {
  commentState.threads = commentState.threads.map((thread) =>
    isIt(thread) ? { ...thread, ...change } : thread,
  );
  return HttpResponse.json({ thread: commentState.threads.find(isIt) });
}

async function record(request: Request): Promise<unknown> {
  const body: unknown = await request.json();
  commentState.calls.push([`${request.method} ${new URL(request.url).pathname}`, body]);
  return body;
}

export const commentHandlers = [
  http.get('*/api/builds/:buildId/comments', () => {
    const ids = [...new Set(commentState.threads.flatMap((thread) => thread.shownOn))];
    const snapshots = ids.map((snapshotId) => {
      const threads = shownOn(snapshotId);
      return {
        snapshotId,
        comments: threads.flatMap(({ comments }) => comments).length,
        unresolved: threads.filter(({ resolvedAt }) => resolvedAt === null).length,
      };
    });
    return HttpResponse.json({ snapshots });
  }),
  http.get('*/api/snapshots/:id/comments', ({ params }) =>
    HttpResponse.json({ threads: shownOn(params.id) }),
  ),
  http.post('*/api/snapshots/:id/comments', async ({ params, request }) => {
    const { body } = CommentRequest.parse(await record(request));
    const id = `new-${String(commentState.calls.length)}`;
    storeThread(String(params.id), [comment(id, { body })]);
    return answer((thread) => thread.id === id, {});
  }),
  http.post('*/api/comments/:id/replies', async ({ params, request }) => {
    const { body } = CommentRequest.parse(await record(request));
    const thread = commentState.threads.find(({ id }) => id === params.id);
    const reply = comment(`new-${String(commentState.calls.length)}`, { body });
    const comments = [...(thread?.comments ?? []), reply];
    return answer(({ id }) => id === params.id, { comments, resolvedAt: null, resolvedBy: null });
  }),
  http.patch('*/api/comments/:id', async ({ params, request }) => {
    const { body } = CommentRequest.parse(await record(request));
    const isIt = ({ comments }: StoredThread) => comments.some(({ id }) => id === params.id);
    const comments = commentState.threads
      .find(isIt)
      ?.comments.map((one) => (one.id === params.id ? { ...one, body, editedAt: writtenAt } : one));
    return answer(isIt, comments ? { comments } : {});
  }),
  http.put('*/api/comments/:id/resolved', async ({ params, request }) => {
    const { resolved } = ResolveThreadRequest.parse(await record(request));
    return answer(
      ({ id }) => id === params.id,
      resolved
        ? { resolvedAt: writtenAt, resolvedBy: reviewer.login }
        : { resolvedAt: null, resolvedBy: null },
    );
  }),
];
