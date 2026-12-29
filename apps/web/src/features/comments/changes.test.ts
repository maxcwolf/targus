import { describe, expect, it } from 'vitest';

import type { CommentThread } from '@targus/core/browser';

import { comment, hubot } from '../../test/comments-api.ts';
import { type CommentChange, isSending, type PendingChange, withPending } from './changes.ts';

const snapshotId = 'snap';
const build = { id: 'build-12', number: 12 };
const thread = (id: string): CommentThread => ({
  id,
  snapshotId,
  build,
  comments: [comment(id)],
  resolvedAt: null,
  resolvedBy: null,
});
const pending = (id: number, change: CommentChange): PendingChange => ({
  id,
  sentAt: Date.UTC(2026, 0, 1),
  change,
});
const show = (...changes: PendingChange[]) =>
  withPending([thread('a'), thread('b')], changes, { author: hubot, build });

describe('withPending', () => {
  it('shows the threads as they are while nothing is under way', () => {
    expect(show()).toEqual([thread('a'), thread('b')]);
  });

  it('adds what is being sent, in the order it was written', () => {
    const shown = show(
      pending(1, { snapshotId, kind: 'open', body: 'New' }),
      pending(2, { snapshotId, kind: 'reply', threadId: 'a', body: 'One' }),
      pending(3, { snapshotId, kind: 'reply', threadId: 'a', body: 'Two' }),
    );

    expect(shown.map(({ comments }) => comments.map(({ body }) => body))).toEqual([
      ['Text of a', 'One', 'Two'],
      ['Text of b'],
      ['New'],
    ]);
    expect(shown[0]?.comments.map(isSending)).toEqual([false, true, true]);
    expect(shown[2]).toMatchObject({
      resolvedAt: null,
      build,
      comments: [{ author: hubot, createdAt: '2026-01-01T00:00:00.000Z' }],
    });
  });

  it('shows a new text, and who resolved a thread or opened it again', () => {
    const [first, second] = show(
      pending(1, { snapshotId, kind: 'edit', commentId: 'a', body: 'Better' }),
      pending(2, { snapshotId, kind: 'resolve', threadId: 'b', resolved: true }),
    );

    expect(first).toMatchObject({ comments: [{ body: 'Better' }], resolvedBy: null });
    expect(second).toMatchObject({ resolvedBy: 'hubot', resolvedAt: '2026-01-01T00:00:00.000Z' });
    const again = show(
      pending(1, { snapshotId, kind: 'resolve', threadId: 'b', resolved: true }),
      pending(2, { snapshotId, kind: 'resolve', threadId: 'b', resolved: false }),
    );
    expect(again[1]).toMatchObject({ resolvedBy: null, resolvedAt: null });
  });
});
