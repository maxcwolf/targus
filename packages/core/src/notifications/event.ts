import { z } from 'zod';

import { BuildStatus, BuildTarget, Platform } from '../contracts/build.ts';

// What targus tells a webhook: the body of a `generic` one as it is, and what a Slack message is
// written from. Receivers depend on it, so a field is added but never renamed or removed.

/** The events a webhook may ask for, in the order the settings list them. */
export const webhookEventNames = [
  'build.needs_review',
  'build.failed',
  'build.reviewed',
  'comment.added',
] as const;

export const WebhookEventName = z.enum(webhookEventNames);
export type WebhookEventName = z.infer<typeof WebhookEventName>;

/** The most stories one event names; `storyCount` says how many there are. */
export const maxEventStories = 3;

const count = z.number().int().nonnegative();

const EventProject = z.object({ id: z.string(), name: z.string(), repo: z.string() });

/** A story by Storybook's component title and story name; the name is null when nobody knows it. */
const EventStory = z.object({ title: z.string(), name: z.string().nullable() });
export type EventStory = z.infer<typeof EventStory>;

const EventBuild = z.object({
  id: z.string(),
  number: z.number().int().positive(),
  /** Where the build is reviewed. */
  url: z.string(),
  branch: z.string(),
  sha: z.string(),
  prNumber: z.number().int().positive().nullable(),
  platform: Platform,
  target: BuildTarget,
  status: BuildStatus,
  ciUrl: z.string().nullable(),
  /** False when there was nothing to compare with, so that every story is new. */
  hasBaseline: z.boolean(),
  counts: z.object({ changed: count, new: count, removed: count, error: count }),
  /** Changes that wait for a reviewer. */
  pendingCount: count,
});
export type EventBuild = z.infer<typeof EventBuild>;

const about = {
  project: EventProject,
  build: EventBuild,
  /** The first of the stories the event is about, at most `maxEventStories`. */
  stories: z.array(EventStory).max(maxEventStories),
  storyCount: count,
};

/** One message, as it is signed and sent. */
export const NotificationEvent = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('build.needs_review'),
    timestamp: z.iso.datetime(),
    /** `stories` has one of each of the first components; `componentCount` counts those. */
    data: z.object({ ...about, componentCount: count }),
  }),
  z.object({
    type: z.literal('build.failed'),
    timestamp: z.iso.datetime(),
    /** Stories failed to render, or the results never came. */
    data: z.object({ ...about, outcome: z.enum(['stories_failed', 'unfinished']) }),
  }),
  z.object({
    type: z.literal('build.reviewed'),
    timestamp: z.iso.datetime(),
    /** The last change was approved, or the first one denied; `stories` are the denied ones. */
    data: z.object({
      ...about,
      outcome: z.enum(['approved', 'denied']),
      by: z.string(),
      reason: z.string().nullable(),
    }),
  }),
  z.object({
    type: z.literal('comment.added'),
    timestamp: z.iso.datetime(),
    data: z.object({
      ...about,
      comment: z.object({ url: z.string(), author: z.string(), body: z.string() }),
    }),
  }),
  z.object({
    type: z.literal('webhook.test'),
    timestamp: z.iso.datetime(),
    /** The events the webhook asks for. */
    data: z.object({ project: EventProject, events: z.array(WebhookEventName) }),
  }),
]);
export type NotificationEvent = z.infer<typeof NotificationEvent>;

/** What each event is called in the settings and in the test message. */
export const webhookEventLabels: Readonly<Record<WebhookEventName, string>> = {
  'build.needs_review': 'Needs review',
  'build.failed': 'Failed',
  'build.reviewed': 'Approved or denied',
  'comment.added': 'Comments',
};
