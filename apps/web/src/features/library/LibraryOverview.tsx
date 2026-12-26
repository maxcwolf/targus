import { Link } from '@tanstack/react-router';
import type { GetLibraryResponse, ProjectSummary } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { EmptyState } from '../../components/EmptyState.tsx';
import { platformLabel, storyLabel } from '../../components/format.ts';
import { isDevice } from './capture-sizes.ts';
import { LibraryBuild, PlatformSwitch } from './LibraryHeader.tsx';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import type { StoryEntry } from './stories.ts';
import { StoryGrid } from './StoryGrid.tsx';
import { componentsOf, type TreeNode } from './tree.ts';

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

/** What the library shows of a project, or of a platform, before its first accepted build. */
export function NoCaptures(props: {
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
}): ReactElement {
  const { project, library } = props;
  const which = library.platform === null ? '' : ` ${platformLabel(library.platform)}`;
  return (
    <EmptyState title={`No accepted${which} build yet`}>
      <p>
        Once a build on <span className="mono">{project.defaultBranch}</span> passes or has every
        change approved, its stories show up here.
      </p>
      <Link to="/projects/$projectId" params={{ projectId: project.id }}>
        Go to builds
      </Link>
      <p>
        Is that not your default branch? Change it in the{' '}
        <Link to="/projects/$projectId/settings" params={{ projectId: project.id }}>
          project&apos;s settings
        </Link>
        .
      </p>
    </EmptyState>
  );
}

export interface LibraryOverviewProps {
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  /** The `?story=` of an address whose story this library lacks. */
  readonly missing: string | undefined;
  /** How many stories there are, whatever the search. */
  readonly count: number;
  /** Those that match the search. */
  readonly tree: readonly TreeNode<StoryEntry>[];
  /** The first story of the published Storybook, when there is one. */
  readonly firstLive: string | undefined;
  /** Opens the list of stories, on a small screen. */
  readonly storiesButton: ReactElement;
}

function Header(props: LibraryOverviewProps): ReactElement {
  const { place, project, library, missing, count, firstLive } = props;
  const { build } = library;
  return (
    <header className="library-header">
      <LibraryTitle place={place} library={library} story={missing}>
        {props.storiesButton}
        {firstLive === undefined ? null : (
          <LibraryLink
            place={{ ...place, view: 'interactive' }}
            story={firstLive}
            className={buttonClass({ size: 'small' })}
          >
            Open Storybook
          </LibraryLink>
        )}
      </LibraryTitle>
      {build ? (
        <p className="subline">
          <span>{storyLabel(count)}</span>
          <span className="dot-sep">·</span>
          <LibraryBuild project={project} build={build} />
        </p>
      ) : null}
    </header>
  );
}

/** Every story of the library, as thumbnails. */
export function LibraryOverview(props: LibraryOverviewProps): ReactElement {
  const { place, project, library, missing, tree } = props;
  const { build } = library;
  return (
    <div className="library-overview">
      <Header {...props} />
      {build && missing !== undefined ? <MissingStory library={library} /> : null}
      {build ? (
        <StoryGrid place={place} components={componentsOf(tree)} wide={!isDevice(build)} />
      ) : (
        <NoCaptures project={project} library={library} />
      )}
    </div>
  );
}
