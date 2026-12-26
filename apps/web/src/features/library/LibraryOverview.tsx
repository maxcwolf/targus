import type { Build, GetLibraryResponse, ProjectSummary } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { platformLabel, storyLabel } from '../../components/format.ts';
import { isDevice } from './capture-sizes.ts';
import { LibraryBuild, PlatformSwitch } from './LibraryHeader.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { StoryGrid } from './StoryGrid.tsx';
import type { TreeNode } from './tree.ts';

/** The page title, with the platform switch beside it when there is more than one platform. */
export function LibraryTitle(props: {
  readonly place: LibraryPlace;
  readonly library: GetLibraryResponse;
  readonly story: string | undefined;
  readonly children?: ReactNode;
}): ReactElement {
  const { place, library } = props;
  return (
    <div className="library-title">
      <h1 className="page-title">Library</h1>
      <PlatformSwitch
        place={place}
        platforms={library.platforms}
        current={place.platform ?? library.platform}
        story={props.story}
      />
      {props.children}
    </div>
  );
}

/** Says that the story in the address is not there, above the ones that are. */
function MissingStory({ library }: { readonly library: GetLibraryResponse }): ReactElement {
  const { platform, platforms } = library;
  const which = platform !== null && platforms.length > 1 ? `${platformLabel(platform)} ` : '';
  return <Banner role="status">This story is not in the {which}library.</Banner>;
}

export interface LibraryOverviewProps {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  readonly build: Build;
  /** The `?story=` of an address whose story this library lacks. */
  readonly missing: string | undefined;
  /** How many stories there are, whatever the search. */
  readonly count: number;
  readonly components: readonly TreeNode[];
  /** Opens the list of stories, on a small screen. */
  readonly storiesButton: ReactElement;
}

/** Every story of the library, as thumbnails. */
export function LibraryOverview(props: LibraryOverviewProps): ReactElement {
  const { place, project, library, build, missing, count, components } = props;
  return (
    <div className="library-overview">
      <header className="library-header">
        <LibraryTitle place={place} library={library} story={missing}>
          {props.storiesButton}
        </LibraryTitle>
        <p className="subline">
          <span>{storyLabel(count)}</span>
          <span className="dot-sep">·</span>
          <LibraryBuild project={project} build={build} />
        </p>
      </header>
      {missing === undefined ? null : <MissingStory library={library} />}
      <StoryGrid place={place} components={components} wide={!isDevice(build)} />
    </div>
  );
}
