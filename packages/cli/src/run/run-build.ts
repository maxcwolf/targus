import {
  CreateBuildRequest,
  maxNearAncestors,
  maxOlderAncestors,
  emptyTally,
  type Appearance,
  TargusError,
  type BaselineEntry,
  type Clock,
  type CreateBuildResponse,
  type FindBaselineRequest,
  type IdGenerator,
  type SkippedStory,
  type SnapshotCounts,
  type StoryResult,
  type SubmitResultsResponse,
} from '@targus/core';
import { z } from 'zod';

import { inParallel } from '../capture/in-parallel.ts';
import type { CaptureReport } from '../capture/capture-stories.ts';
import { emptyCaptureMessage, isEmptyCapture } from '../capture/empty-capture.ts';
import type { CapturePlatform } from '../capture/manifest.ts';
import { fitsUpload } from '../only-changed/module-list.ts';
import type { CiContext } from './ci-context.ts';
import {
  errorResult,
  isCaptured,
  judgeStory,
  type DiffImage,
  type StoryJudge,
} from './story-result.ts';
import { uploadStoryDetails, type RepositoryFiles } from './story-details.ts';
import type { TargusApi } from './targus-api.ts';
import { imageWorkers, uploadImages, uploadThumbnails } from './upload-images.ts';
import { withinRequest } from './within-request.ts';

/** How many first-parent ancestors the server looks through (ADR 0004). */
export const maxAncestors = maxNearAncestors + maxOlderAncestors;

export interface RunGitInfo {
  readonly sha: string;
  readonly mergeBaseSha: string | null;
  readonly ancestors: readonly string[];
  /** What the commit holds; null, or left out, when git does not say, and then no story has a link. */
  readonly repository?: RepositoryFiles | null;
}

/** The limit on differing pixels is not an input: the server sends it with the new build (ADR 0028). */
export interface RunBuildInput extends Omit<StoryJudge, 'api' | 'maxDiffPixels'> {
  readonly report: CaptureReport;
  readonly git: RunGitInfo;
  readonly ci: Pick<CiContext, 'branch' | 'prNumber' | 'trigger'>;
  /** The CI job, the system and the CLI the capture came from, for the build page. */
  readonly ciUrl?: string | null;
  readonly runtime?: string | null;
  readonly cliVersion?: string;
  readonly device: string;
  /** What the capture's manifest records; null for a capture that predates it (ADR 0035). */
  readonly appearance: Appearance | null;
  /** What keeps this capture apart from the platform's others; `dark` or nothing when unset. */
  readonly target?: string;
  /** The platform the capture is for (ADR 0036); `ios` when unset. */
  readonly platform?: CapturePlatform;
  /** Device pixels per CSS pixel of a web capture; null when unknown. */
  readonly pixelRatio?: number | null;
  /** Why no story of the app can be captured below the fold; null when they can. */
  readonly notMeasured?: string | null;
  readonly api: TargusApi;
  readonly clock: Clock;
  /** Gives the run its idempotency key, so a retried `POST /api/builds` opens one build. */
  readonly ids: IdGenerator;
  /** `--auto-accept-changes`: have the server approve what changed as it stores it (ADR 0058). */
  readonly autoAccept?: boolean;
  /** The build that keeps the images of the stories left out as not affected (ADR 0064). */
  readonly leftOutAgainst?: string | null;
  /** The gzipped list of what the stories were bundled from; null when there is none. */
  readonly modules?: Uint8Array | null;
  /** Told what went wrong without stopping the run. */
  readonly warn?: (message: string) => void;
  /** Told how the upload gets on. */
  readonly log?: (line: string) => void;
}

