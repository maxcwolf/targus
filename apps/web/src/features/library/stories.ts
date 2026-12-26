import { Platform, type LibraryStory } from '@targus/core/browser';

import { componentTitle, storyName } from '../build/index.ts';

/** What the story page can show, in the order of its tabs. */
export const storyViewIds = ['captures', 'interactive', 'compare'] as const;
export type StoryViewId = (typeof storyViewIds)[number];

/** The search params of the library route. */
export interface LibrarySearch {
  /** The story shown on its own, as a `storyKey`; without it, the overview of every story. */
  readonly story?: string;
  /** The platform to show; without it, the first that has a library (ADR 0036). */
  readonly platform?: Platform;
  /** What the story page shows; without it, the captures. */
  readonly view?: StoryViewId;
}

/**
 * The search params with the undefined ones left out, so that they stay out of the address. The
 * overview has no `view`: that is one of a story.
 */
export function librarySearch(search: {
  readonly [Key in keyof LibrarySearch]: LibrarySearch[Key] | undefined;
}): LibrarySearch {
  const { story, platform, view } = search;
  return {
    ...(story === undefined ? {} : { story }),
    ...(platform === undefined ? {} : { platform }),
    ...(story === undefined || view === undefined ? {} : { view }),
  };
}

/** TanStack Router `validateSearch`: what is not a story, a platform or a view is dropped. */
export function validateLibrarySearch(search: Record<string, unknown>): LibrarySearch {
  const platform = Platform.safeParse(search.platform);
  return librarySearch({
    story: typeof search.story === 'string' && search.story !== '' ? search.story : undefined,
    platform: platform.success ? platform.data : undefined,
    view: storyViewIds.find((id) => id === search.view),
  });
}

/** A story with every variant it was captured in: one entry of the library, as in Storybook. */
export interface StoryEntry {
  readonly storyId: string;
  /** Its component, folders included: "Forms/Card". */
  readonly title: string;
  readonly name: string;
  /** The variant that stands for the story: `default`, else the first captured. */
  readonly main: LibraryStory;
  /** Every variant, `main` first. */
  readonly variants: readonly LibraryStory[];
}

/** One entry per story, in the order the stories first arrive. */
export function storyEntries(stories: readonly LibraryStory[]): StoryEntry[] {
  const byId = new Map<string, LibraryStory[]>();
  for (const story of stories) {
    const variants = byId.get(story.storyId);
    if (variants) variants.push(story);
    else byId.set(story.storyId, [story]);
  }
  return [...byId].flatMap(([storyId, variants]) => {
    const main = variants.find(({ variant }) => variant === 'default') ?? variants[0];
    if (main === undefined) return [];
    const others = variants.filter((story) => story !== main);
    const [title, name] = [componentTitle(main), storyName(main)];
    return [{ storyId, title, name, main, variants: [main, ...others] }];
  });
}

/** What `?story=` holds: the story id, plus the variant when it is not the default one. */
export function storyKey(story: Pick<LibraryStory, 'storyId' | 'variant'>): string {
  return story.variant === 'default' ? story.storyId : `${story.storyId}~${story.variant}`;
}

/** The story a `?story=` names, and which of its variants: `main` when it has not that one. */
export function findStory(
  entries: readonly StoryEntry[],
  key: string | undefined,
): { readonly entry: StoryEntry; readonly variant: LibraryStory } | undefined {
  const entry = entries.find(({ storyId }) => key === storyId || key?.startsWith(`${storyId}~`));
  if (entry === undefined) return undefined;
  return { entry, variant: entry.variants.find((it) => storyKey(it) === key) ?? entry.main };
}

/** "Button : Primary". */
export function entryTitle(entry: Pick<StoryEntry, 'title' | 'name'>): string {
  return `${entry.title} : ${entry.name}`;
}

/** "Button : Primary", with the variant when it is not the default one. */
export function storyTitle(story: LibraryStory): string {
  const label = entryTitle({ title: componentTitle(story), name: storyName(story) });
  return story.variant === 'default' ? label : `${label} (${story.variant})`;
}

/** Whether every word of `query` is in the title, name, id or variant, whatever the case. */
export function matchesQuery(story: LibraryStory, query: string): boolean {
  const text = [componentTitle(story), storyName(story), story.storyId, story.variant]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}
