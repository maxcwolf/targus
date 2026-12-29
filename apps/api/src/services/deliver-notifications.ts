import {
  checkRunName,
  commentMarker,
  mayPassLater,
  pullRequestComment,
  sumTallies,
  type CommentedTarget,
} from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import { failureReason } from '../logging/request-log.ts';
import {
  maxAttempts,
  pullRequestChannel,
  type DueNotification,
  type Finished,
} from '../ports/notification-repository.ts';
import type { BuildRecord } from '../ports/build-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { WebhookRecord } from '../ports/webhook-repository.ts';
import { prNumberOf } from './announce.ts';
import { bestEffort, reviewUrlOf } from './check-run.ts';
import { buildToOpen } from './check-state.ts';
import type { ServiceDeps } from './deps.ts';
import { sendToWebhook } from './webhook-message.ts';

// Sending what `announce.ts` left to send (ADR 0063): after the request that did, and from time to
// time for what could not be sent then. Whoever sends a message has taken it on for a minute; one
// that dies in between leaves it to the next. So a message is sent at least once.

export type DeliverDeps = Pick<
  ServiceDeps,
  | 'builds'
  | 'clock'
  | 'config'
  | 'github'
  | 'log'
  | 'notifications'
  | 'projects'
  | 'webhooks'
  | 'webhookSender'
>;

const minute = 60_000;

/** Longer than a Worker may go on after its answer, so nobody else sends the same meanwhile. */
const leaseMs = minute;

/** How long to wait after each failed attempt. */
const retryDelaysMs = [minute, 10 * minute, 60 * minute, 180 * minute];

/** Each message costs several queries, and a Worker may make only so many. */
const messagesPerRound = 10;

/** How often one request looks for more, which there is when the build changed while it sent. */
const maxRounds = 3;
const maxDurationMs = 15_000;

/** After so long without news of a branch or pull request, telling its next news twice is no harm. */
const rememberedForMs = 90 * 24 * 60 * minute;

/** What sending a message came to. */
type Outcome = Pick<Finished, 'comment'> & { readonly retry: boolean };

const done: Outcome = { retry: false };

/** What the messages of one project share, read once per round. */
interface ProjectChannels {
  readonly project: Project;
  readonly webhooks: readonly WebhookRecord[];
}

async function readChannels(deps: DeliverDeps, projectId: string): Promise<ProjectChannels | null> {
  const project = await deps.projects.findById(projectId);
  return project === null ? null : { project, webhooks: await deps.webhooks.list(projectId) };
}

/** Send to a webhook, unless it is gone or does not ask for such an event (any more). */
async function deliverToWebhook(
  deps: DeliverDeps,
  { webhooks }: ProjectChannels,
  { id, rev, channel, event }: DueNotification,
): Promise<Outcome> {
  const webhook = webhooks.find((candidate) => candidate.id === channel);
  if (webhook === undefined || event === null) return done;
  if (!webhook.events.some((wanted) => wanted === event.type)) return done;
  // The same id on every attempt, so that a receiver can tell a repeat.
  const code = await sendToWebhook(deps, webhook, `msg_${id}_${String(rev)}`, event);
  await deps.webhooks.noteDelivery(webhook.id, code ?? 'ok', deps.clock.now());
  return { retry: code !== null && mayPassLater(code) };
}

/** Whether GitHub may take the comment later: it was away or busy, and did not refuse. */
function isPassing(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error)) return true;
  return error.status === 429 || Number(error.status) >= 500;
}

/** The builds of each platform and target, as one row of the comment: all their devices together. */
function commentedTargets(
  deps: Pick<ServiceDeps, 'config'>,
  builds: readonly BuildRecord[],
): CommentedTarget[] {
  const names = new Set(builds.map(checkRunName));
  return [...names].flatMap((name) => {
    const devices = builds.filter((build) => checkRunName(build) === name);
    const build = buildToOpen(devices);
    if (build === undefined) return [];
    return {
      build,
      url: reviewUrlOf(deps, build.id),
      tally: sumTallies(devices.map(({ tally }) => tally)),
      unfinished: devices.some(({ abandonedAt }) => abandonedAt !== null),
      hasBaseline: devices.some(({ baselineBuildId }) => baselineBuildId !== null),
    };
  });
}

