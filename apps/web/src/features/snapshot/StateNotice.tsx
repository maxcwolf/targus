import type { SnapshotState } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';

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

/** Why a non-reviewable snapshot has no Approve/Deny. */
export function StateNotice({ state }: { readonly state: SnapshotState }): ReactElement | null {
  const text = notices[state];
  if (!text) return null;
  return <Banner tone={state === 'error' ? 'error' : 'info'}>{text}</Banner>;
}
