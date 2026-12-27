import type { CommentThread, ReviewerUser, ReviewState } from '@targus/core/browser';
import { type ReactElement, useEffect, useRef } from 'react';

import { useIsNarrow } from '../../components/breakpoints.ts';
import { Button } from '../../components/Button.tsx';
import { Drawer } from '../../components/Dialog.tsx';
import { readDraft, writeDraft } from '../../components/drafts.ts';
import { IconButton } from '../../components/IconButton.tsx';
import { CloseIcon } from '../../components/icons.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useReviewer } from '../auth/index.ts';
import { ActionError } from '../errors/index.ts';
import { draftKeys, subjectOf } from './changes.ts';
import { focusCommentsToggle } from './CommentsToggle.tsx';
import { Composer } from './Composer.tsx';
import { Thread, type ThreadChange } from './Thread.tsx';
import { useChangeComments, useFailedChanges, useThreads } from './useComments.ts';
import './comments.css';

/** Denying the snapshot from the panel, with what was written as the reason, or giving one afterwards. */
export interface Denial {
  /** Why it cannot be denied right now; null when it can. */
  readonly blocked: string | null;
  readonly busy: boolean;
  /** Resolves to whether the denial was stored. The page says why it was not. */
  readonly deny: (reason: string) => Promise<boolean>;
}

export interface CommentsPanelProps {
  readonly build: CommentThread['build'];
  readonly snapshotId: string;
  readonly review: ReviewState;
  /** Null when there is nothing to deny. */
  readonly denial: Denial | null;
  /** Goes up each time the reviewer asks to write: the box then gets focus. Zero at first. */
  readonly writeRequest: number;
  readonly onClose: () => void;
}

/** Sends what was written as the reason of a denial; `text` is null while it cannot be sent. */
function DenyButton(props: {
  readonly denial: Denial;
  readonly denied: boolean;
  readonly text: string | null;
  readonly onDeny: (reason: string) => void;
}): ReactElement {
  const { denial, denied, text, onDeny } = props;
  const { blocked, busy } = denial;
  const does = denied
    ? 'Keeps this as the reason the story is denied'
    : 'Denies the story and keeps this as the reason';
  return (
    <Button
      size="small"
      className="deny"
      tooltip={blocked ?? does}
      busy={busy}
      aria-disabled={text === null || blocked !== null || busy ? true : undefined}
      onClick={() => {
        if (text !== null && blocked === null) onDeny(text);
      }}
    >
      {denied ? 'Add as the reason' : 'Deny with this reason'}
    </Button>
  );
}

/** The box at the end of the panel: a new thread, or the reason of a denial. */
function NewComment(props: {
  readonly panel: CommentsPanelProps;
  /** The story is denied, and this says why: there is no reason left to give. */
  readonly explained: boolean;
  readonly error: Error | null;
  readonly onSubmit: (body: string) => void;
}): ReactElement {
  const { snapshotId, review, denial, writeRequest } = props.panel;
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (writeRequest > 0) box.current?.focus();
  }, [writeRequest]);
  const draftKey = draftKeys.open(snapshotId);
  const deny = (reason: string): void => {
    void denial?.deny(reason).then((stored) => {
      // Unless it has been changed meanwhile.
      if (stored && readDraft(draftKey)?.trim() === reason) writeDraft(draftKey, null);
    });
  };
  return (
    <Composer
      ref={box}
      label="New comment"
      placeholder="What should change?"
      draftKey={draftKey}
      submitLabel="Comment"
      error={props.error}
      onSubmit={props.onSubmit}
      secondary={(text) =>
        denial === null || props.explained ? null : (
          <DenyButton denial={denial} denied={review === 'denied'} text={text} onDeny={deny} />
        )
      }
    />
  );
}

function Threads(props: {
  readonly threads: readonly CommentThread[];
  readonly buildId: string;
  readonly userId: string;
  readonly isUndone: (thread: CommentThread) => boolean;
  readonly onChange: (change: ThreadChange) => void;
  readonly errorOf: (subject: string) => Error | null;
}): ReactElement {
  const { threads, isUndone, ...rest } = props;
  if (threads.length === 0) {
    return <p className="muted">No comments yet. Everybody who can review this build sees them.</p>;
  }
  return (
    <ol className="threads">
      {threads.map((thread) => (
        <Thread key={thread.id} thread={thread} undone={isUndone(thread)} {...rest} />
      ))}
    </ol>
  );
}

/** Whether the thread is why the snapshot itself was denied, and not its story in an earlier build. */
const isReasonOn = (snapshotId: string, thread: CommentThread): boolean =>
  thread.snapshotId === snapshotId && thread.comments[0]?.kind === 'denial';

function Discussion(props: CommentsPanelProps & { readonly user: ReviewerUser }): ReactElement {
  const { build, snapshotId, review, user } = props;
  const { threads, error, retry } = useThreads(snapshotId, { author: user, build });
  const send = useChangeComments(build.id, user.id);
  const { failures } = useFailedChanges(build.id);
  const errorOf = (subject: string): Error | null =>
    failures.find(({ change }) => subjectOf(change) === subject)?.error ?? null;
  const onChange = (change: ThreadChange): void => {
    send({ ...change, snapshotId });
  };
  return (
    <div className={props.writeRequest > 0 ? 'discussion asked' : 'discussion'}>
      <div className="discussion-threads">
        {threads ? (
          <Threads
            threads={threads}
            buildId={build.id}
            userId={user.id}
            isUndone={(thread) => review !== 'denied' && isReasonOn(snapshotId, thread)}
            onChange={onChange}
            errorOf={errorOf}
          />
        ) : (
          <>
            <ActionError
              what="Could not load the comments"
              error={error}
              action={
                <Button size="small" onClick={() => void retry()}>
                  Try again
                </Button>
              }
            />
            {error ? null : <Skeleton label="Loading comments…" rows={3} />}
          </>
        )}
      </div>
      <NewComment
        panel={props}
        explained={
          review === 'denied' && threads?.some((one) => isReasonOn(snapshotId, one)) === true
        }
        error={errorOf(draftKeys.open(snapshotId))}
        onSubmit={(body) => {
          onChange({ kind: 'open', body });
        }}
      />
    </div>
  );
}

/**
 * The comments on a snapshot: a column beside the page, and on a small window a sheet over the lower half
 * of it, so that the capture they are about stays in sight.
 */
export function CommentsPanel(props: CommentsPanelProps): ReactElement | null {
  const { snapshotId, onClose, denial } = props;
  const isSheet = useIsNarrow();
  const user = useReviewer();
  if (!user) return null;
  // The key: another snapshot is another discussion. Nothing opened in one stays open in the next.
  if (isSheet) {
    const deny = (reason: string): Promise<boolean> => {
      // What comes of it is on the page behind the sheet.
      onClose();
      return denial?.deny(reason) ?? Promise.resolve(false);
    };
    return (
      <Drawer title="Comments" from="bottom" onClose={onClose}>
        <Discussion
          key={snapshotId}
          {...props}
          user={user}
          denial={denial && { ...denial, deny }}
        />
      </Drawer>
    );
  }
  return (
    <aside className="comments-panel" aria-label="Comments">
      <header className="comments-header">
        <h2>Comments</h2>
        <IconButton
          label="Close the comments"
          onClick={() => {
            onClose();
            focusCommentsToggle();
          }}
        >
          <CloseIcon />
        </IconButton>
      </header>
      <Discussion key={snapshotId} {...props} user={user} />
    </aside>
  );
}
