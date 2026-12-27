import type { Build } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from './Banner.tsx';
import { GuideLink } from './GuideLink.tsx';

/**
 * Said of a picture that may lack the end of its story, which nobody can tell from it: the build could
 * not measure the app (ADR 0071). `height` is null for a picture that the build did not take.
 */
export function ScreenOnlyNotice(props: {
  readonly build: Pick<Build, 'notMeasured'>;
  readonly height: number | null;
}): ReactElement | null {
  if (props.build.notMeasured === null || props.height === null) return null;
  return (
    <Banner tone="warning">
      If this story is taller than the screen, its end is cut off. See{' '}
      <GuideLink page="prepare-your-app.md#long-screens">long screens</GuideLink>.
    </Banner>
  );
}
