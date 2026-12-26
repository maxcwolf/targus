import { NotificationEvent } from '@targus/core';

/** The channel of the comment on a pull request; every other channel is a webhook's id. */
export const pullRequestChannel = 'pr';

/** How often a message is tried, the first time included. */
export const maxAttempts = 5;

/** The state of a subject after a build changed, and what there is to say of it. */
export interface SubjectState {
  readonly projectId: string;
  readonly subject: string;
  readonly buildNumber: number;
  /** The build's `review_version`: 0 for its results, -1 for a run that never finished. */
  readonly buildVersion: number;
  readonly state: string;
  /** Null when there is nothing to say. */
  readonly event: NotificationEvent | null;
}

/** A message somebody has just taken on to send. */
export interface DueNotification {
  readonly id: string;
  readonly projectId: string;
  readonly subject: string;
  readonly channel: string;
  readonly state: string;
  /** Null for the comment on a pull request, and for a message nobody can read any more. */
  readonly event: NotificationEvent | null;
  readonly remoteId: number | null;
  readonly rev: number;
  /** How often it was tried, this time included. */
  readonly attempts: number;
}

export interface ClaimRequest {
  /** Only this project's messages; every project's when absent. */
  readonly projectId?: string;
  readonly at: Date;
  /** Until when nobody else takes them on. */
  readonly until: Date;
  readonly limit: number;
}

/** How sending a message ended. */
export interface Finished {
  readonly id: string;
  /** The message that was sent. A newer one stays due. */
  readonly rev: number;
  /** When to try again; null when it was sent, or never will be. */
  readonly retryAt: Date | null;
  /** The comment on the pull request as it now is. */
  readonly comment?: { readonly state: string; readonly remoteId: number };
}

/**
 * `notifications`: what each channel was last told of a subject, and what it is still to be told
 * (ADR 0063). A row is its own queue entry, so a message that was not sent yet is replaced when the
 * subject changes, and one that says the same again is never sent.
 */
export interface NotificationRepository {
  /**
   * Give `subject` the state `news` on each channel, unless the row there is of a later build or a
   * later version of this one. When that is a new state its message is due now; when it is the
   * state the row has, only the message is brought up to date, for a retry. An `approved` that was
   * not sent yet stays when the news is `passed`: the later build passes because of it.
   */
  record(
    news: SubjectState,
    rows: readonly { readonly id: string; readonly channel: string }[],
    at: Date,
  ): Promise<void>;
  /**
   * A reviewer left changes pending: on every webhook of the subject that waits for a review, or that
   * has not been told of the last state, the state becomes `news`. Nothing becomes due by it.
   */
  settle(news: SubjectState, at: Date): Promise<void>;
  /** The comment on a pull request is to be written again, now. */
  touchPullRequest(
    row: { readonly id: string; readonly projectId: string; readonly subject: string },
    at: Date,
  ): Promise<void>;
  /**
   * Take on the messages that are due, those due the longest first. Nobody else gets them before
   * `until`, and none is handed out more than `maxAttempts` times, even if whoever takes it dies.
   */
  claimDue(request: ClaimRequest): Promise<DueNotification[]>;
  finish(finished: Finished): Promise<void>;
  /** Forget what has not changed since `before`. Answers how many rows that were. */
  prune(before: Date): Promise<number>;
}

/** A stored event, or null for none and for one an older server wrote that no longer reads. */
export function parseNotificationEvent(text: string | null): NotificationEvent | null {
  return text === null ? null : (NotificationEvent.safeParse(JSON.parse(text)).data ?? null);
}
