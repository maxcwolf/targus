import type { GetLibraryResponse, ProjectSummary } from '@targus/core/browser';
import { type ReactElement, useState } from 'react';

import { ApiRequestError } from '../../api-client/index.ts';
import { useAnnounce } from '../../components/Announcer.tsx';
import { Banner } from '../../components/Banner.tsx';
import { storyLabel } from '../../components/format.ts';
import { PageTitle } from '../../components/PageTitle.tsx';
import { SidebarLayout } from '../../components/SidebarLayout.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { ErrorView, NotFound, RefetchNotice } from '../errors/index.ts';
import { useProjects } from '../projects/index.ts';
import { LibraryBar } from './LibraryBar.tsx';
import type { LibraryPlace } from './LibraryLink.tsx';
import { LibraryOverview } from './LibraryOverview.tsx';
import { LibrarySidebar } from './LibrarySidebar.tsx';
import { NoCaptures, NoSuchBuild } from './NoCaptures.tsx';
import { entryTitle, keyOnScreen, type LibrarySearch } from './stories.ts';
import { StoryPage } from './StoryPage.tsx';
import { type CanvasSettings, useCanvasSettings } from './useCanvasSettings.ts';
import { useLibrary } from './useLibrary.ts';
import { type LibraryStories, storiesOf, useLibraryStories } from './useLibraryStories.ts';
import { useOpenNodes } from './useOpenNodes.ts';
import './library.css';

export interface LibraryPageProps {
  readonly projectId: string;
  readonly search: LibrarySearch;
}

/** What the library pages share: the project, the API's answer and the search params. */
interface LibraryView {
  readonly project: ProjectSummary;
  readonly library: GetLibraryResponse;
  readonly place: LibraryPlace;
  readonly story: string | undefined;
  readonly refetchError: Error | null;
  /** The library just asked for is still loading, so this is the one before it. */
  readonly stale: boolean;
}

interface LibraryContentProps {
  readonly view: LibraryView;
  readonly query: string;
  readonly onQuery: (query: string) => void;
}

/** Says why a link to the Storybook itself shows something else. */
function MissingStorybook({ stories }: { readonly stories: LibraryStories }): ReactElement | null {
  const { published, branch } = stories;
  if (published.status === 'error') {
    return (
      <Banner tone="error" role="status">
        Could not load the published Storybook: {published.error.message}
      </Banner>
    );
  }
  if (published.status !== 'none') return null;
  return (
    <Banner role="status">
      No Storybook is published for <span className="mono">{branch}</span>.
    </Banner>
  );
}

function LibraryMain(props: {
  readonly view: LibraryView;
  readonly stories: LibraryStories;
  readonly settings: CanvasSettings;
  readonly storiesButton: ReactElement;
}): ReactElement {
  const { view, stories, ...rest } = props;
  const { project, library, place, story } = view;
  const { selected, published, branch, count, tree, firstLive } = stories;
  if (selected) {
    return (
      <StoryPage
        {...{ place, project, library, published, branch }}
        {...selected}
        {...rest}
        entries={stories.steps}
      />
    );
  }
  return (
    <LibraryOverview
      {...{ place, project, library, count, tree, firstLive }}
      missing={story}
      storiesButton={props.storiesButton}
    />
  );
}

/** Whether the page has to wait for the Storybook: what the address names may only be in there. */
function mustWait({ library, place, story }: LibraryView, stories: LibraryStories): boolean {
  if (stories.published.status !== 'loading') return false;
  if (library.stories.length === 0) return true;
  return stories.selected === undefined && (story !== undefined || place.view === 'interactive');
}

/** What the page says above the library itself. */
function Notices(props: { readonly view: LibraryView; readonly stories: LibraryStories }) {
  const { view, stories } = props;
  const { selected } = stories;
  return (
    <>
      <PageTitle parts={[selected && entryTitle(selected.entry), 'Library', view.project.name]} />
      <RefetchNotice error={view.refetchError} />
      {view.place.view === 'interactive' && !selected ? (
        <MissingStorybook stories={stories} />
      ) : null}
    </>
  );
}

