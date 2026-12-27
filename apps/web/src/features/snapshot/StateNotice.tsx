import {
  type Build,
  type Clipped,
  displayPixelRatio,
  isReviewable,
  type SkipReason,
  type Snapshot,
  type SnapshotState,
} from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { RenderError } from '../../components/RenderError.tsx';
import { ScreenOnlyNotice } from '../../components/ScreenOnlyNotice.tsx';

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

/** What the picture does not show of the story, and what to do about it (ADR 0071). */
function clippedText(
  { reason, hidden }: Clipped,
  { height }: Snapshot,
  build: Pick<Build, 'platform' | 'pixelRatio'>,
): string {
  const unit = build.platform === 'web' ? 'px' : 'pt';
  if (reason === 'limit') {
    const tooTall = 'This story is taller than targus could capture.';
    if (height === null) return `${tooTall} The picture stops before its end.`;
    const cut = Math.round(height / displayPixelRatio(build));
    return `${tooTall} The picture stops at ${String(cut)} ${unit}.`;
  }
  if (reason === 'screen') {
    return (
      `Only the first screen of this story is in the picture (${String(hidden)} ${unit} more). ` +
      'The log of the run says why targus could not capture the rest.'
    );
  }
  const missing = `Part of this story is not in the picture (${String(hidden)} ${unit}): `;
  return reason === 'modal'
    ? `${missing}a native Modal is open, which is always one screen tall. Render its content ` +
        'without the Modal to capture all of it.'
    : `${missing}something in it has a fixed height and scrolls or overflows. Give it more room ` +
        'in the story to capture all of it.';
}

const fromEarlier =
  'It is shown as an earlier build captured it, because it was still waiting there.';

/** What there is to say about a snapshot in its state; null for a plain change. */
function noticeOf(snapshot: Snapshot): string | null {
  const { state, skipReason, error } = snapshot;
  const why = skipReason === null ? '' : ` ${skipReasons[skipReason]}`;
  if (state !== 'skipped' && skipReason !== null) {
    return `This build left the story out.${why} ${fromEarlier}`;
  }
  if (state === 'removed' && isReviewable(snapshot)) return unconfirmedRemoval;
  if (state === 'skipped' && error !== null) return failedElsewhere;
  const notice = notices[state];
  return notice === undefined ? null : `${notice}${why}`;
}

/** Why a snapshot has no Approve/Deny, and what is odd about its capture. */
export function StateNotice(props: {
  readonly build: Pick<Build, 'platform' | 'pixelRatio' | 'notMeasured'>;
  readonly snapshot: Snapshot;
}): ReactElement {
  const { build, snapshot } = props;
  const { state, error, blank, clipped } = snapshot;
  const text = noticeOf(snapshot);
  return (
    <>
      {text === null ? null : <Banner tone={state === 'error' ? 'error' : 'info'}>{text}</Banner>}
      {error === null ? null : <RenderError text={error} />}
      {blank ? (
        <Banner>
          The new capture is one solid colour. It may have been taken before the story rendered.
        </Banner>
      ) : null}
      {clipped === null ? null : <Banner>{clippedText(clipped, snapshot, build)}</Banner>}
      <ScreenOnlyNotice build={build} height={snapshot.height} />
    </>
  );
}
