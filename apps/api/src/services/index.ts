import type {
  ApproveAllResponse,
  CreateBuildRequest,
  CreateInstallationProjectRequest,
  CreateBuildResponse,
  CreateProjectRequest,
  CreateProjectResponse,
  CurrentProjectResponse,
  GetBuildResponse,
  GetLibraryQuery,
  GetLibraryResponse,
  GetStoryHistoryQuery,
  GetStoryHistoryResponse,
  HealthResponse,
  ListBuildsQuery,
  ListBuildsResponse,
  ListInstallationReposResponse,
  ListInstallationsResponse,
  ListProjectsResponse,
  ListSnapshotsResponse,
  ReviewDecision,
  ReviewSnapshotResponse,
  ReviewSnapshotsRequest,
  ReviewSnapshotsResponse,
  SubmitResultsRequest,
  SubmitResultsResponse,
  UploadImageResponse,
  FeatureFlags,
  FeatureName,
} from '@targus/core';

import type { Project } from '../ports/project-repository.ts';
import {
  authenticateAdmin,
  authenticateProjectToken,
  authenticateSession,
} from './auth.service.ts';
import { createBuild, getBuild, listBuilds, listSnapshots } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import { getHealth } from './health.service.ts';
import { getStoryHistory } from './history.service.ts';
import { getImage, uploadImage } from './image.service.ts';
import {
  createInstallationProject,
  listInstallationRepos,
  listInstallations,
} from './installation.service.ts';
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
import { featureFlags, requireFeature } from './feature.service.ts';
import { assertSameOrigin, type RequestOrigin } from './origin.service.ts';
import type { Principal, Reviewer } from './principal.ts';
import { createProject, currentProject, listProjects } from './project.service.ts';
import { submitResults } from './results.service.ts';
import { approveAll, reviewSnapshot, reviewSnapshots } from './review.service.ts';
import { bindStorybookServices, type StorybookServices } from './storybook-services.ts';

/** The use-cases with their dependencies bound: what routes and middleware call. */
export interface Services extends StorybookServices {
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
  createProject(request: CreateProjectRequest): Promise<CreateProjectResponse>;
  listProjects(reviewer: Reviewer): Promise<ListProjectsResponse>;
  listInstallations(reviewer: Reviewer): Promise<ListInstallationsResponse>;
  listInstallationRepos(
    reviewer: Reviewer,
    installationId: number,
  ): Promise<ListInstallationReposResponse>;
  createInstallationProject(
    reviewer: Reviewer,
    installationId: number,
    request: CreateInstallationProjectRequest,
  ): Promise<CreateProjectResponse>;
  /** The project a token authenticated, as the CLI checks it before capturing. */
  currentProject(project: Project): CurrentProjectResponse;
  listBuilds(
    reviewer: Reviewer,
    projectId: string,
    query?: ListBuildsQuery,
  ): Promise<ListBuildsResponse>;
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
  createBuild(project: Project, request: CreateBuildRequest): Promise<CreateBuildResponse>;
  getBuild(principal: Principal, buildId: string): Promise<GetBuildResponse>;
  listSnapshots(principal: Principal, buildId: string): Promise<ListSnapshotsResponse>;
  submitResults(
    project: Project,
    buildId: string,
    request: SubmitResultsRequest,
  ): Promise<SubmitResultsResponse>;
  reviewSnapshot(
    reviewer: Reviewer,
    snapshotId: string,
    decision: ReviewDecision,
  ): Promise<ReviewSnapshotResponse>;
  reviewSnapshots(
    reviewer: Reviewer,
    buildId: string,
    request: ReviewSnapshotsRequest,
  ): Promise<ReviewSnapshotsResponse>;
  approveAll(reviewer: Reviewer, buildId: string): Promise<ApproveAllResponse>;
  uploadImage(project: Project, hash: string, bytes: Uint8Array): Promise<UploadImageResponse>;
  getImage(principal: Principal, hash: string): Promise<Uint8Array>;
}

export function bindServices(deps: ServiceDeps): Services {
  return {
    ...bindStorybookServices(deps),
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
    createProject: (request) => createProject(deps, request),
    listProjects: (reviewer) => listProjects(deps, reviewer),
    listInstallations: (reviewer) => listInstallations(deps, reviewer),
    listInstallationRepos: (reviewer, installationId) =>
      listInstallationRepos(deps, reviewer, installationId),
    createInstallationProject: (reviewer, installationId, request) =>
      createInstallationProject(deps, reviewer, installationId, request),
    currentProject: (project) => currentProject(project),
    listBuilds: (reviewer, projectId, query) => listBuilds(deps, reviewer, projectId, query),
    getLibrary: (reviewer, projectId, query) => getLibrary(deps, reviewer, projectId, query),
    getStoryHistory: (reviewer, projectId, query) =>
      getStoryHistory(deps, reviewer, projectId, query),
    createBuild: (project, request) => createBuild(deps, project, request),
    getBuild: (principal, buildId) => getBuild(deps, principal, buildId),
    listSnapshots: (principal, buildId) => listSnapshots(deps, principal, buildId),
    submitResults: (project, buildId, request) => submitResults(deps, project, buildId, request),
    reviewSnapshot: (reviewer, snapshotId, decision) =>
      reviewSnapshot(deps, reviewer, snapshotId, decision),
    reviewSnapshots: (reviewer, buildId, request) =>
      reviewSnapshots(deps, reviewer, buildId, request),
    approveAll: (reviewer, buildId) => approveAll(deps, reviewer, buildId),
    uploadImage: (project, hash, bytes) => uploadImage(deps, project, hash, bytes),
    getImage: (principal, hash) => getImage(deps, principal, hash),
  };
}

export type { Project } from '../ports/project-repository.ts';
export type { CookieSettings } from './login.service.ts';
export { sessionLifetimeSeconds } from './login.service.ts';
export type { Principal, Reviewer } from './principal.ts';
