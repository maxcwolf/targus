import {
  compareSnapshot,
  createFakeIdGenerator,
  type BaselineEntry,
  type CreateBuildResponse,
  type SkipReason,
  type StoryResult,
} from '@targus/core';
import { expect } from 'vitest';

import type { StorageDeps } from '../../../src/composition.ts';
import type { Project } from '../../../src/ports/project-repository.ts';
import { createBuild, getBuild } from '../../../src/services/build.service.ts';
import type { ServiceDeps } from '../../../src/services/deps.ts';
import { submitResults } from '../../../src/services/results.service.ts';
import { approveAll, reviewSnapshots } from '../../../src/services/review.service.ts';
import { createBuildRequest, newProject, resultsRequest, sha, storyResult } from '../fixtures.ts';
import { createRecordingGitHub } from '../github-recorder.ts';
import { signInReviewer } from '../in-memory-auth.ts';
import { markUploaded } from '../in-memory-images.ts';
import { asProject, createTestDeps } from '../in-memory.ts';

// Runs a project's builds and reviews one after the other through the services, on any storage, and
// checks what each build says. The tables are the other files here.

/**
 * What a story looks like in one build: a name for the picture, such as `red`. `red~1` differs from
 * `red` by a few pixels of noise, `?red` is a capture that never held still whose still part is that
 * of `red`, and `!` failed to render.
 */
export type Look = string;

export interface Step {
  /** Names the build in the `baseline` of later steps. */
  readonly name: string;
  /** The commit, as one hex digit, and the commits it comes from: the merge base, then older ones. */
  readonly on: string;
  readonly from?: string;
  /** The pull request; a build without one is of the default branch. */
  readonly pr?: number;
  readonly target?: string;
  readonly device?: string;
  readonly stories: Readonly<Record<string, Look>>;
  readonly skipped?: Readonly<Record<string, SkipReason>>;
  /** Stories that are quarantined before this build. */
  readonly quarantine?: readonly string[];
  /** The build it is compared with, its status, its check's text, and `state review` per story. */
  readonly baseline: string | null;
  readonly status: string;
  readonly check: string;
  readonly states: Readonly<Record<string, string>>;
  /** What a reviewer then decides. */
  readonly approve?: 'all' | readonly string[];
  readonly deny?: readonly string[];
}

export interface Scenario {
  readonly name: string;
  readonly steps: readonly Step[];
}

/** The storage a scenario runs on. */
export interface ScenarioStorage {
  readonly repositories: Omit<StorageDeps, 'imageStore' | 'fileStore'>;
}

/** A sha256-like name for a picture. */
const hashOf = (look: Look): string =>
  Array.from(look, (char) => char.charCodeAt(0).toString(16))
    .join('')
    .padEnd(64, '0');

const pictureOf = (look: Look): string => look.replace('?', '').split('~')[0] ?? '';

/** How many pixels differ between two looks: a few for noise, many for another picture. */
function pixelsBetween(look: Look, baseline: Look): number {
  if (look === baseline) return 0;
  return pictureOf(look) === pictureOf(baseline) ? 5 : 5000;
}

const looks = new Map<string, Look>();

/** Measure and classify a look against an offered image, as the CLI does. */
function judge(look: Look, offered: BaselineEntry | undefined, maxDiffPixels: number) {
  const against = offered === undefined ? undefined : looks.get(offered.imageHash);
  const diffPixels = against === undefined ? null : pixelsBetween(look, against);
  const within = diffPixels !== null && diffPixels <= maxDiffPixels;
  const { state } = compareSnapshot({
    current: { imageHash: hashOf(look), unstable: look.startsWith('?') && within, error: null },
    baseline: offered ?? null,
    diffPixels,
    sizeChanged: false,
    maxDiffPixels,
    approvals: [],
  });
  const diffRatio = diffPixels === null ? null : diffPixels / (1179 * 2556);
  return { state, baselineHash: offered?.imageHash ?? null, diffPixels, diffRatio };
}

/**
 * One story's result, measured against its baseline and then the images approved in its place, the
 * last approved one first.
 */
function resultOf(storyId: string, look: Look, created: CreateBuildResponse): StoryResult {
  const { maxDiffPixels } = created;
  const isOfStory = (entry: BaselineEntry) => entry.storyId === storyId;
  const baseline = created.baselines.find(isOfStory);
  const title = `Kit/${storyId}`;
  if (look === '!') {
    const none = { imageHash: null, width: null, height: null };
    const baselineHash = baseline?.imageHash ?? null;
    return storyResult(storyId, { ...none, title, state: 'error', error: 'boom', baselineHash });
  }
  const image = { title, imageHash: hashOf(look) };
  const judged = judge(look, baseline, maxDiffPixels);
  for (const approved of created.approvedImages.filter(isOfStory).reverse()) {
    const again = judge(look, approved, maxDiffPixels);
    if (again.state === 'changed') continue;
    const measured = again.state === 'unstable' ? again : judged;
    const matchedApprovalHash = approved.imageHash;
    return storyResult(storyId, { ...image, ...measured, matchedApprovalHash });
  }
  return storyResult(storyId, { ...image, ...judged });
}

