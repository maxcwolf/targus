import {
  isReviewable,
  type SkipReason,
  type Snapshot,
  type SnapshotState,
} from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { RenderError } from '../../components/RenderError.tsx';

const notices: Partial<Record<SnapshotState, string>> = {
  error:
    'This story failed to render in this build, so there is nothing to approve. A later build ' +
    'that captures it will clear the error.',
  removed: 'The baseline has this story and this build does not. Nothing to review.',
  skipped: 'This build left the story out on purpose. It keeps its baseline. Nothing to review.',
  unstable:
    'Captures of this story differed between attempts. Unstable stories never block, and an ' +
    'unstable capture never becomes the baseline: the story keeps its accepted image.',
  unchanged: 'Matches the baseline. Nothing to review.',
};

const failedElsewhere =
  'The story failed to render in another variant, so this one was not captured. It keeps its ' +
  'baseline. Nothing to review.';

const unconfirmedRemoval =
  'This build lost most of the stories of its baseline, this one among them. Approve if it is ' +
  'meant to be gone. Until then, or when you deny, it stays in the baseline.';

const skipReasons: Record<SkipReason, string> = {
  parameter: "The story's skip parameter turns it off.",
  filter: 'The run was limited to other stories.',
  unaffected: 'The change cannot have affected it.',
};

function noticeOf(snapshot: Snapshot): string | undefined {
  const { state, error } = snapshot;
  if (state === 'removed' && isReviewable(snapshot)) return unconfirmedRemoval;
  return state === 'skipped' && error !== null ? failedElsewhere : notices[state];
}

/** Why a snapshot has no Approve/Deny, and what is odd about its capture. */
export function StateNotice({ snapshot }: { readonly snapshot: Snapshot }): ReactElement {
  const { state, skipReason, error, blank } = snapshot;
  const text = noticeOf(snapshot);
  return (
    <>
      {text ? (
        <Banner tone={state === 'error' ? 'error' : 'info'}>
          {text} {skipReason ? skipReasons[skipReason] : null}
        </Banner>
      ) : null}
      {error === null ? null : <RenderError text={error} />}
      {blank ? (
        <Banner>
          The new capture is one solid colour. It may have been taken before the story rendered.
        </Banner>
      ) : null}
    </>
  );
}
