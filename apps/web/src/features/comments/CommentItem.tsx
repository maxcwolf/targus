import type { Comment } from '@targus/core/browser';
import { type ReactElement, type ReactNode, useEffect, useRef } from 'react';

import { Avatar } from '../../components/Avatar.tsx';
import { formatDateTime } from '../../components/format.ts';
import { LinkedText } from '../../components/LinkedText.tsx';
import { draftKeys, isSending } from './changes.ts';
import { OnDemand } from './OnDemand.tsx';

export interface CommentItemProps {
  readonly comment: Comment;
  /** When it is the reason of a denial: whether that has been undone. */
  readonly undone: boolean;
  /** Whether it is the reviewer's own, which they may change. */
  readonly own: boolean;
  /** Why its new text was not stored. */
  readonly error: Error | null;
  readonly onEdit: (body: string) => void;
}

function DenialMark({ undone }: { readonly undone: boolean }): ReactElement {
  return undone ? (
    <span className="pill">Reason for a denial, since undone</span>
  ) : (
    <span className="pill review-denied">Reason for denial</span>
  );
}

/** Who wrote it and when; `children` is what can be done to it. */
function Byline(props: {
  readonly comment: Comment;
  readonly undone: boolean;
  readonly children?: ReactNode;
}): ReactElement {
  const { author, createdAt, editedAt, kind } = props.comment;
  return (
    <div className="comment-byline">
      <Avatar user={author} />
      <div className="comment-who">
        <strong>{author.login}</strong>
        {kind === 'denial' ? <DenialMark undone={props.undone} /> : null}
        <span className="comment-when">
          {isSending(props.comment) ? 'Sending…' : formatDateTime(createdAt)}
          {editedAt === null ? null : (
            <span title={`Edited ${formatDateTime(editedAt)}`}> · edited</span>
          )}
        </span>
      </div>
      {props.children}
    </div>
  );
}

/** One comment of a thread. The reviewer's own can be changed where it stands. */
export function CommentItem(props: CommentItemProps): ReactElement {
  const { comment, undone, own, error, onEdit } = props;
  const sending = isSending(comment);
  const item = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // What has just been written can be under the edge of a long discussion.
    if (sending) item.current?.scrollIntoView({ block: 'nearest' });
  }, [sending]);
  const shown = (button: ReactElement | null): ReactElement => (
    <>
      <Byline comment={comment} undone={undone}>
        {button}
      </Byline>
      <p className="comment-text">
        <LinkedText text={comment.body} />
      </p>
    </>
  );
  return (
    <li ref={item} className={sending ? 'comment sending' : 'comment'}>
      {own && !sending ? (
        <OnDemand
          open="Edit"
          name="Edit your comment"
          initial={comment.body}
          draftKey={draftKeys.edit(comment.id)}
          submitLabel="Save"
          error={error}
          onSubmit={onEdit}
        >
          {shown}
        </OnDemand>
      ) : (
        shown(null)
      )}
    </li>
  );
}
