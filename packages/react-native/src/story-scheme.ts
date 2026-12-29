import {
  createElement,
  Fragment,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

import {
  arriveStoryScheme,
  beginStoryScheme,
  enterStoryScheme,
  exitStoryScheme,
  holdStoryScheme,
  leaveStoryScheme,
  restoreStoryScheme,
} from './color-scheme.ts';

// A story that cleans up after itself sets the appearance once more as it goes, which React does in
// the middle of mounting the next one: after the next one is rendered, and again after its layout
// effects. Neither call is of the new story, so what that has set is held over both (ADR 0065).
//
// A decorator outside `withTargus` stays mounted when the story is mounted anew, and React does not run
// its effects again. So what it sets is told from what the story sets, by when it does: React runs effects
// from the inside out.
//
// The CLI may select the next story before React has run the effects of this one. Those of a story that
// has ended set nothing; its clean-ups come first and last to `StoryEdge` and `AfterStory`, or the
// other way round when it is mounted anew.

interface OfStory {
  readonly storyId: string;
}

/** Mounted before the story, so its effects run before the story's, but after the clean-up. */
function BeforeStory({ storyId }: OfStory): ReactNode {
  useState(() => {
    arriveStoryScheme(storyId);
  });
  const start = () => {
    restoreStoryScheme(storyId);
    return () => {
      enterStoryScheme(storyId);
    };
  };
  useLayoutEffect(start, [storyId]);
  useEffect(start, [storyId]);
  return null;
}

/** Rendered after the story, and its effects and their clean-ups run after the story's. */
function AfterStory(): ReactNode {
  useState(beginStoryScheme);
  useLayoutEffect(() => {
    holdStoryScheme();
    return leaveStoryScheme;
  }, []);
  useEffect(() => leaveStoryScheme, []);
  return null;
}

interface StoryEdgeProps extends OfStory {
  readonly mountKey: string;
  readonly children?: ReactNode;
}

/** Around the story, so its effects and their clean-ups run between the story's and the decorators'. */
function StoryEdge({ storyId, mountKey, children }: StoryEdgeProps): ReactNode {
  const end = () => {
    const exit = () => {
      exitStoryScheme(storyId);
    };
    exit();
    return exit;
  };
  useLayoutEffect(end, [storyId, mountKey]);
  useEffect(end, [storyId, mountKey]);
  return children;
}

/** `story`, which is mounted anew with each `mountKey`, with the appearance it sets itself. */
export function withStoryScheme(storyId: string, mountKey: string, story: ReactNode): ReactElement {
  const key = `${storyId} ${mountKey}`;
  return createElement(
    StoryEdge,
    { storyId, mountKey },
    createElement(BeforeStory, { key: `before ${key}`, storyId }),
    // Together, for the clean-ups of the two to run in this order.
    createElement(
      Fragment,
      { key: 'story' },
      story,
      createElement(AfterStory, { key: `after ${key}` }),
    ),
  );
}
