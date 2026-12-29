import type {
  ApproveAllResponse,
  CreateBuildRequest,
  CreateBuildResponse,
  CurrentProjectResponse,
  GetBuildResponse,
  GetLibraryQuery,
  GetLibraryResponse,
  GetStoryHistoryQuery,
  GetStoryHistoryResponse,
  HealthResponse,
  ListBranchesResponse,
  ListBuildsQuery,
  ListBuildsResponse,
  ListSnapshotsResponse,
  ReviewDecision,
  ReviewSnapshotResponse,
  ReviewSnapshotsRequest,
  ReviewSnapshotsResponse,
  SkipReviewRequest,
  SkipReviewResponse,
  SubmitResultsRequest,
  SubmitResultsResponse,
  UploadImageResponse,
  FeatureFlags,
  FeatureName,
  FindBaselineRequest,
  FindBaselineResponse,
} from '@targus/core';

import type { Project } from '../ports/project-repository.ts';
import {
  authenticateAdmin,
  authenticateProjectToken,
  authenticateSession,
} from './auth.service.ts';
import { findBaseline } from './baseline.service.ts';
import { createBuild, getBuild, listBranches, listBuilds, listSnapshots } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import { getHealth } from './health.service.ts';
import { getStoryHistory } from './history.service.ts';
import { getImage, uploadImage } from './image.service.ts';
import { getLibrary } from './library.service.ts';
import {
  beginLogin,
  completeLogin,
  cookieSettings,
  logout,
  type CookieSettings,
  type LoginCallback,
  type LoginRedirect,
  type NewLogin,
} from './login.service.ts';
import { bindCommentServices, type CommentServices } from './comment-services.ts';
import { featureFlags, requireFeature } from './feature.service.ts';
import { bindNotificationServices, type NotificationServices } from './notification-services.ts';
import { assertSameOrigin, type RequestOrigin } from './origin.service.ts';
import type { Principal, Reviewer } from './principal.ts';
import { currentProject } from './project.service.ts';
import { bindProjectAdmin, type ProjectAdminServices } from './project-admin.ts';
import { bindQuarantineServices, type QuarantineServices } from './quarantine-services.ts';
import { submitResults } from './results.service.ts';
import { approveAll, reviewSnapshot, reviewSnapshots } from './review.service.ts';
import { skipReview } from './skip.service.ts';
import { bindStorybookServices, type StorybookServices } from './storybook-services.ts';
import { getThumbnail, uploadThumbnail, type ShownImage } from './thumbnail.service.ts';

/** The use-cases with their dependencies bound: what routes and middleware call. */
export interface Services
  extends
    ProjectAdminServices,
    StorybookServices,
    CommentServices,
    QuarantineServices,
    NotificationServices {
  getHealth(): HealthResponse;
  /** Which features are on (ADR 0048). */
  featureFlags(): FeatureFlags;
  /** Throws `not_found` when the feature is off. */
  requireFeature(feature: FeatureName): void;
  authenticateAdmin(token: string | null): Promise<void>;
  authenticateProjectToken(token: string | null): Promise<Project>;
  authenticateSession(sessionId: string | null): Promise<Reviewer>;
  /** Throws `forbidden` for a cookie-authenticated write from another origin (ADR 0015). */
  assertSameOrigin(request: RequestOrigin): void;
  /** How to sign cookies; null when `SESSION_SECRET` is not set. */
  cookieSettings(): CookieSettings | null;
  beginLogin(returnTo: string | undefined): LoginRedirect;
  completeLogin(callback: LoginCallback): Promise<NewLogin>;
  logout(sessionId: string): Promise<void>;
  /** The project a token authenticated, as the CLI checks it before capturing. */
  currentProject(project: Project): CurrentProjectResponse;
  listBuilds(
    reviewer: Reviewer,
    projectId: string,
    query?: ListBuildsQuery,
  ): Promise<ListBuildsResponse>;
  listBranches(reviewer: Reviewer, projectId: string): Promise<ListBranchesResponse>;
  getLibrary(
    reviewer: Reviewer,
    projectId: string,
    query?: GetLibraryQuery,
  ): Promise<GetLibraryResponse>;
  getStoryHistory(
    reviewer: Reviewer,
    projectId: string,
    query: GetStoryHistoryQuery,
  ): Promise<GetStoryHistoryResponse>;
  findBaseline(project: Project, request: FindBaselineRequest): Promise<FindBaselineResponse>;
  createBuild(project: Project, request: CreateBuildRequest): Promise<CreateBuildResponse>;
  getBuild(principal: Principal, buildId: string): Promise<GetBuildResponse>;
  listSnapshots(principal: Principal, buildId: string): Promise<ListSnapshotsResponse>;
  submitResults(
    project: Project,
    buildId: string,
    request: SubmitResultsRequest,
  ): Promise<SubmitResultsResponse>;
  skipReview(project: Project, request: SkipReviewRequest): Promise<SkipReviewResponse>;
  reviewSnapshot(
    reviewer: Reviewer,
    snapshotId: string,
    decision: ReviewDecision,
    reason?: string,
  ): Promise<ReviewSnapshotResponse>;
  reviewSnapshots(
    reviewer: Reviewer,
    buildId: string,
    request: ReviewSnapshotsRequest,
  ): Promise<ReviewSnapshotsResponse>;
  approveAll(reviewer: Reviewer, buildId: string): Promise<ApproveAllResponse>;
  uploadImage(project: Project, hash: string, bytes: Uint8Array): Promise<UploadImageResponse>;
  getImage(principal: Principal, hash: string): Promise<ReadableStream<Uint8Array>>;
  /** `hash` is of the image it is the thumbnail of. */
  uploadThumbnail(project: Project, hash: string, bytes: Uint8Array): Promise<UploadImageResponse>;
  getThumbnail(reviewer: Reviewer, projectId: string, hash: string): Promise<ShownImage>;
}

