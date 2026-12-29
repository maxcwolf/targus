import type { Platform, ReviewState, SnapshotState } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { reviewLabel, stateLabel } from './format.ts';
import './Badges.css';

/** What comparing a snapshot with its baseline found. */
export function StateBadge({ state }: { readonly state: SnapshotState }): ReactElement {
  return (
    <span className={`pill state-${state}`} data-state={state}>
      {stateLabel(state)}
    </span>
  );
}

/** A reviewer's decision on a snapshot. */
export function ReviewBadge({ review }: { readonly review: ReviewState }): ReactElement {
  return (
    <span
      role="status"
      aria-label="Review"
      className={`pill review-${review}`}
      data-review={review}
    >
      {reviewLabel(review)}
    </span>
  );
}

/** The same, for the rows of a list, where a status role on each would be noise. */
export function ReviewPill({ review }: { readonly review: ReviewState }): ReactElement {
  return <span className={`pill review-${review}`}>{reviewLabel(review)}</span>;
}

/** Beside the name of a platform whose captures are not proven yet; nothing for the others. */
export function BetaBadge({ platform }: { readonly platform: Platform }): ReactElement | null {
  return platform === 'android' ? <span className="pill">Beta</span> : null;
}

/** The picture stops before the story does. */
export function CutBadge(): ReactElement {
  return <span className="pill">Cut</span>;
}

/** The story's changes and errors do not hold the check back. */
export function QuarantineBadge(): ReactElement {
  return <span className="pill">Quarantined</span>;
}
