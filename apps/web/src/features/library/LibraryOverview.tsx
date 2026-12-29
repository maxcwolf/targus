import { Link } from '@tanstack/react-router';
import type { GetLibraryResponse, ProjectSummary } from '@targus/core/browser';
import { Fragment, type ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { buttonClass } from '../../components/button-class.ts';
import { platformLabel, storyLabel } from '../../components/format.ts';
import { isDevice } from './capture-sizes.ts';
import { LibraryBuild } from './LibraryHeader.tsx';
import { LibraryLink, type LibraryPlace } from './LibraryLink.tsx';
import { NoCaptures } from './NoCaptures.tsx';
import type { StoryEntry } from './stories.ts';
import { StoryGrid } from './StoryGrid.tsx';
import { componentsOf, type TreeNode } from './tree.ts';

/** Says that the story in the address is not there, above the ones that are. */
function MissingStory({ place, library }: LibraryOverviewProps): ReactElement {
  const { basis, platform, platforms, build } = library;
  const accepted = place.basis === 'accepted' ? 'what is accepted as of ' : '';
  const which = platform !== null && platforms.length > 1 ? `${platformLabel(platform)} ` : '';
  const where =
    place.build !== undefined && build
      ? `${accepted}build ${String(build.number)}`
      : `the ${which}library${basis === 'captured' && build ? ` of ${build.branch}` : ''}`;
  return <Banner role="status">This story is not in {where}.</Banner>;
}

/** Said of an old build, which no longer has the stories that were unchanged in it (ADR 0060). */
function PrunedNotice({ build }: GetLibraryResponse): ReactElement | null {
  if (!build?.prunedAt) return null;
  return (
    <Banner>
      <strong>Build {build.number} is old</strong>, so its unchanged stories are no longer kept.
    </Banner>
  );
}

const countedStates = [
  { state: 'changed', one: 'changed', many: 'changed' },
  { state: 'new', one: 'new', many: 'new' },
  { state: 'error', one: 'error', many: 'errors' },
  { state: 'unstable', one: 'unstable', many: 'unstable' },
] as const;

/** What is different in a build, as it captured it, and the way to those stories. */
function Differences({ basis, build, stories }: GetLibraryResponse): ReactElement | null {
  if (basis !== 'captured' || build === null) return null;
  return (
    <>
      {countedStates.map(({ state, one, many }) => {
        const count = stories.filter((story) => story.state === state).length;
        return count === 0 ? null : (
          <Fragment key={state}>
            <Link to="/builds/$buildId" params={{ buildId: build.id }} search={{ filter: state }}>
              {count} {count === 1 ? one : many}
            </Link>
            <span className="dot-sep">·</span>
          </Fragment>
        );
      })}
    </>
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
  const { place, project, library, count, firstLive } = props;
  const { basis, build } = library;
  return (
    <header className="library-header">
      <div className="library-title">
        <h1 className="page-title">Library</h1>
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
      </div>
      {build ? (
        <p className="subline">
          <span>{storyLabel(count)}</span>
          <span className="dot-sep">·</span>
          <Differences {...library} />
          <LibraryBuild {...{ project, basis, build }} />
        </p>
      ) : null}
    </header>
  );
}

/** Every story of the library, as thumbnails. */
export function LibraryOverview(props: LibraryOverviewProps): ReactElement {
  const { place, project, library, missing, count, tree } = props;
  const { basis, build } = library;
  return (
    <div className="library-overview">
      <Header {...props} />
      <PrunedNotice {...library} />
      {build && missing !== undefined ? <MissingStory {...props} /> : null}
      {build && count > 0 ? (
        <StoryGrid {...{ basis, place }} components={componentsOf(tree)} device={isDevice(build)} />
      ) : (
        <NoCaptures {...{ place, project, library }} story={missing} />
      )}
    </div>
  );
}
