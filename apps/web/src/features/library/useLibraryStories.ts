import type { Build, GetLibraryResponse, LibraryStory, ProjectSummary } from '@targus/core/browser';

import {
  type StorybookEntry,
  type StorybookLookup,
  usePublishedStorybook,
} from '../storybook/index.ts';
import type { LibraryPlace } from './LibraryLink.tsx';
import {
  findStory,
  isKeyOf,
  matchesSearch,
  type StoryEntry,
  type StoryListing,
  storyEntries,
} from './stories.ts';
import { componentsOf, storyTree, type TreeNode } from './tree.ts';

export interface SelectedStory {
  readonly entry: StoryListing;
  /** The variant picked; undefined for a story that was not captured. */
  readonly variant: LibraryStory | undefined;
}

export interface LibraryStories {
  readonly published: StorybookLookup;
  /** The branch whose Storybook is looked for. */
  readonly branch: string;
  /** How many stories were captured, whatever the search. */
  readonly count: number;
  /** The captured stories that match the search. */
  readonly tree: readonly TreeNode<StoryEntry>[];
  /** Those of the published Storybook that this library has no capture of. */
  readonly webOnly: readonly TreeNode[];
  readonly selected: SelectedStory | undefined;
  /** The stories to step through: those of the search, or all when the one on screen is not. */
  readonly steps: readonly StoryListing[];
  /** The first story of the published Storybook. */
  readonly firstLive: string | undefined;
}

/**
 * Which Storybook to look for: the one the address names, by its commit or as the newest of its
 * branch, else the one that belongs with the captures, of the commit of their build. The two are
 * never mixed: a link to a branch opens what was published last, and that build may be older.
 */
function storybookOf(
  { defaultBranch }: ProjectSummary,
  build: Build | null,
  { sha, branch }: LibraryPlace,
): { readonly sha: string | undefined; readonly branch: string } {
  const named = sha !== undefined || branch !== undefined;
  return { sha: named ? sha : build?.sha, branch: branch ?? build?.branch ?? defaultBranch };
}

const listing = ({ id, title, name }: StorybookEntry): StoryListing => ({
  storyId: id,
  title,
  name,
  variants: [],
});

/** Every story of some trees, in the sidebar's order. */
export const storiesOf = (nodes: readonly TreeNode[]): StoryListing[] =>
  componentsOf(nodes).flatMap(({ stories }) => stories);

/** The stories of the page: the captured ones, and what the published Storybook adds to them. */
export function useLibraryStories(
  project: ProjectSummary,
  { build, stories }: GetLibraryResponse,
  { place, story, query }: { place: LibraryPlace; story: string | undefined; query: string },
): LibraryStories {
  const { sha, branch } = storybookOf(project, build, place);
  const published = usePublishedStorybook(project.id, { sha, branch });
  const live = published.status === 'ready' ? published.entries : [];
  const firstLive = live[0]?.id;

  const captured = storyEntries(stories);
  const known = new Set(captured.map(({ storyId }) => storyId));
  const others = live.filter(({ id }) => !known.has(id)).map(listing);

  // As Storybook does, the link to the Storybook itself opens its first story.
  const wanted = story ?? (place.view === 'interactive' ? firstLive : undefined);
  const uncaptured = others.find(({ storyId }) => isKeyOf(wanted, storyId));
  const selected =
    findStory(captured, wanted) ?? (uncaptured && { entry: uncaptured, variant: undefined });

  const tree = storyTree(captured.filter((entry) => matchesSearch(entry, query)));
  const webOnly = storyTree(others.filter((entry) => matchesSearch(entry, query)));
  const matching = [...storiesOf(tree), ...storiesOf(webOnly)];
  const steps =
    selected === undefined || matching.some(({ storyId }) => storyId === selected.entry.storyId)
      ? matching
      : [...storiesOf(storyTree(captured)), ...storiesOf(storyTree(others))];
  const count = captured.length;
  return { published, branch, count, tree, webOnly, selected, steps, firstLive };
}