export function bindServices(deps: ServiceDeps): Services {
  return {
    ...bindProjectAdmin(deps),
    ...bindStorybookServices(deps),
    ...bindCommentServices(deps),
    ...bindNotificationServices(deps),
    ...bindQuarantineServices(deps),
    getHealth: () => getHealth(deps.config),
    featureFlags: () => featureFlags(deps),
    requireFeature: (feature) => {
      requireFeature(deps, feature);
    },
    authenticateAdmin: (token) => authenticateAdmin(deps, token),
    authenticateProjectToken: (token) => authenticateProjectToken(deps, token),
    authenticateSession: (sessionId) => authenticateSession(deps, sessionId),
    assertSameOrigin: (request) => {
      assertSameOrigin(deps, request);
    },
    cookieSettings: () => cookieSettings(deps),
    beginLogin: (returnTo) => beginLogin(deps, returnTo),
    completeLogin: (callback) => completeLogin(deps, callback),
    logout: (sessionId) => logout(deps, sessionId),
    currentProject: (project) => currentProject(project),
    listBuilds: (reviewer, projectId, query) => listBuilds(deps, reviewer, projectId, query),
    listBranches: (reviewer, projectId) => listBranches(deps, reviewer, projectId),
    getLibrary: (reviewer, projectId, query) => getLibrary(deps, reviewer, projectId, query),
    getStoryHistory: (reviewer, projectId, query) =>
      getStoryHistory(deps, reviewer, projectId, query),
    findBaseline: (project, request) => findBaseline(deps, project, request),
    createBuild: (project, request) => createBuild(deps, project, request),
    getBuild: (principal, buildId) => getBuild(deps, principal, buildId),
    listSnapshots: (principal, buildId) => listSnapshots(deps, principal, buildId),
    submitResults: (project, buildId, request) => submitResults(deps, project, buildId, request),
    reviewSnapshot: (reviewer, snapshotId, decision, reason) =>
      reviewSnapshot(deps, reviewer, snapshotId, decision, reason),
    skipReview: (project, request) => skipReview(deps, project, request),
    reviewSnapshots: (reviewer, buildId, request) =>
      reviewSnapshots(deps, reviewer, buildId, request),
    approveAll: (reviewer, buildId) => approveAll(deps, reviewer, buildId),
    uploadImage: (project, hash, bytes) => uploadImage(deps, project, hash, bytes),
    getImage: (principal, hash) => getImage(deps, principal, hash),
    uploadThumbnail: (project, hash, bytes) => uploadThumbnail(deps, project, hash, bytes),
    getThumbnail: (reviewer, projectId, hash) => getThumbnail(deps, reviewer, projectId, hash),
  };
}

export type { Project } from '../ports/project-repository.ts';
export type { CookieSettings } from './login.service.ts';
export { returnWithProblem, sessionLifetimeSeconds, type SignInProblem } from './login.service.ts';
export type { Principal, Reviewer } from './principal.ts';
export type { ShownImage } from './thumbnail.service.ts';