function LibraryContent({ view, query, onQuery }: LibraryContentProps): ReactElement {
  const { project, library, place, story } = view;
  const stories = useLibraryStories(project, library, { place, story, query });
  const settings = useCanvasSettings();
  const { published, selected, tree, webOnly } = stories;
  useAnnounce(query, `${storyLabel(storiesOf([...tree, ...webOnly]).length)} found`);
  const openNodes = useOpenNodes(selected?.entry);
  if (mustWait(view, stories)) return <Skeleton label="Loading library…" variant="viewer" />;
  const storybook = published.status === 'ready' ? published.storybook : undefined;
  const bar = {
    ...{ project, library, place, storybook },
    // The link to the Storybook itself names no story, but opens on one.
    story: selected ? keyOnScreen(selected) : story,
    loading: view.stale || published.status === 'loading',
  };
  const page = (content: ReactElement): ReactElement => (
    <section className={view.stale ? 'library-main stale' : 'library-main'}>
      <LibraryBar {...bar} />
      <Notices view={view} stories={stories} />
      {content}
    </section>
  );
  if (library.stories.length === 0 && storybook === undefined) {
    return page(
      <div className="library-empty">
        <h1 className="page-title">Library</h1>
        <NoCaptures {...{ place, project, library, story }} />
      </div>,
    );
  }
  const currentId = selected?.entry.storyId;
  const sidebar = (
    <LibrarySidebar {...{ place, tree, webOnly, currentId, openNodes, query, onQuery }} />
  );
  return (
    <SidebarLayout label="Stories" sidebar={sidebar}>
      {(storiesButton) => page(<LibraryMain {...{ view, stories, settings, storiesButton }} />)}
    </SidebarLayout>
  );
}

/** In place of a library that could not be loaded. */
function LoadingFailed(props: {
  readonly error: Error;
  readonly place: LibraryPlace;
  readonly project: ProjectSummary;
}): ReactElement {
  const { error, place, project } = props;
  const isMissing = error instanceof ApiRequestError && error.status === 404;
  if (isMissing && place.build !== undefined) return <NoSuchBuild project={project} />;
  return <ErrorView error={error} />;
}

function ProjectLibrary({ projectId, search }: LibraryPageProps): ReactElement {
  const { story, ...rest } = search;
  const place = { projectId, ...rest };
  const [query, onQuery] = useState('');
  const projects = useProjects();
  const project = projects.data?.projects.find((candidate) => candidate.id === projectId);
  const library = useLibrary(place, project?.defaultBranch);
  // Only a failed first load replaces the page; a failed refetch keeps it on screen.
  if (projects.isLoadingError) return <ErrorView error={projects.error} />;
  if (projects.isPending) return <Skeleton label="Loading library…" variant="viewer" />;
  if (!project) return <NotFound message="No project with this id, or you cannot see it." />;
  if (library.isLoadingError)
    return <LoadingFailed {...{ place, project }} error={library.error} />;
  if (library.isPending) return <Skeleton label="Loading library…" variant="viewer" />;
  const view: LibraryView = {
    project,
    library: library.data,
    place,
    story,
    refetchError: library.error ?? projects.error,
    stale: library.isPlaceholderData,
  };
  return <LibraryContent view={view} query={query} onQuery={onQuery} />;
}

/**
 * `/projects/$projectId/library`: the project's Storybook. An on-device Storybook cannot be hosted
 * on the web, but the captures of its stories can be browsed the same way: a tree of components, and
 * a page per story with every variant. It shows what is accepted on the default branch, or what any
 * branch or build captured, one platform at a time. Beside them the stories run live, once the
 * project publishes its web Storybook (ADR 0052).
 */
export function LibraryPage(props: LibraryPageProps): ReactElement {
  // Another project starts afresh: nothing of this one is kept while it loads.
  return <ProjectLibrary key={props.projectId} {...props} />;
}
