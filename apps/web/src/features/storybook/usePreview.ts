import { useCallback, useState } from 'react';

import type { PublishedStorybook, StorybookEntry } from './usePublishedStorybook.ts';

/** A page of the Storybook that is loaded in the iframe. */
export interface Preview {
  /** Tells one load from another, also of the same address. */
  readonly key: string;
  readonly src: string;
  /** The entry it opens on. The others are switched to by message, which loads far less. */
  readonly startId: string;
}

export const viewModeOf = (entry: StorybookEntry): 'story' | 'docs' =>
  entry.type === 'docs' ? 'docs' : 'story';

/** What is in the iframe, and what was asked for when it was loaded. */
interface Loaded {
  readonly storybook: PublishedStorybook;
  readonly preview: Preview;
  readonly entryId: string;
  readonly reloads: number;
  /** How many times the iframe has said that it loaded. */
  readonly loads: number;
  /**
   * Whether the preview is still what is in the iframe. Another load puts that in doubt and no more:
   * Safari also tells of one when the story goes to a `#` of its own page, or when a frame inside
   * the story is refused.
   */
  readonly standing: 'sure' | 'doubted' | 'gone';
}

export interface PreviewFrame extends Loaded {
  /** The iframe has loaded a page. */
  readonly onLoad: () => void;
  /** Ends a doubt: the preview has answered, or it has not. */
  readonly settle: (standing: 'sure' | 'gone') => void;
}

function load(
  storybook: PublishedStorybook,
  entry: StorybookEntry,
  reloads: number,
  key: string,
): Loaded {
  const search = new URLSearchParams({ id: entry.id, viewMode: viewModeOf(entry) });
  const src = `${storybook.baseUrl}iframe.html?${search.toString()}`;
  const preview = { key, src, startId: entry.id };
  return { storybook, preview, entryId: entry.id, reloads, loads: 0, standing: 'sure' };
}

/**
 * The page to have in the iframe. It stays while the reader goes from story to story, unless it is
 * asked for again, has gone, or came by a link that has been renewed since (they work for a few
 * hours). In the last case the next story starts on the new link, and never the one on screen,
 * which would lose what was typed into it.
 */
export function usePreview(
  storybook: PublishedStorybook,
  entry: StorybookEntry,
  reloads: number,
): PreviewFrame {
  const [loaded, setLoaded] = useState(() => load(storybook, entry, reloads, '0'));
  const next = loaded.entryId !== entry.id;
  if (
    loaded.reloads !== reloads ||
    (next && (loaded.standing !== 'sure' || loaded.storybook.baseUrl !== storybook.baseUrl))
  ) {
    setLoaded(load(storybook, entry, reloads, String(Number(loaded.preview.key) + 1)));
  } else if (next) {
    setLoaded({ ...loaded, entryId: entry.id });
  }
  const settle = useCallback((standing: 'sure' | 'gone') => {
    setLoaded((before) => (before.standing === 'doubted' ? { ...before, standing } : before));
  }, []);
  return {
    ...loaded,
    settle,
    onLoad: () => {
      setLoaded((before) => ({
        ...before,
        loads: before.loads + 1,
        standing: before.loads > 0 && before.standing === 'sure' ? 'doubted' : before.standing,
      }));
    },
  };
}
