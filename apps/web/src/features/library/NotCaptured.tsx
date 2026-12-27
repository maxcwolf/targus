import type { Build, LibraryBasis } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { scopeLabel } from './scope-label.ts';
import type { Capture } from './useOtherPlatforms.ts';

export interface NotCapturedProps {
  readonly place: LibraryPlace;
  /** The build on screen, which has no capture of the story. */
  readonly build: Build;
  readonly basis: LibraryBasis;
  readonly storyId: string;
  /** The captures of the story on the project's other targets and platforms. */
  readonly elsewhere: readonly Capture[];
}

/**
 * Above a story that only runs live. In the frame of a phone it looks like a capture of one, so this
 * says that it is not, and leads to the targets and platforms that have captured it.
 */
export function NotCaptured(props: NotCapturedProps): ReactElement {
  const { place, build, basis, storyId, elsewhere } = props;
  const others = new Map(
    elsewhere.map(({ build: { platform, target } }) => [
      scopeLabel(platform, target),
      { platform, target },
    ]),
  );
  const what = basis === 'accepted' ? 'No accepted capture on' : 'Not captured on';
  return (
    <Banner>
      <strong>
        {what} {scopeLabel(build.platform, build.target)}.
      </strong>{' '}
      This is the web preview.{' '}
      {[...others].map(([label, scope], index) => (
        <span key={label}>
          {index === 0 ? null : ' · '}
          <LibraryLink place={{ ...place, ...scope, view: 'captures' }} story={storyId}>
            See its {label} captures
          </LibraryLink>
        </span>
      ))}
    </Banner>
  );
}
