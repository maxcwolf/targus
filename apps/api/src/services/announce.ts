import {
  buildNews,
  commentNews,
  laneOf,
  type BuildChange,
  type BuildNews,
  type WebhookKind,
} from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { BuildRecord, SnapshotRecord } from '../ports/build-repository.ts';
import type { SubjectState } from '../ports/notification-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import { bestEffort, reviewUrlOf } from './check-run.ts';
import type { Committed } from './commit-decision.ts';
import type { ServiceDeps } from './deps.ts';
import { isIn, quarantineOf } from './quarantine.ts';
import { slackNews } from './slack-news.ts';

// Remembering what there is to tell of a build (ADR 0063), in the request that changed it. It is
// written before GitHub is told of the check, which can take seconds, and sent after the answer
// (deliver-notifications.ts). Best effort: the change itself is stored, and must not fail for it.

/** What announcing a build needs. */
export type AnnounceDeps = Pick<
  ServiceDeps,
  | 'builds'
  | 'clock'
  | 'config'
  | 'deliverSoon'
  | 'ids'
  | 'log'
  | 'notifications'
  | 'quarantine'
  | 'webhooks'
>;

/** A build's snapshots, and its review version when they were read. */
interface AtVersion {
  readonly version: number;
  readonly snapshots: readonly SnapshotRecord[];
}

/** The subject of the comment on a pull request. */
export const pullRequestSubject = (prNumber: number): string => `pr:${String(prNumber)}`;

export const prNumberOf = (subject: string): number => Number(subject.slice('pr:'.length));

interface Channel {
  readonly id: string;
  readonly kind: WebhookKind;
}

/** Whether targus keeps a comment on the pull request of `build`. */
function hasComment(project: Project, build: BuildRecord): boolean {
  return project.prComments && project.org.installationId !== null && build.prNumber !== null;
}

/** The state to remember. What it is about can be long, so only its hash is kept. */
async function stateOf({ state, about }: BuildNews): Promise<string> {
  return about.length === 0 ? state : `${state}:${await sha256Hex(JSON.stringify(about))}`;
}

async function subjectOf(
  build: BuildRecord,
  buildVersion: number,
  news: BuildNews,
): Promise<SubjectState> {
  return {
    projectId: build.projectId,
    subject: laneOf(build),
    buildNumber: build.number,
    buildVersion,
    state: await stateOf(news),
    event: news.event,
  };
}

async function recordForWebhooks(
  deps: AnnounceDeps,
  project: Project,
  build: BuildRecord,
  change: BuildChange,
  read: () => Promise<AtVersion>,
): Promise<boolean> {
  const channels = await deps.webhooks.listChannels(project.id);
  if (channels.length === 0) return false;
  const [{ version, snapshots }, quarantined] = await Promise.all([
    read(),
    quarantineOf(deps, build),
  ]);
  const at = deps.clock.now();
  const isQuarantined = isIn(quarantined);
  const url = reviewUrlOf(deps, build.id);
  const news = buildNews({ project, build, url, snapshots, isQuarantined, at }, change);
  if (news === null) return false;
  if (news.settles) {
    await deps.notifications.settle(await subjectOf(build, version, news), at);
    return true;
  }
  const tell = async (told: BuildNews, to: readonly Channel[]) => {
    const subject = await subjectOf(build, version, told);
    await deps.notifications.record(subject, rowsFor(deps, to), at);
  };
  const servers = channels.filter(({ kind }) => kind === 'generic');
  const slack = channels.filter(({ kind }) => kind === 'slack');
  if (servers.length > 0) await tell(news, servers);
  if (slack.length > 0) await tell(await slackNews(deps, project, build, news), slack);
  return true;
}

const rowsFor = (deps: Pick<ServiceDeps, 'ids'>, channels: readonly Channel[]) =>
  channels.map(({ id: channel }) => ({ id: deps.ids.next(), channel }));

async function touchComment(
  deps: AnnounceDeps,
  project: Project,
  build: BuildRecord,
): Promise<boolean> {
  if (!hasComment(project, build) || build.prNumber === null) return false;
  const subject = pullRequestSubject(build.prNumber);
  const row = { id: deps.ids.next(), projectId: project.id, subject };
  await deps.notifications.touchPullRequest(row, deps.clock.now());
  return true;
}

