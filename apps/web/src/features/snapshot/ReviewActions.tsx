import type { ReviewDecision, ReviewState } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { CheckIcon, CloseIcon } from '../../components/icons.tsx';

export interface ReviewActionsProps {
  readonly review: ReviewState;
  /** Whether the snapshot takes a decision at all; if not, the buttons only keep their place. */
  readonly reviewable: boolean;
  /** Why it cannot be decided yet. The buttons then stay in reach, and `onDecide` says why. */
  readonly blocked: string | null;
  readonly busy: boolean;
  readonly onDecide: (decision: ReviewDecision) => void;
}

/** "Deny ✕" (outline) and "Approve ✓" (primary). Both stay clickable to reverse a decision. */
export function ReviewActions(props: ReviewActionsProps): ReactElement {
  const { review, reviewable, blocked, busy, onDecide } = props;
  const shared = {
    // Not `disabled` while waiting: that would drop keyboard focus on every snapshot.
    'aria-disabled': reviewable && (busy || blocked !== null) ? true : undefined,
    disabled: !reviewable,
    busy,
  };
  return (
    <div className="button-group review-actions">
      <Button
        className="deny"
        aria-label="Deny"
        tooltip={blocked ?? 'Deny (d)'}
        aria-pressed={reviewable && review === 'denied'}
        aria-keyshortcuts="d"
        onClick={() => {
          onDecide('deny');
        }}
        {...shared}
      >
        Deny <CloseIcon />
      </Button>
      <Button
        variant={reviewable ? 'primary' : 'default'}
        className="approve"
        aria-label="Approve"
        tooltip={blocked ?? 'Approve (a)'}
        aria-pressed={reviewable && review === 'approved'}
        aria-keyshortcuts="a"
        onClick={() => {
          onDecide('approve');
        }}
        {...shared}
      >
        Approve <CheckIcon />
      </Button>
    </div>
  );
}
