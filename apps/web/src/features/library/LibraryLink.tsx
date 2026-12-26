import { Link } from '@tanstack/react-router';
import type { ReactElement, ReactNode } from 'react';

import { type LibrarySearch, librarySearch } from './stories.ts';

/** Where in the library the reader is, which every link keeps: all of the address but the story. */
export interface LibraryPlace extends Omit<LibrarySearch, 'story'> {
  readonly projectId: string;
}

export interface LibraryLinkProps {
  readonly place: LibraryPlace;
  /** The `storyKey` to open; undefined is the overview. */
  readonly story: string | undefined;
  /** For the overview: the story whose card it opens at. */
  readonly at?: string | undefined;
  /** The page on screen is the one linked to. */
  readonly current?: boolean;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly 'aria-describedby'?: string | undefined;
  readonly children: ReactNode;
}

/** A link to a story of the library, or to its overview. */
export function LibraryLink(props: LibraryLinkProps): ReactElement {
  const { place, story, at, current = false, children, ...rest } = props;
  return (
    <Link
      to="/projects/$projectId/library"
      params={{ projectId: place.projectId }}
      search={librarySearch({ ...place, story })}
      hash={at ?? ''}
      // Or the router marks the overview as the current page on every story, whose address has all
      // of the overview's search params and more.
      activeOptions={{ exact: true, includeSearch: true }}
      aria-current={current ? 'page' : undefined}
      {...rest}
    >
      {children}
    </Link>
  );
}