interface Run {
  readonly deps: ServiceDeps;
  readonly project: Project;
  /** What each check was last told, by its name. */
  readonly checks: Map<string, string>;
  /** Build ids by step name. */
  readonly builds: Map<string, string>;
  readonly storage: ScenarioStorage;
}

async function publish({ deps, project }: Run, step: Step): Promise<CreateBuildResponse> {
  const { stories, pr, from = '' } = step;
  const [mergeBaseSha = null, ...ancestors] = Array.from(from, sha);
  for (const look of Object.values(stories)) looks.set(hashOf(look), look);
  const line =
    pr === undefined ? {} : { branch: `feature-${pr}`, prNumber: pr, trigger: 'pr' as const };
  const created = await createBuild(
    deps,
    project,
    createBuildRequest(sha(step.on), {
      ...line,
      mergeBaseSha,
      ancestors,
      target: step.target ?? '',
      device: step.device ?? 'iPhone 17',
      snapshots: Object.entries(stories)
        .filter(([, look]) => look !== '!')
        .map(([storyId, look]) => ({
          storyId,
          variant: 'default',
          imageHash: hashOf(look),
          width: 1179,
          height: 2556,
        })),
    }),
  );
  const results = Object.entries(stories).map(([id, look]) => resultOf(id, look, created));
  await markUploaded(deps.images, project.id, results);
  const skipped = Object.entries(step.skipped ?? {}).map(([storyId, reason]) => ({
    storyId,
    reason,
  }));
  await submitResults(deps, project, created.build.id, resultsRequest(results, { skipped }));
  return created;
}

async function review({ deps }: Run, step: Step, buildId: string): Promise<void> {
  const reviewer = await signInReviewer(deps, 'octocat');
  if (step.approve === 'all') await approveAll(deps, reviewer, buildId);
  const snapshots = await deps.builds.listSnapshots(buildId);
  const decide = async (decision: 'approve' | 'deny', stories: readonly string[]) => {
    const snapshotIds = snapshots.filter((s) => stories.includes(s.storyId)).map((s) => s.id);
    if (snapshotIds.length > 0) {
      await reviewSnapshots(deps, reviewer, buildId, { decision, snapshotIds });
    }
  };
  if (step.approve !== 'all') await decide('approve', step.approve ?? []);
  await decide('deny', step.deny ?? []);
}

async function quarantine({ deps, project }: Run, stories: readonly string[]): Promise<void> {
  const { user } = await signInReviewer(deps, 'octocat');
  for (const storyId of stories) {
    const story = { platform: 'ios', storyId, variants: ['default'] } as const;
    const by = { reason: 'flaky', createdBy: user.id, createdAt: deps.clock.now() };
    await deps.quarantine.add({ projectId: project.id, ...story, ...by });
  }
}

async function runStep(run: Run, step: Step): Promise<void> {
  const { deps, project, checks, builds } = run;
  await quarantine(run, step.quarantine ?? []);
  const created = await publish(run, step);
  const buildId = created.build.id;
  builds.set(step.name, buildId);
  const target = step.target ?? '';
  const [read, snapshots] = [
    await getBuild(deps, asProject(project), buildId),
    await deps.builds.listSnapshots(buildId),
  ];

  const compared = [...builds].find(([, id]) => id === created.baselineBuildId)?.[0] ?? null;
  expect({
    step: step.name,
    baseline: compared,
    status: read.build.status,
    check: checks.get(target === '' ? 'targus/ios' : `targus/ios (${target})`),
    states: Object.fromEntries(snapshots.map((s) => [s.storyId, `${s.state} ${s.review}`])),
  }).toEqual({
    step: step.name,
    baseline: step.baseline,
    status: step.status,
    check: step.check,
    states: step.states,
  });
  // Whatever became of a story, it is still called what it was.
  expect(snapshots.map((s) => s.title)).toEqual(snapshots.map((s) => `Kit/${s.storyId}`));
  await review(run, step, buildId);
}

let installationId = 5000;

/** Run the steps of `scenario` on `storage`, as a new project named after `key`. */
export async function runScenario(
  storage: ScenarioStorage,
  scenario: Scenario,
  key: string,
): Promise<void> {
  installationId += 1;
  const checks = new Map<string, string>();
  const recording = createRecordingGitHub(['octocat']);
  const doubles = createTestDeps();
  const deps: ServiceDeps = {
    ...doubles,
    ...storage.repositories,
    ids: createFakeIdGenerator(key),
    github: {
      ...recording,
      createCheckRun: (target, name, state, url) => {
        checks.set(name, state.summary);
        return recording.createCheckRun(target, name, state, url);
      },
      updateCheckRun: (_target, name, state) => {
        checks.set(name, state.summary);
        return Promise.resolve();
      },
    },
  };
  const project = await deps.projects.create(newProject(key, { installationId }));
  recording.nameAccounts(() => project.org.githubOrg);
  const run: Run = { deps, project, checks, builds: new Map(), storage };
  for (const step of scenario.steps) {
    doubles.clock.advance(60_000);
    await runStep(run, step);
  }
}
