import type { Snapshot } from '@targus/core/browser';
import type { MouseEvent, ReactElement } from 'react';

import { Button } from '../../components/Button.tsx';
import { IconButton } from '../../components/IconButton.tsx';
import { CheckIcon, CloseIcon } from '../../components/icons.tsx';
import { decisionNames } from './decisions.ts';
import type { TableReview } from './useTableReview.ts';
import './ReviewButtons.css';

export interface ReviewButtonsProps {
  /** The changed or new snapshots the buttons decide: one story's, or a component's unreviewed. */
  readonly snapshots: readonly Snapshot[];
  /** What they are, for the buttons' names: "Button / Primary (dark)", or "Button". */
  readonly name: string;
  readonly review: TableReview;
  /** Show how many snapshots each button decides ("Approve 3"), for a component's row. */
  readonly counted?: boolean;
}

const reviewOf = { approve: 'approved', deny: 'denied' } as const;

/** An icon for one story; the word and the number of stories for a component. */
function DecisionButton(
  props: ReviewButtonsProps & { readonly decision: keyof typeof reviewOf },
): ReactElement {
  const { decision, snapshots, name, review, counted = false } = props;
  const done = snapshots.every((snapshot) => snapshot.review === reviewOf[decision]);
  const busy = snapshots.some((snapshot) => review.inFlight.has(snapshot.id));
  const verb = decisionNames[decision];
  const shared = {
    className: decision,
    busy,
    'data-decision': `${decision}-${counted ? 'several' : 'one'}`,
    'aria-pressed': done,
    // Not `disabled`, for the same reason as `busy`: the button keeps focus once it is pressed.
    'aria-disabled': done || busy ? true : undefined,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      // "Approve 3" is about what is unreviewed; the button of one story says what it is to be.
      if (!done) review.decide(event.currentTarget, decision, snapshots, counted);
    },
  };
  if (!counted) {
    return (
      <IconButton label={`${verb} ${name}`} {...shared}>
        {decision === 'approve' ? <CheckIcon /> : <CloseIcon />}
      </IconButton>
    );
  }
  return (
    <Button
      size="small"
      aria-label={`${verb} ${name}`}
      tooltip={`${verb} every unreviewed change of ${name}`}
      {...shared}
    >
      {`${verb} ${String(snapshots.length)}`}
    </Button>
  );
}

/**
 * Approve and Deny for some snapshots of a build, from the build page: a story's row decides
 * that story, a component's row every unreviewed story under it. A button is pressed when all of
 * them already have its decision.
 */
export function ReviewButtons(props: ReviewButtonsProps): ReactElement {
  return (
    <span className="review-buttons">
      <DecisionButton decision="deny" {...props} />
      <DecisionButton decision="approve" {...props} />
    </span>
  );
}
