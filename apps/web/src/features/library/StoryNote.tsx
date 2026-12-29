import { Link } from '@tanstack/react-router';
import type { Build, LibraryBasis, LibraryStory, SnapshotState } from '@targus/core/browser';
import type { ReactElement } from 'react';

import { Banner } from '../../components/Banner.tsx';
import { RenderError } from '../../components/RenderError.tsx';
import { noteOf } from './story-state.ts';

export interface StoryNoteProps {
  readonly basis: LibraryBasis;
  readonly build: Build;
  readonly story: LibraryStory;
}

/** The states with a note that nobody decides on. */
const unreviewed: readonly SnapshotState[] = ['error', 'unstable', 'skipped'];

/** What the story threw: its first line, and the rest on demand, so that the picture stays near. */
function Thrown({ error }: { readonly error: string }): ReactElement {
  const [first = '', ...rest] = error.trim().split('\n');
  if (rest.length === 0) return <p className="mono">{first}</p>;
  return (
    <details className="story-error">
      <summary className="mono">{first}</summary>
      <RenderError text={error} />
    </details>
  );
}

/** Above the captures: what to know about the picture, and the way to its snapshot in the build. */
export function StoryNote({ basis, build, story }: StoryNoteProps): ReactElement | null {
  const { state, error, snapshotId } = story;
  const note = noteOf(basis, story, build);
  if (note === null) return null;
  const snapshot =
    snapshotId === null ? null : (
      <Link
        to="/builds/$buildId/snapshots/$snapshotId"
        params={{ buildId: build.id, snapshotId }}
        search={{ filter: 'all' }}
      >
        {state === null || unreviewed.includes(state) ? 'Open its snapshot' : 'Go to its review'}
      </Link>
    );
  return (
    <Banner tone={state === 'error' ? 'error' : 'info'} action={snapshot}>
      <p>{note}</p>
      {error === null ? null : <Thrown error={error} />}
    </Banner>
  );
}
