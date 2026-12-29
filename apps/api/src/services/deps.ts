import type { Clock, GitHubClient, IdGenerator, ImageStore } from '@targus/core';

import type { GitHubOAuth } from '../adapters/github-oauth.adapter.ts';
import type { Tokens } from '../adapters/token.adapter.ts';
import type { ApiConfig } from '../config.ts';
import type { ServiceLog } from '../logging/request-log.ts';
import type { ApprovalRepository } from '../ports/approval-repository.ts';
import type { ApiBuildRepository } from '../ports/build-repository.ts';
import type { CommentRepository } from '../ports/comment-repository.ts';
import type { FileRepository } from '../ports/file-repository.ts';
import type { FileStore } from '../ports/file-store.ts';
import type { ImageRepository } from '../ports/image-repository.ts';
import type { MembershipRepository } from '../ports/membership-repository.ts';
import type { ProjectRepository } from '../ports/project-repository.ts';
import type { ProjectTokenRepository } from '../ports/project-token-repository.ts';
import type { QuarantineRepository } from '../ports/quarantine-repository.ts';
import type { SessionRepository } from '../ports/session-repository.ts';
import type { StorybookRepository } from '../ports/storybook-repository.ts';
import type { UserRepository } from '../ports/user-repository.ts';
import type { NotificationRepository } from '../ports/notification-repository.ts';
import type { WebhookRepository } from '../ports/webhook-repository.ts';
import type { WebhookSender } from '../ports/webhook-sender.ts';

/** Everything a use-case may touch, as ports. `composition.ts` wires the real adapters. */
export interface ServiceDeps {
  readonly config: ApiConfig;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly tokens: Tokens;
  readonly projects: ProjectRepository;
  readonly projectTokens: ProjectTokenRepository;
  readonly builds: ApiBuildRepository;
  readonly approvals: ApprovalRepository;
  readonly comments: CommentRepository;
  readonly quarantine: QuarantineRepository;
  readonly webhooks: WebhookRepository;
  readonly notifications: NotificationRepository;
  readonly webhookSender: WebhookSender;
  readonly images: ImageRepository;
  readonly imageStore: ImageStore;
  readonly files: FileRepository;
  readonly fileStore: FileStore;
  readonly storybooks: StorybookRepository;
  readonly users: UserRepository;
  readonly sessions: SessionRepository;
  readonly memberships: MembershipRepository;
  /** `NoopGitHubClient` when the GitHub App is not configured. */
  readonly github: GitHubClient;
  /** Null when GitHub login is not configured; `GET /api/auth/github` then answers 501. */
  readonly oauth: GitHubOAuth | null;
  /**
   * Send the messages of the project that are due, once the request has been answered (ADR 0063).
   * Naming a project more than once sends them once.
   */
  readonly deliverSoon: (projectId: string) => void;
  /**
   * Run `work` without holding back the answer, and keep the host alive until it is done. The request's
   * log line may be written by then, so the work must leave a trace of its own when it fails, as a
   * check that stays due does (ADR 0059).
   */
  readonly defer: (work: () => Promise<void>) => void;
  /** The request's log line, for what a use-case noticed but did not fail on (ADR 0020). */
  readonly log: ServiceLog;
}
