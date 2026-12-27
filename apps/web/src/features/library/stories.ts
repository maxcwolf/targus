import { GetLibraryQuery, GitSha, type LibraryStory, type Platform } from '@targus/core/browser';

import { variantLabel } from '../../components/variant-label.ts';
import { componentTitle, matchesQuery, storyName } from '../build/index.ts';

/** What the story page can show, in the order of its tabs. */
export const storyViewIds = ['captures', 'interactive', 'compare'] as const;
export type StoryViewId = (typeof storyViewIds)[number];

/** The search params of the library route. */
export interface LibrarySearch {
  /** The story shown on its own, as a `storyKey`; without it, the overview of every story. */
  readonly story?: string;
  /** The platform to show; without it, the first that has a library (ADR 0036). */
  readonly platform?: Platform;
  /** The platform's target to show; without it, the first (ADR 0056). */
  readonly target?: string;
  /**
   * The branch to show, as its newest build captured it, with its published Storybook. The default
   * branch, which is also what is shown without one, is shown as it was accepted.
   */
  readonly branch?: string;
  /** The id of the one build to show. It has a platform, a target and a branch of its own. */
  readonly build?: string;
  /** Shows what is accepted as of `build`, instead of what it captured. */
  readonly basis?: 'accepted';
  /** The commit whose published Storybook it is; without it, the newest of `branch`. */
  readonly sha?: string;
  /** What the story page shows; without it, the captures. */
  readonly view?: StoryViewId;
  /** The live story has the whole window. */
  readonly full?: true;
}

/** Their names. */
export const librarySearchParams = [
  'story',
  'platform',
  'target',
  'branch',
  'build',
  'basis',
  'sha',
  'view',
  'full',
] as const satisfies readonly (keyof LibrarySearch)[];

type SearchValues = { readonly [Key in keyof LibrarySearch]: LibrarySearch[Key] | undefined };

/**
 * The search params without those that say nothing, so that they stay out of the address: the
 * undefined ones, the platform and target of a build, which has one of each, `basis` without a build,
 * and on the overview `view` and `full`, which are of a story.
 */
export function librarySearch(search: SearchValues): LibrarySearch {
  const { story, platform, target, branch, build, basis, sha, view, full } = search;
  const scope =
    build === undefined ? { platform, target: target === '' ? undefined : target } : { basis };
  const canvas = story === undefined ? {} : { view, full };
  const params = { story, ...scope, branch, build, sha, ...canvas };
  const given = Object.entries(params).filter(([, value]) => value !== undefined);
  return Object.fromEntries(given);
}

function textParam(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * TanStack Router `validateSearch`: what is none of the library's search params is dropped.
 * The live view needs no story: `targus publish` prints a link that opens the Storybook, on its
 * first one.
 */
export function validateLibrarySearch(search: Record<string, unknown>): LibrarySearch {
  const { platform, target, build, basis } = GetLibraryQuery.shape;
  const sha = GitSha.safeParse(search.sha);
  const view = storyViewIds.find((id) => id === search.view);
  return {
    ...librarySearch({
      story: textParam(search.story),
      platform: platform.safeParse(search.platform).data,
      target: target.safeParse(search.target).data,
      branch: textParam(search.branch),
      build: build.safeParse(search.build).data,
      // What the build captured is what an address without it shows.
      basis: basis.safeParse(search.basis).data === 'accepted' ? 'accepted' : undefined,
      sha: sha.success ? sha.data : undefined,
      view,
      // Text in an address, and a boolean from a link of the app itself.
      full: String(search.full) === 'true' ? true : undefined,
    }),
    ...(view === 'interactive' ? { view } : {}),
  };
}

/** One entry of the sidebar, as in Storybook. */
export interface StoryListing {
  readonly storyId: string;
  /** Its component, folders included: "Forms/Card". */
  readonly title: string;
  readonly name: string;
  /** Every variant it was captured in; none for a story only the published Storybook has. */
  readonly variants: readonly LibraryStory[];
}

/** A story of the library, with every variant it was captured in. */
export interface StoryEntry extends StoryListing {
  /** The variant that stands for the story, and the first of them: `default`, or else any. */
  readonly main: LibraryStory;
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

/** The `?story=` of a story on screen, which has no variant when it was not captured. */
export function keyOnScreen(story: {
  readonly entry: StoryListing;
  readonly variant: LibraryStory | undefined;
}): string {
  return story.variant ? storyKey(story.variant) : story.entry.storyId;
}

/** Whether a `?story=` is of this story, in whatever variant. */
export function isKeyOf(key: string | undefined, storyId: string): boolean {
  return key === storyId || key?.startsWith(`${storyId}~`) === true;
}

/** The story a `?story=` names, and which of its variants: `main` when it has not that one. */
export function findStory(
  entries: readonly StoryEntry[],
  key: string | undefined,
): { readonly entry: StoryEntry; readonly variant: LibraryStory } | undefined {
  const entry = entries.find(({ storyId }) => isKeyOf(key, storyId));
  if (entry === undefined) return undefined;
  return { entry, variant: entry.variants.find((it) => storyKey(it) === key) ?? entry.main };
}

/** "Button : Primary". */
export function entryTitle(entry: Pick<StoryListing, 'title' | 'name'>): string {
  return `${entry.title} : ${entry.name}`;
}

/** "Button : Primary", with the variant when it is not the default one. */
export function storyTitle(story: LibraryStory): string {
  const label = entryTitle({ title: componentTitle(story), name: storyName(story) });
  return story.variant === 'default' ? label : `${label} (${variantLabel(story.variant)})`;
}

/** Whether the story, or one of the variants it was captured in, matches the search. */
export function matchesSearch(entry: StoryListing, query: string): boolean {
  const { variants } = entry;
  if (variants.length === 0) return matchesQuery({ ...entry, variant: 'default' }, query);
  return variants.some((story) => matchesQuery(story, query));
}
