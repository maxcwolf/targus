import {
  holdsBack,
  storyFlakiness,
  type ListQuarantineResponse,
  type QuarantinedStory,
  type QuarantineRequest,
  type QuarantineResponse,
  type StoryFlakiness,
} from '@targus/core';

import type { BuildRecord, StoryHistoryRecord } from '../ports/build-repository.ts';
import { newerOnLine } from '../ports/newer-on-line.ts';
import type {
  ListedQuarantine,
  QuarantineRecord,
  QuarantineRef,
} from '../ports/quarantine-repository.ts';
import { requireSnapshotAccess, type SnapshotAccess } from './access.service.ts';
import { maxDiffPixelsOf, withSummary } from './build.service.ts';
import type { AnnounceDeps } from './announce.ts';
import { bestEffort, syncCheckRun } from './check-run.ts';
import type { ServiceDeps } from './deps.ts';
import { lineOf } from './history.service.ts';
import type { Reviewer } from './principal.ts';
import { requireProject } from './project-access.service.ts';
import { recount } from './recount.ts';

type QuarantineDeps = AnnounceDeps & Pick<ServiceDeps, 'github' | 'memberships' | 'projects'>;

/** In how many of the platform's last builds the ones a story holds back are looked for. */
const maxSearchedBuilds = 100;

/** How many of them are counted again, as many as a review is passed on to (later-builds.ts). */
const maxOtherBuilds = 5;

/** How many builds back a story is looked at to say how steady it is. */
const recentBuilds = 50;

/**
 * The builds whose check the story decides, or would without its quarantine, the newest first. Not one
 * that a newer build has replaced: whether the story is steady again shows in the newer one.
 */
function heldBackBy(captures: readonly StoryHistoryRecord[]): BuildRecord[] {
  const builds = captures.map(({ build }) => build);
  const held = captures.filter(({ snapshot }) => holdsBack(snapshot)).map(({ build }) => build);
  const current = held.filter((build) => newerOnLine(builds, build) === undefined);
  return [...new Map(current.map((build) => [build.id, build])).values()];
}

/**
 * Count the build of the snapshot again, and the other builds the story holds back, and send their
 * checks. Best effort but for the first one: a build this does not reach, or that a newer one has
 * replaced, is counted again when somebody opens it (`recountIfWrong`).
 */
async function applyTo(
  deps: QuarantineDeps,
  { snapshot, build, project }: SnapshotAccess,
  variants: readonly string[],
): Promise<BuildRecord> {
  const story = { platform: build.platform, storyId: snapshot.storyId, variants };
  const event = 'quarantine_not_applied';
  const read = () => deps.builds.listRecentCaptures(project.id, story, maxSearchedBuilds);
  const captures = (await bestEffort(deps, event, read)) ?? [];
  const recent = captures.map((capture) => capture.build);
  const changed: BuildRecord[] = [];
  if (newerOnLine(recent, build) === undefined) changed.push(await recount(deps, project, build));
  const [counted = build] = changed;
  const others = heldBackBy(captures).filter(({ id }) => id !== build.id);
  for (const other of others.slice(0, maxOtherBuilds)) {
    const after = await bestEffort(deps, event, () => recount(deps, project, other));
    if (after !== null) changed.push(after);
  }
  await Promise.all(changed.map((each) => syncCheckRun(deps, project, each)));
  return counted;
}

/** The variants of the snapshot's story that are quarantined. */
async function quarantinedVariants(
  deps: QuarantineDeps,
  { snapshot, build }: SnapshotAccess,
): Promise<QuarantineRecord[]> {
  const stories = await deps.quarantine.listForPlatform(build.projectId, build.platform);
  return stories.filter(({ storyId }) => storyId === snapshot.storyId);
}

const refOf = ({ platform, storyId, quarantine }: QuarantineRecord): QuarantineRef => ({
  platform,
  storyId,
  createdAt: new Date(quarantine.at),
});

/** The quarantine the snapshot's own variant is in, and every variant in it. */
function quarantineIn(stories: readonly QuarantineRecord[], { snapshot }: SnapshotAccess) {
  const own = stories.find(({ variant }) => variant === snapshot.variant);
  const together = stories.filter(({ quarantine }) => quarantine.at === own?.quarantine.at);
  const variants = own === undefined ? [snapshot.variant] : together.map(({ variant }) => variant);
  return { own, variants };
}

