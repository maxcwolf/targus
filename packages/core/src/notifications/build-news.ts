import { buildStatusFromTally, needsReview, tallySnapshots } from '../build-status.ts';
import type { SnapshotTally } from '../build-status.ts';
import type { Build, BuildStatus } from '../contracts/build.ts';
import type { ProjectSummary } from '../contracts/project.ts';
import type { Snapshot } from '../contracts/snapshot.ts';
import {
  maxEventStories,
  type EventBuild,
  type EventStory,
  type NotificationEvent,
} from './event.ts';

// What there is to tell of a build, given what just happened to it (ADR 0063). A line of builds, its
// lane, has a state; a message is sent only when that changes.

interface Review {
  readonly kind: 'review';
  /** The login of whoever decided. */
  readonly by: string;
  readonly reason: string | null;
  /** The build's status before it. */
  readonly before: BuildStatus;
  /** The snapshots this review denied; none for an approval and for an undo. */
  readonly denied: readonly Snapshot[];
}

/**
 * What happened to a build: its results came, somebody reviewed it, its stories were counted again
 * after one was quarantined or released, or the results never came.
 */
export type BuildChange =
  | { readonly kind: 'results' }
  | Review
  | { readonly kind: 'recount' }
  | { readonly kind: 'gave_up' };

/** What a message says of its project. */
export type EventProject = Pick<ProjectSummary, 'id' | 'name' | 'repo'>;

/** A build as it now is, in its project. */
export interface NewsBuild {
  readonly project: EventProject;
  readonly build: Build;
  /** Where it is reviewed. */
  readonly url: string;
  readonly snapshots: readonly Snapshot[];
  readonly isQuarantined: (snapshot: Snapshot) => boolean;
  readonly at: Date;
}

export interface BuildNews {
  /**
   * `true`: a reviewer left changes pending, or a quarantine did. The lane then only takes note of what is left, and the
   * message that may still wait to be sent becomes this one: nothing new is said.
   */
  readonly settles: boolean;
  readonly state: 'needs_review' | 'failed' | 'passed' | 'approved' | 'denied';
  /** What the state is about: the same state about something else is news. */
  readonly about: readonly string[];
  /** The stories that need a review, or failed. */
  readonly storyIds: readonly string[];
  /** Null when the state is not worth a message. */
  readonly event: NotificationEvent | null;
}

/**
 * The builds that follow one another: of a pull request, or of a branch, by the same capture. Two
 * devices may report under one target, and the news of one must not replace that of the other.
 */
export function laneOf(
  build: Pick<Build, 'appearance' | 'branch' | 'device' | 'platform' | 'prNumber' | 'target'>,
): string {
  const { appearance, branch, device, platform, prNumber, target } = build;
  const line = prNumber === null ? ['branch', branch] : ['pr', prNumber];
  return JSON.stringify([...line, platform, target, device, appearance]);
}

function eventStory({ storyId, title, name }: Snapshot): EventStory {
  return { title: title ?? storyId, name };
}

function eventBuild(
  build: Build,
  url: string,
  { counts, pendingCount }: SnapshotTally,
  status: BuildStatus = build.status,
): EventBuild {
  const { id, number, branch, sha, prNumber, platform, target, ciUrl, baselineBuildId } = build;
  const { changed, removed, error } = counts;
  return {
    id,
    number,
    url,
    branch,
    sha,
    prNumber,
    platform,
    target,
    status,
    ciUrl,
    hasBaseline: baselineBuildId !== null,
    counts: { changed, new: counts.new, removed, error },
    pendingCount,
  };
}

/** What `fields` name of each snapshot, in an order that does not depend on theirs. */
function fingerprint(snapshots: readonly Snapshot[], fields: readonly (keyof Snapshot)[]) {
  return snapshots.map((s) => JSON.stringify(fields.map((field) => s[field]))).sort();
}

/** One story of each component, in the order they come. */
function oneOfEachComponent(snapshots: readonly Snapshot[]): EventStory[] {
  const stories = snapshots.map(eventStory).reverse();
  return [...new Map(stories.map((story) => [story.title, story])).values()].reverse();
}

/** What a state is about when it is about some stories. */
interface Subject {
  readonly about?: readonly string[];
  readonly stories?: readonly Snapshot[];
}

const tell = (
  state: BuildNews['state'],
  { about = [], stories = [] }: Subject,
  event: NotificationEvent | null,
): BuildNews => ({
  settles: false,
  state,
  about,
  storyIds: stories.map(({ storyId }) => storyId),
  event,
});

/** A build with its counts and status, folded from its snapshots. */
interface Told extends NewsBuild {
  readonly tally: SnapshotTally;
  readonly status: BuildStatus;
}

/** What every message about a build says, and the first of the `stories` it is about. */
function about(told: Told, stories: readonly EventStory[]) {
  const { id, name, repo } = told.project;
  return {
    timestamp: told.at.toISOString(),
    data: {
      project: { id, name, repo },
      build: eventBuild(told.build, told.url, told.tally, told.status),
      stories: stories.slice(0, maxEventStories),
      storyCount: stories.length,
    },
  };
}

