import type { ReviewDecision, ReviewState } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { CheckIcon, CloseIcon } from '../../components/icons.tsx';

export interface ReviewActionsProps {
  readonly review: ReviewState;
  readonly disabled: boolean;
  readonly busy: boolean;
  readonly onDecide: (decision: ReviewDecision) => void;
}

/** "Deny ✕" (outline) and "Approve ✓" (primary). Both stay clickable to reverse a decision. */
export function ReviewActions({
  review,
  disabled,
  busy,
  onDecide,
}: ReviewActionsProps): ReactElement {
  return (
    <div className="button-group review-actions">
      <Button
        className="deny"
        aria-label="Deny"
        title="Deny (d)"
        aria-pressed={review === 'denied'}
        aria-keyshortcuts="d"
        disabled={disabled}
        busy={busy}
        onClick={() => {
          onDecide('deny');
        }}
      >
        Deny <CloseIcon />
      </Button>
      <Button
        variant="primary"
        className="approve"
        aria-label="Approve"
        title="Approve (a)"
        aria-pressed={review === 'approved'}
        aria-keyshortcuts="a"
        disabled={disabled}
        busy={busy}
        onClick={() => {
          onDecide('approve');
        }}
      >
        Approve <CheckIcon />
      </Button>
    </div>
  );
}
