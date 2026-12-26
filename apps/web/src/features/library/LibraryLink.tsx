import { Link } from '@tanstack/react-router';
import type { Platform } from '@targus/core/browser';
import type { ReactElement, ReactNode } from 'react';

import { librarySearch, type StoryViewId } from './stories.ts';

/** Where in the library the reader is, which every link keeps. */
export interface LibraryPlace {
  readonly projectId: string;
  /** The `?platform=` the library was opened with; undefined is the default one. */
  readonly platform: Platform | undefined;
  /** The `?view=` of the story page, kept from story to story. */
  readonly view: StoryViewId | undefined;
}

export interface LibraryLinkProps {
  readonly place: LibraryPlace;
  /** The `storyKey` to open; undefined is the overview. */
  readonly story: string | undefined;
  /** The page on screen is the one linked to. */
  readonly current?: boolean;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly 'aria-describedby'?: string | undefined;
  readonly children: ReactNode;
}

/** A link to a story of the library, or to its overview. */
export function LibraryLink(props: LibraryLinkProps): ReactElement {
  const { place, story, current = false, children, ...rest } = props;
  const { projectId, platform, view } = place;
  return (
    <Link
      to="/projects/$projectId/library"
      params={{ projectId }}
      search={librarySearch({ story, platform, view })}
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
