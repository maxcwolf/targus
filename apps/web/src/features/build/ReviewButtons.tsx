import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReviewDecision, Snapshot } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { reviewSnapshots } from '../../api-client/index.ts';
import { Button } from '../../components/Button.tsx';
import { IconButton } from '../../components/IconButton.tsx';
import { CheckIcon, CloseIcon } from '../../components/icons.tsx';
import { applyBuildUpdate } from './cache.ts';
import './ReviewButtons.css';

export interface ReviewButtonsProps {
  readonly buildId: string;
  /** The changed or new snapshots the buttons decide: one story's, or a component's unreviewed. */
  readonly snapshots: readonly Snapshot[];
  /** What they are, for the buttons' names: "Primary", or "Button". */
  readonly name: string;
  /** Show how many snapshots each button decides ("Approve 3"), for a component's row. */
  readonly counted?: boolean;
}

const reviewOf: Record<ReviewDecision, Snapshot['review']> = {
  approve: 'approved',
  deny: 'denied',
};

interface DecisionButtonProps extends Pick<ReviewButtonsProps, 'snapshots' | 'name' | 'counted'> {
  readonly decision: ReviewDecision;
  readonly busy: boolean;
  readonly onDecide: (decision: ReviewDecision) => void;
}

/** An icon for one story; the word and the number of stories for a component. */
function DecisionButton(props: DecisionButtonProps): ReactElement {
  const { decision, snapshots, name, counted = false, busy, onDecide } = props;
  const done = snapshots.every((snapshot) => snapshot.review === reviewOf[decision]);
  const verb = decision === 'approve' ? 'Approve' : 'Deny';
  const shared = {
    className: decision,
    'aria-pressed': done,
    disabled: done,
    busy,
    onClick: () => {
      onDecide(decision);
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
      title={`${verb} every unreviewed change of ${name}`}
      {...shared}
    >
      {`${verb} ${String(snapshots.length)}`}
    </Button>
  );
}

/**
 * Approve and Deny for some snapshots of a build, from the build page: a story's row decides
 * that story, a component's row every unreviewed story under it. A button is pressed when all of
 * them already have its decision. The page shows the result once the build has been read again.
 */
export function ReviewButtons(props: ReviewButtonsProps): ReactElement {
  const { buildId, snapshots, name, counted = false } = props;
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (decision: ReviewDecision) =>
      reviewSnapshots(
        buildId,
        decision,
        snapshots.map((snapshot) => snapshot.id),
      ),
    onSuccess: (response) => applyBuildUpdate(queryClient, response),
  });
  const shared = { snapshots, name, counted, busy: mutation.isPending, onDecide: mutation.mutate };
  return (
    <span className="review-buttons">
      {mutation.isError ? (
        <span role="alert" className="error-text">
          {mutation.error.message}
        </span>
      ) : null}
      <DecisionButton decision="deny" {...shared} />
      <DecisionButton decision="approve" {...shared} />
    </span>
  );
}
