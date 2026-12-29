import type { Snapshot } from '@targus/core/browser';

import { variantLabel } from '../../components/variant-label.ts';

/** What names a story, on a snapshot and in the library alike. */
type StoryNames = Pick<Snapshot, 'title' | 'name' | 'storyId' | 'variant'>;

/** The part of a story id before `--`, which every story of a component shares. */
function idPrefix(storyId: string): string {
  return storyId.split('--')[0] ?? storyId;
}

/** Storybook's component title, else the part of the story id before `--`. */
export function componentTitle(story: Pick<StoryNames, 'title' | 'storyId'>): string {
  return story.title ?? idPrefix(story.storyId);
}

/** Storybook's story name, else the story id. */
export function storyName(story: Pick<StoryNames, 'name' | 'storyId'>): string {
  return story.name ?? story.storyId;
}

/** The story name, with the variant when it is not the default one: "Primary (Dark)". */
export function storyNameWithVariant(
  story: Pick<StoryNames, 'name' | 'storyId' | 'variant'>,
): string {
  const name = storyName(story);
  return story.variant === 'default' ? name : `${name} (${variantLabel(story.variant)})`;
}

/** What to call a story away from its component: "Button / Primary (Dark)". */
export function fullStoryName(story: StoryNames): string {
  return `${componentTitle(story)} / ${storyNameWithVariant(story)}`;
}

/**
 * Whether every word of `query` is in the title, name, id or variant, whatever the case. The variant
 * is found by what it is called here ("Text size AX5") and by its name in a capture (`ax5`).
 */
export function matchesQuery(story: StoryNames, query: string): boolean {
  const { storyId, variant } = story;
  const text = [componentTitle(story), storyName(story), storyId, variant, variantLabel(variant)]
    .join(' ')
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/**
 * A removed story may have been stored without its component's title (builds from before the server
 * kept it). Its siblings know it, and with it the story stays in their group.
 */
export function withSiblingTitles(snapshots: readonly Snapshot[]): readonly Snapshot[] {
  const titles = new Map<string, string>();
  for (const { storyId, title } of snapshots) {
    if (title !== null) titles.set(idPrefix(storyId), title);
  }
  return snapshots.map((snapshot) => {
    const title = snapshot.title ?? titles.get(idPrefix(snapshot.storyId)) ?? null;
    return title === snapshot.title ? snapshot : { ...snapshot, title };
  });
}

/**
 * The snapshots with each story's variants together where its first one is, `default` before the
 * others, as the library shows them.
 */
export function defaultVariantFirst(snapshots: readonly Snapshot[]): readonly Snapshot[] {
  return groupByStory(snapshots).flatMap((variants) => [
    ...variants.filter(({ variant }) => variant === 'default'),
    ...variants.filter(({ variant }) => variant !== 'default'),
  ]);
}

function groupBy(
  snapshots: readonly Snapshot[],
  key: (snapshot: Snapshot) => string,
): [string, Snapshot[]][] {
  const groups = new Map<string, Snapshot[]>();
  for (const snapshot of snapshots) {
    const members = groups.get(key(snapshot));
    if (members) members.push(snapshot);
    else groups.set(key(snapshot), [snapshot]);
  }
  return [...groups];
}

export interface SnapshotGroup {
  readonly title: string;
  readonly snapshots: readonly Snapshot[];
}

/** Groups snapshots by component title, keeping the order they arrived in. */
export function groupByTitle(snapshots: readonly Snapshot[]): SnapshotGroup[] {
  return groupBy(snapshots, componentTitle).map(([title, members]) => ({
    title,
    snapshots: members,
  }));
}

/** The snapshots of each story, one per variant, keeping the order they arrived in. */
export function groupByStory(snapshots: readonly Snapshot[]): Snapshot[][] {
  return groupBy(snapshots, (snapshot) => snapshot.storyId).map(([, members]) => members);
}