/** Whether one of `writes` left something to send, which is then sent once the request is over. */
async function record(
  deps: AnnounceDeps,
  project: Project,
  writes: readonly (() => Promise<boolean>)[],
): Promise<void> {
  const recorded = await Promise.all(
    writes.map((write) => bestEffort(deps, 'notification_record_failed', write)),
  );
  if (recorded.includes(true)) deps.deliverSoon(project.id);
}

/**
 * Tell of a build whose results came, or came again. They count as version 0 even when somebody has
 * reviewed the build since: that review may not have been recorded yet, and must not look like old news then.
 */
export async function announceResults(
  deps: AnnounceDeps,
  project: Project,
  build: BuildRecord,
): Promise<void> {
  const read = async () => ({ version: 0, snapshots: await deps.builds.listSnapshots(build.id) });
  await record(deps, project, [
    () => recordForWebhooks(deps, project, build, { kind: 'results' }, read),
    () => touchComment(deps, project, build),
  ]);
}

/**
 * Tell of a build somebody reviewed. `by` is the login of whoever did, also when the review reached the
 * build from another one. The comment only says the build's status, so it waits for that to change.
 */
export async function announceReview(
  deps: AnnounceDeps,
  project: Project,
  { build, before, decided, version, snapshots }: Committed,
  { by, reason = null }: { readonly by: string; readonly reason?: string | null },
): Promise<void> {
  const denied = decided.filter(({ review }) => review === 'denied');
  const change = { kind: 'review', by, reason, before, denied } as const;
  const read = () => Promise.resolve({ version, snapshots });
  await record(deps, project, [
    () => recordForWebhooks(deps, project, build, change, read),
    ...(build.status === before ? [] : [() => touchComment(deps, project, build)]),
  ]);
}

/**
 * Bring what is told of a build up to date after one of its stories was quarantined or released: the
 * comment, and a message that still waits to be sent.
 */
export async function announceRecount(
  deps: AnnounceDeps,
  project: Project,
  { build, version, snapshots }: Committed,
): Promise<void> {
  const read = () => Promise.resolve({ version, snapshots });
  await record(deps, project, [
    () => recordForWebhooks(deps, project, build, { kind: 'recount' }, read),
    () => touchComment(deps, project, build),
  ]);
}

/** Tell of a build whose results never came. Results that come after all are news again. */
export async function announceUnfinished(
  deps: AnnounceDeps,
  project: Project,
  build: BuildRecord,
): Promise<void> {
  const read = () => Promise.resolve({ version: -1, snapshots: [] });
  await record(deps, project, [
    () => recordForWebhooks(deps, project, build, { kind: 'gave_up' }, read),
    () => touchComment(deps, project, build),
  ]);
}

/** The snapshot with its comments shown, as the web app reads its address (snapshot/search.ts). */
const commentUrl = (buildUrl: string, { id }: SnapshotRecord): string =>
  `${buildUrl}/snapshots/${encodeURIComponent(id)}?comments=open`;

/** Tell of a comment, or a reply, that somebody wrote on a snapshot. */
export async function announceComment(
  deps: AnnounceDeps,
  project: Project,
  { build, snapshot }: { readonly build: BuildRecord; readonly snapshot: SnapshotRecord },
  comment: { readonly id: string; readonly author: string; readonly body: string },
): Promise<void> {
  const write = async () => {
    const channels = await deps.webhooks.listChannels(project.id);
    if (channels.length === 0) return false;
    const at = deps.clock.now();
    const url = reviewUrlOf(deps, build.id);
    const { author, body } = comment;
    const written = { url: commentUrl(url, snapshot), author, body };
    const news: SubjectState = {
      projectId: project.id,
      subject: JSON.stringify(['comment', comment.id]),
      buildNumber: build.number,
      buildVersion: 0,
      state: 'comment',
      event: commentNews({ project, build, url, at }, build.tally, snapshot, written),
    };
    await deps.notifications.record(news, rowsFor(deps, channels), at);
    return true;
  };
  await record(deps, project, [write]);
}