/** Bring the comment on a pull request up to date with its newest builds. */
async function deliverComment(
  deps: DeliverDeps,
  { project }: ProjectChannels,
  { subject, state, remoteId }: DueNotification,
): Promise<Outcome> {
  const { installationId } = project.org;
  if (!project.prComments || installationId === null) return done;
  const prNumber = prNumberOf(subject);
  const builds = await deps.builds.listNewestOnLine(project.id, { prNumber });
  const comment = pullRequestComment(project, commentedTargets(deps, builds));
  if (comment === null || (remoteId === null && !comment.isWorthWriting)) return done;
  const digest = await sha256Hex(comment.body);
  if (digest === state) return done;
  try {
    const target = { installationId, repo: project.repo };
    const { id } = await deps.github.putPullRequestComment(target, prNumber, {
      id: remoteId,
      marker: commentMarker(project.id),
      body: comment.body,
    });
    // The no-op client of a server without a GitHub App answers 0.
    return id === 0 ? done : { retry: false, comment: { state: digest, remoteId: id } };
  } catch (error) {
    deps.log.warn('pull_request_comment_failed', {
      projectId: project.id,
      prNumber,
      reason: failureReason(error),
    });
    return { retry: isPassing(error) };
  }
}

async function deliver(
  deps: DeliverDeps,
  channels: Promise<ProjectChannels | null>,
  message: DueNotification,
): Promise<void> {
  const found = await channels;
  const send = message.channel === pullRequestChannel ? deliverComment : deliverToWebhook;
  // The project may have been deleted since.
  const { retry, comment } = found === null ? done : await send(deps, found, message);
  const delay =
    retry && message.attempts < maxAttempts ? retryDelaysMs[message.attempts - 1] : null;
  await deps.notifications.finish({
    id: message.id,
    rev: message.rev,
    retryAt: delay == null ? null : new Date(deps.clock.now().getTime() + delay),
    ...(comment && { comment }),
  });
}

/** Send what is due now, at most `messagesPerRound` messages. Answers how many that were. */
async function deliverRound(deps: DeliverDeps, projectId?: string): Promise<number> {
  const at = deps.clock.now();
  const due = await deps.notifications.claimDue({
    ...(projectId !== undefined && { projectId }),
    at,
    until: new Date(at.getTime() + leaseMs),
    limit: messagesPerRound,
  });
  const ids = [...new Set(due.map((message) => message.projectId))];
  const channels = new Map(ids.map((id) => [id, readChannels(deps, id)]));
  await Promise.all(
    due.map((message) =>
      // What cannot even be finished stays taken on, and is tried again when that has run out.
      bestEffort(deps, 'notification_delivery_failed', () =>
        deliver(deps, channels.get(message.projectId) ?? Promise.resolve(null), message),
      ),
    ),
  );
  return due.length;
}

/** For a timer: send the messages of every project that could not be sent before. */
export function deliverDueNotifications(deps: DeliverDeps): Promise<number> {
  return deliverRound(deps);
}

/**
 * After a request: send the messages of its project, and those that become due meanwhile. Answers how
 * many that were.
 */
export async function deliverProjectNotifications(
  deps: DeliverDeps,
  projectId: string,
): Promise<number> {
  let sent = 0;
  const startedAt = deps.clock.now().getTime();
  for (let round = 0; round < maxRounds; round += 1) {
    if (deps.clock.now().getTime() - startedAt > maxDurationMs) break;
    const messages = await deliverRound(deps, projectId);
    if (messages === 0) break;
    sent += messages;
  }
  return sent;
}

/** For a timer, once a day: forget what was told long ago. Answers how many messages that were. */
export function forgetOldNotifications(
  deps: Pick<ServiceDeps, 'clock' | 'notifications'>,
): Promise<number> {
  return deps.notifications.prune(new Date(deps.clock.now().getTime() - rememberedForMs));
}
