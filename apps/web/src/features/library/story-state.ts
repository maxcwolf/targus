import type { Build, LibraryBasis, LibraryStory, SnapshotState } from '@targus/core/browser';

import type { StoryListing } from './stories.ts';

/** The states worth a badge, the one that matters most first. */
const badged: Record<LibraryBasis, readonly SnapshotState[]> = {
  // What is accepted is on screen whatever the build found, so only what went wrong is said.
  accepted: ['error', 'unstable'],
  captured: ['error', 'unstable', 'changed', 'new'],
};

/** The state a story's badge shows, in this kind of library; undefined when it needs none. */
export function badgeOf(
  basis: LibraryBasis,
  { variants }: Pick<StoryListing, 'variants'>,
): SnapshotState | undefined {
  return badged[basis].find((state) => variants.some((story) => story.state === state));
}

const lastAccepted = 'The picture is the one accepted last.';

function acceptedNote({ state, review }: LibraryStory, build: string): string | null {
  switch (state) {
    case 'error':
      return `This story failed to render in ${build}. ${lastAccepted}`;
    case 'unstable':
      return `Captures of this story differed between attempts in ${build}. ${lastAccepted}`;
    case 'removed':
      return `This story is no longer in ${build}. It stays here until a reviewer confirms that it is gone.`;
    case 'changed':
      if (review === 'approved') return null;
      return review === 'denied'
        ? `The change of this story in ${build} was denied. ${lastAccepted}`
        : `This story changed in ${build}, and nobody has accepted that yet. ${lastAccepted}`;
    default:
      return null;
  }
}

/** What is still open about a change that is on screen; null once it is approved. */
function changeNote({ state, review }: LibraryStory, build: string): string | null {
  const isNew = state === 'new';
  if (review === 'pending') {
    return isNew
      ? `This story is new in ${build}, and nobody has reviewed it yet.`
      : `This story changed in ${build}, and nobody has reviewed that yet.`;
  }
  if (review !== 'denied') return null;
  return isNew
    ? `This story is new in ${build}, and was denied.`
    : `The change of this story in ${build} was denied. This is the change.`;
}

function capturedNote(story: LibraryStory, build: string): string | null {
  const { state, imageHash, error } = story;
  switch (state) {
    case 'changed':
    case 'new':
      return changeNote(story, build);
    case 'error': {
      const failed = `This story failed to render in ${build}.`;
      return imageHash === null ? failed : `${failed} ${lastAccepted}`;
    }
    case 'unstable':
      return `Captures of this story differed between attempts in ${build}. This is one of them.`;
    case 'skipped':
      return error === null
        ? `This story was left out of ${build} on purpose. ${lastAccepted}`
        : `This story failed to render in ${build} in another variant. ${lastAccepted}`;
    default:
      return null;
  }
}

/** Why the picture is not what the build captured, or is not to be relied on; null when neither. */
export function noteOf(basis: LibraryBasis, story: LibraryStory, { number }: Build): string | null {
  const build = `build ${String(number)}`;
  return basis === 'accepted' ? acceptedNote(story, build) : capturedNote(story, build);
}
