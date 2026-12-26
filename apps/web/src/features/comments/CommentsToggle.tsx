import type { ReactElement } from 'react';

import { useDrafts } from '../../components/drafts.ts';
import { IconButton } from '../../components/IconButton.tsx';
import { CommentIcon } from '../../components/icons.tsx';
import { type CountedSnapshot, countsLabel } from './counts.ts';
import { hasUnsentComment } from './unsent.ts';
import './comments.css';

export interface CommentsToggleProps {
  readonly snapshot: CountedSnapshot;
  readonly open: boolean;
  readonly onToggle: () => void;
}

const toggleId = 'comments-toggle';

/** Puts focus back on the button, once what it opened has been closed from within. */
export function focusCommentsToggle(): void {
  document.getElementById(toggleId)?.focus();
}

/** As `focusCommentsToggle`, when focus is on something that is about to go with the comments. */
export function takeFocusFromComments(): void {
  if (document.activeElement?.closest('.comments-panel')) focusCommentsToggle();
}

/** Shows or hides the comments, and says how many there are and whether one was never sent. */
export function CommentsToggle({ snapshot, open, onToggle }: CommentsToggleProps): ReactElement {
  const { commentCounts } = snapshot;
  useDrafts();
  const unsent = !open && hasUnsentComment(snapshot.id);
  const counts = commentCounts ? `Comments: ${countsLabel(commentCounts)}` : 'Comments';
  const label = unsent ? `${counts}, unsent draft` : counts;
  return (
    <IconButton
      id={toggleId}
      label={label}
      tooltip={`${label} (m to write)`}
      className={
        commentCounts && commentCounts.unresolved > 0
          ? 'comments-toggle unresolved'
          : 'comments-toggle'
      }
      aria-expanded={open}
      onClick={onToggle}
    >
      <CommentIcon /> {commentCounts?.comments}
      {unsent ? <span className="draft-mark">Draft</span> : null}
    </IconButton>
  );
}
