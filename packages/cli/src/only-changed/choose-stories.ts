import {
  isTargusError,
  TargusError,
  type FindBaselineRequest,
  type SkippedStory,
  type SourceModules,
  type StoryIndexEntry,
} from '@targus/core';

import type { TargusApi } from '../run/targus-api.ts';
import {
  describeLeftOut,
  describePlan,
  everythingLine,
  reasonForEverything,
} from './describe-plan.ts';
import { unpackModules, type FoundModules } from './module-list.ts';
import { planCapture, type BaselineBuild, type CapturePlan } from './plan.ts';

/** `--only-changed` and `onlyChanged`: `always` includes the builds of the default branch. */
export type OnlyChanged = boolean | 'always';

/**
 * Whether a run leaves stories out: the flag, else the project config. With `--from-capture` the
 * choice was made when the stories were captured.
 */
export function onlyChangedSetting(
  flags: { readonly onlyChanged?: OnlyChanged; readonly fromCapture?: string },
  config: { readonly onlyChanged?: OnlyChanged | undefined } | null,
): OnlyChanged {
  if (flags.fromCapture === undefined) return flags.onlyChanged ?? config?.onlyChanged ?? false;
  if (flags.onlyChanged === undefined || flags.onlyChanged === false) return false;
  throw new TargusError(
    'bad_request',
    '--only-changed chooses what to capture, and --from-capture is already captured: pass one',
  );
}

/** Which stories a capture may leave out, once it knows what the app was bundled from. */
export interface StoryChoice {
  /** The build that keeps the images of the stories left out; null when none may be. */
  readonly baselineBuildId: string | null;
  /** Every story, when none needs a capture, so that the app does not have to be started. */
  readonly allLeftOut: readonly SkippedStory[] | null;
  readonly leaveOut: (index: readonly StoryIndexEntry[]) => readonly SkippedStory[];
}

export type ChooseStories = (found: FoundModules) => Promise<StoryChoice>;

/** What `--json` says of the choice. */
export interface OnlyChangedReport {
  /** Why every story was captured, or null when some could be left out. */
  readonly capturedEverything: string | null;
  readonly comparedWith: { readonly number: number; readonly sha: string } | null;
  readonly changedModules: CapturePlan['comparison']['changed'];
  /** The stories captured only because the build compared with has no accepted image of them. */
  readonly withoutImage: readonly string[];
}

export interface OnlyChangedInput {
  readonly api: Pick<TargusApi, 'findBaseline' | 'getModules'>;
  /** Where the build will go, which is what decides its baseline. */
  readonly place: FindBaselineRequest;
  /** The build is one of the default branch, which captures everything (decision W4). */
  readonly isDefaultBranch: boolean;
  readonly log: (line: string) => void;
}

/** `ask`, or null for something the server does not have. */
async function orMissing<T>(ask: Promise<T>): Promise<T | null> {
  try {
    return await ask;
  } catch (error) {
    if (isTargusError(error) && error.code === 'not_found') return null;
    throw error;
  }
}

const oldServer = 'this targus server is too old to compare with a baseline';

/** Compare with the baseline, or say why that is not possible. */
async function plan(found: FoundModules, input: OnlyChangedInput): Promise<CapturePlan | string> {
  if (input.isDefaultBranch) {
    return 'this is the default branch. Use --only-changed=always to include it';
  }
  if (!('modules' in found)) return found.missing;
  const answer = await orMissing(input.api.findBaseline(input.place));
  if (answer === null) return oldServer;
  const { baseline } = answer;
  if (baseline === null) return 'there is no baseline yet';
  const before = await modulesOf(baseline, input.api);
  if (typeof before === 'string') return before;
  if (before === null) {
    return (
      `build #${baseline.number} has no module list. The next build of the default branch will ` +
      'have one'
    );
  }
  return planCapture({ baseline, before, after: found.modules });
}

/** The baseline's list, null without one, or why it could not be read: that must not end a run. */
async function modulesOf(
  { id, number, hasModules }: BaselineBuild,
  api: OnlyChangedInput['api'],
): Promise<SourceModules | string | null> {
  try {
    const packed = hasModules ? await orMissing(api.getModules(id)) : null;
    return packed === null ? null : unpackModules(packed);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `the module list of build #${number} could not be read: ${reason}`;
  }
}

const everything: StoryChoice = { baselineBuildId: null, allLeftOut: null, leaveOut: () => [] };

const filesNotFound =
  'the story paths do not match the bundled files. Run the bundler from the folder that has the ' +
  'Storybook config folder';

/**
 * The choice of one capture of `targus run --only-changed` (ADR 0064): compare what the app was
 * bundled from with what the baseline was, and leave out the stories that cannot tell. Whatever
 * cannot be compared is captured, and the run says why.
 */
export function onlyChangedStories(input: OnlyChangedInput): {
  readonly choose: ChooseStories;
  /** What was chosen; null before the capture asked. */
  readonly report: () => OnlyChangedReport | null;
} {
  let report: OnlyChangedReport | null = null;
  const log = (lines: readonly string[]) => {
    for (const line of lines) input.log(line);
  };
  const leaveOut = (planned: CapturePlan, index: readonly StoryIndexEntry[]) => {
    const leftOut = planned.leaveOut(index);
    const { stories, withoutImage, filesFound } = leftOut;
    log(
      filesFound
        ? describeLeftOut(leftOut, index.length, `build #${planned.baseline.number}`)
        : [everythingLine(filesNotFound)],
    );
    if (report !== null) {
      report = filesFound
        ? { ...report, withoutImage }
        : { ...report, capturedEverything: filesNotFound };
    }
    return stories;
  };
  const choose: ChooseStories = async (found) => {
    const planned = await plan(found, input);
    if (typeof planned === 'string') {
      log([everythingLine(planned)]);
      report = {
        ...{ capturedEverything: planned, comparedWith: null },
        ...{ changedModules: [], withoutImage: [] },
      };
      return everything;
    }
    const { baseline, comparison, allLeftOut } = planned;
    log(describePlan(planned));
    report = {
      capturedEverything: reasonForEverything(planned),
      comparedWith: { number: baseline.number, sha: baseline.sha },
      changedModules: comparison.changed,
      withoutImage: [],
    };
    if (planned.everything) return everything;
    return {
      baselineBuildId: baseline.id,
      allLeftOut,
      leaveOut: (index) => leaveOut(planned, index),
    };
  };
  return { choose, report: () => report };
}