export interface RunBuildOutput {
  readonly build: CreateBuildResponse['build'];
  /** What the build was opened with: its commit, platform, target and place in history. */
  readonly request: CreateBuildRequest;
  readonly baselineBuildId: string | null;
  /** The baseline by number and commit; null without one, and from an older server. */
  readonly baselineBuild: CreateBuildResponse['baselineBuild'];
  readonly response: SubmitResultsResponse;
  readonly results: readonly StoryResult[];
  /** Per-state counts, as the server counted them; an older one does not send them. */
  readonly counts: SnapshotCounts;
  /** Stories left out on purpose, and why: they keep their baseline (ADR 0056). */
  readonly skipped: readonly SkippedStory[];
  /** Every hash uploaded: missing captures first, then diff images. */
  readonly uploaded: readonly string[];
}

/** Where a build goes: what decides its baseline and its check. */
export function placeOf(
  input: Pick<RunBuildInput, 'git' | 'ci' | 'target' | 'appearance' | 'platform'>,
): FindBaselineRequest {
  const { branch, prNumber } = input.ci;
  if (branch === null) {
    throw new TargusError('bad_request', 'cannot tell the branch: pass --branch');
  }
  return {
    platform: input.platform ?? 'ios',
    target: input.target ?? (input.appearance === 'dark' ? 'dark' : ''),
    branch,
    prNumber,
    mergeBaseSha: input.git.mergeBaseSha,
    ancestors: input.git.ancestors.slice(0, maxNearAncestors),
    olderAncestors: input.git.ancestors.slice(maxNearAncestors, maxAncestors),
  };
}

/**
 * The `POST /api/builds` body. Errored stories have no image, so they are not snapshots. Each
 * call takes a new idempotency key: the client resends this body as it is, so every attempt of
 * one run names the same build (ADR 0027).
 */
