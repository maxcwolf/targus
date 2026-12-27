import { Link } from '@tanstack/react-router';
import { type ReactElement, useRef } from 'react';

import { buttonClass } from '../../components/button-class.ts';
import { shortSha } from '../../components/format.ts';
import { ChevronLeftIcon } from '../../components/icons.tsx';
import { PageTitle } from '../../components/PageTitle.tsx';
import { Skeleton } from '../../components/Skeleton.tsx';
import { useInertBehind } from '../../components/useInertBehind.ts';
import { ErrorView } from '../errors/index.ts';
import {
  FullStorybook,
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
}): ReactElement {
  const { published, search } = props;
  switch (published.status) {
    case 'ready': {
      const entry = published.entries.find(({ id }) => isKeyOf(search.story, id));
      return <FullStorybook key={published.storybook.id} {...published} entry={entry} />;
    }
    case 'error':
      return <ErrorView error={published.error} what="the published Storybook" />;
    case 'none':
      return <NoStorybook branch={search.branch} />;
    default:
      return <Skeleton label="Loading Storybook…" variant="viewer" />;
  }
}

/**
 * `/projects/$projectId/storybook`: a whole published Storybook, with the window to itself. It is a
 * page of ours around the iframe, never the Storybook's own file in a tab: that is on our host, and
 * could put any address of ours over a page of its own (ADR 0052). The bar says what it is.
 */
export function FullStorybookPage({ projectId, search }: FullStorybookPageProps): ReactElement {
  const page = useRef<HTMLDivElement>(null);
  useInertBehind(page, true);
  const { sha, branch } = search;
  const published = usePublishedStorybook(projectId, { sha, branch });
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
      <Content published={published} search={search} />
    </div>
  );
}
