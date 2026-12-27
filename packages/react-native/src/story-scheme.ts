import {
  createElement,
  Fragment,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

import { beginStoryScheme, holdStoryScheme, restoreStoryScheme } from './color-scheme.ts';

// A story that cleans up after itself sets the appearance once more as it goes, which React does in
// the middle of mounting the next one: after the next one is rendered, and again after its layout
// effects. Neither call is of the new story, so what that has set is held over both (ADR 0065).

/** Mounted before the story, so its effects run before the story's, but after the clean-up. */
function BeforeStory(): ReactNode {
  useLayoutEffect(restoreStoryScheme, []);
  useEffect(restoreStoryScheme, []);
  return null;
}

/** Rendered after the story, and its effect runs after the story's. */
function AfterStory(): ReactNode {
  useState(beginStoryScheme);
  useLayoutEffect(holdStoryScheme, []);
  return null;
}

/** `story`, which is mounted anew with each `mountKey`, with the appearance it sets itself. */
export function withStoryScheme(mountKey: string, story: ReactNode): ReactElement {
  return createElement(
    Fragment,
    null,
    createElement(BeforeStory, { key: `before ${mountKey}` }),
    createElement(Fragment, { key: 'story' }, story),
    createElement(AfterStory, { key: `after ${mountKey}` }),
  );
}
