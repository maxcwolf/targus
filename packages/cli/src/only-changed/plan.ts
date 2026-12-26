import path from 'node:path';

import {
  compareModules,
  type FindBaselineResponse,
  type ModulesComparison,
  type SkippedStory,
  type SourceModules,
  type StoryIndexEntry,
} from '@targus/core';

export type BaselineBuild = NonNullable<FindBaselineResponse['baseline']>;

/** What a run knows before it captures: its own module list, the baseline and the baseline's list. */
export interface PlanInput {
  readonly baseline: BaselineBuild;
  readonly before: SourceModules;
  readonly after: SourceModules;
}

/** Which stories a run may leave out, and what in the code says so (ADR 0064). */
export interface CapturePlan {
  readonly baseline: BaselineBuild;
  readonly comparison: ModulesComparison;
  /** Something that every story depends on differs, so all of them are captured. */
  readonly everything: boolean;
  /**
   * Set when the baseline answers for every story there is: then the run needs no Storybook to know
   * which stories to leave out.
   */
  readonly allLeftOut: readonly SkippedStory[] | null;
  /** The stories of `index` that the change cannot have affected. Not asked for `everything`. */
  readonly leaveOut: (index: readonly StoryIndexEntry[]) => LeftOut;
}

export interface LeftOut {
  readonly stories: readonly SkippedStory[];
  /**
   * The stories to capture although their code is the same: the baseline has no accepted image of
   * them.
   */
  readonly withoutImage: readonly string[];
  /** False when no story is in a file of the module list, as when the bundler ran elsewhere. */
  readonly filesFound: boolean;
}

/**
 * The stories of the baseline whose every variant may be kept. The others are captured again
 * although their code is the same: nobody has accepted what it draws.
 */
function keptStories({ stories }: BaselineBuild): ReadonlySet<string> {
  const kept = new Set(stories.map(({ storyId }) => storyId));
  for (const { storyId, carriesOver } of stories) if (!carriesOver) kept.delete(storyId);
  return kept;
}

const because = (reason: SkippedStory['reason']) => (storyId: string) => ({ storyId, reason });

/**
 * Compare the two lists. A story is left out only when its file reaches no changed module, and the
 * baseline shows what that code draws or had left the story out by its own `skip` parameter.
 */
export function planCapture({ baseline, before, after }: PlanInput): CapturePlan {
  const comparison = compareModules(before, after);
  const { parts, shared, storyFiles, affected, sameStoryFiles } = comparison;
  const everything = parts.length > 0 || shared !== null;
  const skipped = new Set(before.skippedStories);
  const kept = keptStories(baseline);
  const isAnswered = baseline.stories.every(({ storyId: id }) => skipped.has(id) || kept.has(id));
  // Without a changed or a new story file the app has the stories the baseline has. A build that
  // --filter cut short does not have them all.
  const nothingChanged = !everything && affected.size === 0 && sameStoryFiles;
  const files = new Set(storyFiles);
  const fileOf = ({ importPath }: StoryIndexEntry) => path.posix.normalize(importPath ?? '');
  const leaveOut = (index: readonly StoryIndexEntry[]): LeftOut => {
    const ids = index
      .filter((story) => files.has(fileOf(story)) && !affected.has(fileOf(story)))
      .map(({ id }) => id);
    const reasonFor = (id: string): SkippedStory[] => {
      if (skipped.has(id)) return [because('parameter')(id)];
      return kept.has(id) ? [because('unaffected')(id)] : [];
    };
    return {
      stories: ids.flatMap(reasonFor),
      withoutImage: ids.filter((id) => !skipped.has(id) && !kept.has(id)),
      filesFound: index.length === 0 || index.some((story) => files.has(fileOf(story))),
    };
  };
  return {
    baseline,
    comparison,
    everything,
    allLeftOut:
      nothingChanged && isAnswered && !baseline.partial
        ? [
            ...[...kept].filter((id) => !skipped.has(id)).map(because('unaffected')),
            ...[...skipped].map(because('parameter')),
          ]
        : null,
    leaveOut,
  };
}