export function createBuildRequest(input: RunBuildInput): CreateBuildRequest {
  const parsed = CreateBuildRequest.safeParse({
    sha: input.git.sha,
    ...placeOf(input),
    trigger: input.ci.trigger,
    device: input.device,
    appearance: input.appearance,
    runtime: input.runtime ?? null,
    ciUrl: input.ciUrl ?? null,
    cliVersion: input.cliVersion ?? null,
    pixelRatio: input.pixelRatio ?? null,
    notMeasured: input.notMeasured ?? null,
    snapshots: input.report.stories.filter(isCaptured).map((story) => ({
      storyId: story.id,
      variant: story.variant,
      imageHash: story.hash,
      width: story.width,
      height: story.height,
    })),
    idempotencyKey: input.ids.next(),
    ...(input.leftOutAgainst == null ? {} : { baselineBuildId: input.leftOutAgainst }),
  });
  if (!parsed.success) {
    throw new TargusError('bad_request', `invalid build:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}

function baselineKey(storyId: string, variant: string): string {
  return `${storyId}\u0000${variant}`;
}

/** The baseline stories without a result: the ones left out on purpose, and the ones gone. */
type AbsentCounts = Pick<SnapshotCounts, 'removed' | 'skipped'>;

/** The counts as far as the capture tells them, for a server that does not send its own. */
function countStates(results: readonly StoryResult[], absent: AbsentCounts): SnapshotCounts {
  const counts = { ...emptyTally.counts };
  for (const { state } of results) counts[state] += 1;
  return { ...counts, ...absent };
}

interface Judged {
  readonly results: StoryResult[];
  readonly diffs: DiffImage[];
}

const byStory = (entries: readonly BaselineEntry[]): ReadonlyMap<string, BaselineEntry> =>
  new Map(entries.map((entry) => [baselineKey(entry.storyId, entry.variant), entry]));

/** Every image of each story, in the order given. */
function allByStory(entries: readonly BaselineEntry[]): ReadonlyMap<string, BaselineEntry[]> {
  const images = new Map<string, BaselineEntry[]>();
  for (const entry of entries) {
    const key = baselineKey(entry.storyId, entry.variant);
    images.set(key, [...(images.get(key) ?? []), entry]);
  }
  return images;
}

async function judgeAll(input: RunBuildInput, created: CreateBuildResponse): Promise<Judged> {
  const judge: StoryJudge = { ...input, maxDiffPixels: created.maxDiffPixels };
  const baselines = byStory(created.baselines);
  const approvedImages = allByStory(created.approvedImages);
  // Several at a time, since a changed story waits for the image of its baseline.
  const judged = await inParallel(input.report.stories, imageWorkers(), async (story) => {
    const key = baselineKey(story.id, story.variant);
    const baseline = baselines.get(key);
    return isCaptured(story)
      ? judgeStory(story, { baseline, approved: approvedImages.get(key) ?? [] }, judge)
      : { result: errorResult(story, baseline), diff: null };
  });
  return {
    results: judged.map(({ result }) => result),
    diffs: judged.flatMap(({ diff }) => diff ?? []),
  };
}

function absentCounts(input: RunBuildInput, baselines: readonly BaselineEntry[]): AbsentCounts {
  const keys = new Set(input.report.stories.map((story) => baselineKey(story.id, story.variant)));
  const left = new Set(input.report.skipped.map(({ storyId }) => storyId));
  const absent = baselines.filter((entry) => !keys.has(baselineKey(entry.storyId, entry.variant)));
  const skipped = absent.filter((entry) => left.has(entry.storyId)).length;
  return { removed: absent.length - skipped, skipped };
}

/**
 * Refuse a capture with no stories before a build is opened. A build that opens no story on purpose
 * is a mistake in a filter or a glob, and says nothing worth a check (ADR 0022), unless it opened
 * none because the change affects none. The server refuses a submission that names no story too.
 */
function requireStories(report: CaptureReport): void {
  if (!isEmptyCapture(report)) return;
  throw new TargusError('bad_request', emptyCaptureMessage(report));
}

/**
 * Store what the stories were bundled from, for the runs that compare with this build. Without it
 * they capture everything, which is no reason to fail this one.
 */
async function uploadModules(input: RunBuildInput, buildId: string): Promise<void> {
  const { modules = null, api, warn } = input;
  if (modules === null) return;
  try {
    if (!fitsUpload(modules)) throw new Error('it is too large');
    await api.putModules(buildId, modules);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    warn?.(`warning: the module list was not stored, so --only-changed cannot use it: ${reason}`);
  }
}

/**
 * The server half of `targus run` (plan.md section 4): refuse an empty capture, open a build,
 * judge every story against its baseline locally (ADR 0003) with the limit the server
 * returned (ADR 0028), upload missing captures and diff images, submit the results with that
 * limit, each naming the baseline it was diffed against (ADR 0032), and then send thumbnails.
 * Every effect goes through `api`, so this is tested against an in-memory fake.
 */
export async function runBuild(input: RunBuildInput): Promise<RunBuildOutput> {
  requireStories(input.report);
  const started = input.clock.now();
  const request = createBuildRequest(input);
  const created = await input.api.createBuild(request);
  await uploadModules(input, created.build.id);
  await uploadStoryDetails(input, created);
  const { results, diffs } = await judgeAll(input, created);
  const captured = input.report.stories.filter(isCaptured);
  const { api, clock, log = () => undefined, warn } = input;
  const uploaded = await uploadImages(
    { api, clock, log },
    captured,
    created.missingImageHashes,
    diffs,
  );
  const elapsedMs = input.clock.now().getTime() - started.getTime();
  const durationMs = Math.max(0, Math.round(input.report.durationMs + elapsedMs));
  const submission = withinRequest({
    results,
    skipped: [...input.report.skipped],
    durationMs,
    maxDiffPixels: created.maxDiffPixels,
    ...(input.autoAccept === true ? { autoAccept: true } : {}),
  });
  const response = await input.api.submitResults(created.build.id, submission);
  // Last, as the check does not have to wait for them: until they are there, lists show the images.
  await uploadThumbnails({ api, clock, log, warn }, captured, created.missingThumbnails);
  return {
    build: created.build,
    request,
    baselineBuildId: created.baselineBuildId,
    baselineBuild: created.baselineBuild,
    response,
    results,
    counts: response.counts ?? countStates(results, absentCounts(input, created.baselines)),
    skipped: input.report.skipped,
    uploaded,
  };
}