/** The variants of the story the build has, but those that are quarantined already. */
async function variantsInBuild(
  deps: QuarantineDeps,
  { snapshot, build }: SnapshotAccess,
  quarantined: readonly QuarantineRecord[],
): Promise<string[]> {
  const taken = new Set(quarantined.map(({ variant }) => variant));
  return (await deps.builds.listSnapshots(build.id))
    .filter(({ storyId, state }) => storyId === snapshot.storyId && state !== 'removed')
    .map(({ variant }) => variant)
    .filter((variant) => variant !== snapshot.variant && !taken.has(variant));
}

/**
 * `PUT /api/snapshots/:id/quarantine`: from now on the story of the snapshot does not hold a check
 * back, in any build of its platform (ADR 0061). Everybody who may review may do it. Whoever
 * quarantined it can so change the reason; it stays when somebody else asks for a quarantine too.
 */
export async function quarantineStory(
  deps: QuarantineDeps,
  reviewer: Reviewer,
  snapshotId: string,
  { reason, allVariants }: QuarantineRequest,
): Promise<QuarantineResponse> {
  const access = await requireSnapshotAccess(deps, reviewer, snapshotId);
  const { snapshot, build, project } = access;
  const before = await quarantinedVariants(deps, access);
  const { own } = quarantineIn(before, access);
  if (own === undefined) {
    const others = allVariants ? await variantsInBuild(deps, access, before) : [];
    await deps.quarantine.add({
      projectId: project.id,
      platform: build.platform,
      storyId: snapshot.storyId,
      variants: [snapshot.variant, ...others],
      reason,
      createdBy: reviewer.user.id,
      createdAt: deps.clock.now(),
    });
  } else if (own.quarantine.by.login === reviewer.user.login) {
    await deps.quarantine.setReason(project.id, refOf(own), reason);
  }
  const after = quarantineIn(await quarantinedVariants(deps, access), access);
  const counted = await applyTo(deps, access, after.variants);
  const quarantine = after.own?.quarantine ?? null;
  return { ...withSummary(counted), quarantine, variants: after.variants };
}

/**
 * `DELETE /api/snapshots/:id/quarantine`: the story decides checks again, as they stand now, in every
 * variant that was quarantined with the snapshot's.
 */
export async function releaseStory(
  deps: QuarantineDeps,
  reviewer: Reviewer,
  snapshotId: string,
): Promise<QuarantineResponse> {
  const access = await requireSnapshotAccess(deps, reviewer, snapshotId);
  const { own, variants } = quarantineIn(await quarantinedVariants(deps, access), access);
  if (own !== undefined) await deps.quarantine.remove(access.project.id, refOf(own));
  // Also when it was released before: that request may have died before it counted the builds.
  const counted = await applyTo(deps, access, variants);
  return { ...withSummary(counted), quarantine: null, variants };
}

/** The variants that were quarantined together as one story, which last gave trouble when one did. */
function toStories(listed: readonly ListedQuarantine[]): QuarantinedStory[] {
  const stories = new Map<string, QuarantinedStory>();
  for (const { variant, ...story } of listed) {
    const key = JSON.stringify([story.platform, story.storyId, story.quarantine.at]);
    const known = stories.get(key);
    const isNewer = known === undefined || story.latest.build.number > known.latest.build.number;
    const variants = [...(known?.variants ?? []), variant];
    stories.set(key, { ...(isNewer ? story : known), variants });
  }
  return [...stories.values()];
}

/** `GET /api/projects/:id/quarantine`. */
export async function listQuarantine(
  deps: QuarantineDeps,
  reviewer: Reviewer,
  projectId: string,
): Promise<ListQuarantineResponse> {
  const project = await requireProject(deps, reviewer, projectId);
  return { stories: toStories(await deps.quarantine.listForProject(project.id)) };
}

/** `GET /api/snapshots/:id/flakiness`: how steady the story of the snapshot was lately. */
export async function getFlakiness(
  deps: QuarantineDeps,
  reviewer: Reviewer,
  snapshotId: string,
): Promise<StoryFlakiness> {
  const { snapshot, build, project } = await requireSnapshotAccess(deps, reviewer, snapshotId);
  const { storyId, variant } = snapshot;
  const story = { platform: build.platform, storyId, variants: [variant] };
  const recent = await deps.builds.listRecentCaptures(project.id, story, recentBuilds);
  const captures = recent.map((record) => ({
    branch: JSON.stringify(record.build.prNumber ?? record.build.branch),
    line: lineOf(record.build),
    snapshot: record.snapshot,
  }));
  return storyFlakiness(captures.reverse(), maxDiffPixelsOf(deps, project));
}