function needsReviewNews(told: Told): BuildNews {
  const pending = told.snapshots.filter(
    (s) =>
      s.review === 'pending' &&
      (s.state === 'removed' || (needsReview(s.state) && !told.isQuarantined(s))),
  );
  const components = oneOfEachComponent(pending);
  const { timestamp, data } = about(told, components);
  const subject = {
    about: fingerprint(pending, ['storyId', 'variant', 'imageHash']),
    stories: pending,
  };
  return tell('needs_review', subject, {
    type: 'build.needs_review',
    timestamp,
    data: { ...data, storyCount: pending.length, componentCount: components.length },
  });
}

function failedNews(told: Told): BuildNews {
  const failed = told.snapshots.filter((s) => s.state === 'error' && !told.isQuarantined(s));
  const { timestamp, data } = about(told, failed.map(eventStory));
  const subject = { about: fingerprint(failed, ['storyId', 'variant']), stories: failed };
  return tell('failed', subject, {
    type: 'build.failed',
    timestamp,
    data: { ...data, outcome: 'stories_failed' },
  });
}

function unfinishedNews(told: Told): BuildNews {
  const { timestamp, data } = about(told, []);
  return tell(
    'failed',
    { about: ['unfinished'] },
    {
      type: 'build.failed',
      timestamp,
      data: { ...data, outcome: 'unfinished' },
    },
  );
}

function reviewedNews(
  told: Told,
  outcome: 'approved' | 'denied',
  { by, reason, denied }: Pick<Review, 'by' | 'reason' | 'denied'>,
): BuildNews {
  const { timestamp, data } = about(told, denied.map(eventStory));
  return tell(
    outcome,
    {},
    {
      type: 'build.reviewed',
      timestamp,
      data: { ...data, outcome, by, reason },
    },
  );
}

function newsOfResults(told: Told): BuildNews | null {
  if (told.status === 'pending') return needsReviewNews(told);
  if (told.status === 'failed') return failedNews(told);
  // Only a review denies, so this is an old answer to a request that came again.
  if (told.status === 'denied') return null;
  return tell('passed', {}, null);
}

/**
 * A denial that was taken back, of a build with others. The state is the one it has, so this is only
 * for a message that was not sent yet, which must not name what nobody denies any more.
 */
function stillDeniedNews(told: Told, { by }: Review): BuildNews {
  const denied = told.snapshots.filter(({ review }) => review === 'denied');
  const last = denied.at(-1)?.reviewedBy ?? by;
  return reviewedNews(told, 'denied', { by: last, reason: null, denied });
}

function newsOfReview(told: Told, review: Review): BuildNews | null {
  if (told.status === 'pending') return { ...needsReviewNews(told), settles: true };
  if (told.status === 'failed') return null;
  // A build that stays denied, or approved, is not told again: the link shows every decision.
  if (told.status === review.before) {
    const takesBack = told.status === 'denied' && review.denied.length === 0;
    return takesBack ? stillDeniedNews(told, review) : null;
  }
  // `passed` counts as approved: confirming removals can leave nothing else to review.
  return reviewedNews(told, told.status === 'denied' ? 'denied' : 'approved', review);
}

/**
 * Somebody quarantined or released a story, which is no news by itself. But a message that still waits
 * must not ask for a review nobody has to make any more.
 */
function newsOfRecount(told: Told): BuildNews | null {
  if (told.status === 'pending') return { ...needsReviewNews(told), settles: true };
  if (told.status === 'failed' || told.status === 'denied') return null;
  return tell('passed', {}, null);
}

/**
 * What to remember and to say of a build after `change`, or null for nothing. A run of only the
 * stories somebody asked for (`--filter`, `--limit`) is not news: they are trying something out.
 */
export function buildNews(of: NewsBuild, change: BuildChange): BuildNews | null {
  if (of.snapshots.some((snapshot) => snapshot.skipReason === 'filter')) return null;
  const tally = tallySnapshots(of.snapshots, of.isQuarantined);
  if (change.kind === 'gave_up') return unfinishedNews({ ...of, tally, status: 'failed' });
  const told = { ...of, tally, status: buildStatusFromTally(tally).status };
  if (change.kind === 'recount') return newsOfRecount(told);
  return change.kind === 'review' ? newsOfReview(told, change) : newsOfResults(told);
}

/**
 * Whether people who follow a whole commit know `news` of one of its builds from the others. Every
 * device and platform captures the same stories, so they mostly find the same changes. `earlier` is
 * what there was to tell of the builds that came before it.
 */
export function isKnownFrom(news: BuildNews, earlier: readonly (BuildNews | null)[]): boolean {
  const alike = earlier.filter((other) => other?.state === news.state);
  const known = new Set(alike.flatMap((other) => other?.storyIds ?? []));
  return news.storyIds.length > 0 && news.storyIds.every((storyId) => known.has(storyId));
}

/** The message about a comment somebody wrote on a snapshot. */
export function commentNews(
  { project, build, url, at }: Pick<NewsBuild, 'project' | 'build' | 'url' | 'at'>,
  tally: SnapshotTally,
  snapshot: Snapshot,
  comment: { readonly url: string; readonly author: string; readonly body: string },
): NotificationEvent {
  const { id, name, repo } = project;
  return {
    type: 'comment.added',
    timestamp: at.toISOString(),
    data: {
      project: { id, name, repo },
      build: eventBuild(build, url, tally),
      stories: [eventStory(snapshot)],
      storyCount: 1,
      comment,
    },
  };
}
