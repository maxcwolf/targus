import { Link } from '@tanstack/react-router';
import { type ReactElement, useRef } from 'react';

import { buttonClass } from '../../components/button-class.ts';
import { shortSha } from '../../components/format.ts';
import { ChevronLeftIcon } from '../../components/icons.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useInertBehind } from '../../components/useInertBehind.ts';
import { ErrorView, NotFound } from '../errors/index.ts';
import { useProjects } from '../projects/index.ts';
import {
  FullStorybook,
  isNamed,
  NoStorybook,
  type StorybookLookup,
  usePublishedStorybook,
} from '../storybook/index.ts';
import { isKeyOf, type LibrarySearch } from './stories.ts';
import './FullStorybookPage.css';

export interface FullStorybookPageProps {
  readonly projectId: string;
  /** Which Storybook, and the story it opens on: the search params of the library. */
  readonly search: LibrarySearch;
}

function Content(props: {
  readonly published: StorybookLookup;
  readonly search: LibrarySearch;
  /** The branch it was looked for on; undefined for a commit. */
  readonly branch: string | undefined;
}): ReactElement {
  const { published, search, branch } = props;
  switch (published.status) {
    case 'ready': {
      const entry = published.entries.find(({ id }) => isKeyOf(search.story, id));
      return <FullStorybook key={published.storybook.id} {...published} entry={entry} />;
    }
    case 'error':
      return <ErrorView error={published.error} what="the published Storybook" />;
    case 'none':
      return <NoStorybook branch={branch} />;
    default:
      return <Skeleton label="Loading Storybook…" variant="viewer" />;
  }
}

/**
 * The Storybook the address names, else that of the default branch: the address without parameters is
 * the one people type.
 */
function useNamedStorybook({ projectId, search }: FullStorybookPageProps) {
  const projects = useProjects();
  const project = projects.data?.projects.find(({ id }) => id === projectId);
  const isGiven = isNamed(search);
  const branch = isGiven ? search.branch : project?.defaultBranch;
  const published = usePublishedStorybook(projectId, { sha: search.sha, branch });
  if (!isGiven && projects.isLoadingError) {
    return { branch, published: { status: 'error', error: projects.error } } as const;
  }
  return { branch, published, isUnknown: !isGiven && projects.isSuccess && project === undefined };
}

/**
 * `/projects/$projectId/storybook`: a whole published Storybook, with the window to itself. It is a
 * page of ours around the iframe, never the Storybook's own file in a tab: that is on our host, and
 * could put any address of ours over a page of its own (ADR 0052). The bar says what it is.
 */
export function FullStorybookPage(props: FullStorybookPageProps): ReactElement {
  const { projectId, search } = props;
  const page = useRef<HTMLDivElement>(null);
  useInertBehind(page, true);
  const { branch, published, isUnknown } = useNamedStorybook(props);
  const storybook = published.status === 'ready' ? published.storybook : undefined;
  return (
    <div ref={page} className="full-storybook">
      <PageTitle parts={['Storybook', storybook?.branch]} />
      <header className="full-storybook-bar">
        <Link
          to="/projects/$projectId/library"
          params={{ projectId }}
          search={{ ...search, view: 'interactive' }}
          className={buttonClass({ size: 'small' })}
        >
          <ChevronLeftIcon /> Back to library
        </Link>
        <h1>
          Storybook
          {storybook ? (
            <>
              {' of '}
              <span className="mono">{storybook.branch}</span>
              {' at '}
              <span className="mono">{shortSha(storybook.sha)}</span>
            </>
          ) : null}
        </h1>
      </header>
      {isUnknown ? (
        <NotFound message="No project with this id, or you cannot see it." />
      ) : (
        <Content {...{ published, search, branch }} />
      )}
    </div>
  );
}
