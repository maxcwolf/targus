import { Link } from '@tanstack/react-router';
import type { CommentThread } from '@targus/core/browser';
import { type ReactElement, useState } from 'react';

import { Button } from '../../components/Button.tsx';
import { formatDateTime, plural } from '../../components/format.ts';
import { ActionError } from '../errors/index.ts';
import { type CommentChange, draftKeys, isSending } from './changes.ts';
import { CommentItem } from './CommentItem.tsx';
import { OnDemand } from './OnDemand.tsx';

/** What a change is, without the snapshot it is made from. */
export type ThreadChange = CommentChange extends infer Change
  ? Change extends CommentChange
    ? Omit<Change, 'snapshotId'>
    : never
  : never;

export interface ThreadProps {
  readonly thread: CommentThread;
  /** It is the reason of a denial that has been undone. */
  readonly undone: boolean;
  /** The build on screen; a thread of an earlier one says so. */
  readonly buildId: string;
  /** The reviewer's own id. */
  readonly userId: string;
  readonly onChange: (change: ThreadChange) => void;
  /** Why the last change of this subject was not stored (`subjectOf`). */
  readonly errorOf: (subject: string) => Error | null;
}

/** Where a thread that was carried over was written. */
function Origin({ thread }: { readonly thread: CommentThread }): ReactElement {
  const { build, snapshotId } = thread;
  return (
    <p className="thread-origin">
      Carried over from{' '}
      <Link
        to="/builds/$buildId/snapshots/$snapshotId"
        params={{ buildId: build.id, snapshotId }}
        search={{ filter: 'all', comments: 'open' }}
      >
        build {build.number}
      </Link>
    </p>
  );
}

/** Says by whom a thread was resolved. */
function Resolution({ thread }: { readonly thread: CommentThread }): ReactElement {
  const { resolvedAt, resolvedBy } = thread;
  return (
    <p className="thread-resolution">
      <strong>Resolved</strong> by {resolvedBy}
      {resolvedAt === null ? null : ` on ${formatDateTime(resolvedAt)}`}
    </p>
  );
}

function Comments({ thread, undone, userId, onChange, errorOf }: ThreadProps): ReactElement {
  return (
    <ol className="comments">
      {thread.comments.map((comment) => (
        <CommentItem
          key={comment.id}
          comment={comment}
          undone={undone}
          own={comment.author.id === userId}
          error={errorOf(draftKeys.edit(comment.id))}
          onEdit={(body) => {
            onChange({ kind: 'edit', commentId: comment.id, body });
          }}
        />
      ))}
    </ol>
  );
}

/** Resolving a thread or opening it again; answering an open one, and reading a resolved one. */
function Actions(
  props: ThreadProps & { readonly expanded: boolean; readonly onExpand: () => void },
): ReactElement {
  const { thread, onChange, errorOf, expanded, onExpand } = props;
  const resolved = thread.resolvedAt !== null;
  const threadId = thread.id;
  return (
    <div className="thread-actions">
      <Button
        size="small"
        onClick={() => {
          onChange({ kind: 'resolve', threadId, resolved: !resolved });
        }}
      >
        {resolved ? 'Open again' : 'Resolve'}
      </Button>
      {resolved ? (
        <Button size="small" variant="ghost" aria-expanded={expanded} onClick={onExpand}>
          {expanded ? 'Hide' : 'Show'} {plural(thread.comments.length, 'comment')}
        </Button>
      ) : (
        <OnDemand
          open="Reply"
          name="Reply"
          draftKey={draftKeys.reply(threadId)}
          submitLabel="Reply"
          error={errorOf(draftKeys.reply(threadId))}
          onSubmit={(body) => {
            onChange({ kind: 'reply', threadId, body });
          }}
        />
      )}
    </div>
  );
}

/** A comment and its replies. Once resolved, only a line of it is left. */
export function Thread(props: ThreadProps): ReactElement {
  const { thread, buildId, errorOf } = props;
  const [expanded, setExpanded] = useState(false);
  const resolved = thread.resolvedAt !== null;
  return (
    <li className={resolved ? 'thread resolved' : 'thread'}>
      {thread.build.id === buildId ? null : <Origin thread={thread} />}
      {resolved ? <Resolution thread={thread} /> : null}
      {resolved && !expanded ? (
        <p className="thread-excerpt">{thread.comments[0]?.body}</p>
      ) : (
        <Comments {...props} />
      )}
      <ActionError
        what={resolved ? 'Could not open it again' : 'Could not resolve it'}
        error={errorOf(`resolve:${thread.id}`)}
      />
      {isSending(thread) ? null : (
        <Actions
          {...props}
          expanded={expanded}
          onExpand={() => {
            setExpanded(!expanded);
          }}
        />
      )}
    </li>
  );
}
