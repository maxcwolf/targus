import type {
  BuildStories,
  CompleteStorybookResponse,
  GetStorybookQuery,
  GetStorybookResponse,
  PublishStorybookRequest,
  PublishStorybookResponse,
  UploadFileResponse,
} from '@targus/core';

import type { Project } from '../ports/project-repository.ts';
import { getBuildStories, putBuildStories } from './build-stories.service.ts';
import type { ServiceDeps } from './deps.ts';
import { uploadFile } from './file.service.ts';
import type { Principal, Reviewer } from './principal.ts';
import {
  completeStorybook,
  getStorybook,
  publishStorybook,
  readStorybookFile,
  storybookPageOf,
} from './storybook.service.ts';

/** The use-cases of published Storybooks and story details, part of `Services`. */
export interface StorybookServices {
  uploadFile(project: Project, hash: string, bytes: Uint8Array): Promise<UploadFileResponse>;
  publishStorybook(
    project: Project,
    request: PublishStorybookRequest,
  ): Promise<PublishStorybookResponse>;
  completeStorybook(project: Project, storybookId: string): Promise<CompleteStorybookResponse>;
  getStorybook(
    reviewer: Reviewer,
    projectId: string,
    query: GetStorybookQuery,
  ): Promise<GetStorybookResponse>;
  /** Authorized by the token alone (ADR 0052). */
  readStorybookFile(token: string, path: string): Promise<ReadableStream<Uint8Array>>;
  /** The review UI page of the Storybook the token opens. */
  storybookPageOf(token: string): Promise<string>;
  putBuildStories(
    project: Project,
    buildId: string,
    stories: BuildStories,
  ): Promise<UploadFileResponse>;
  getBuildStories(principal: Principal, buildId: string): Promise<ReadableStream<Uint8Array>>;
}

export function bindStorybookServices(deps: ServiceDeps): StorybookServices {
  return {
    uploadFile: (project, hash, bytes) => uploadFile(deps, project, hash, bytes),
    publishStorybook: (project, request) => publishStorybook(deps, project, request),
    completeStorybook: (project, storybookId) => completeStorybook(deps, project, storybookId),
    getStorybook: (reviewer, projectId, query) => getStorybook(deps, reviewer, projectId, query),
    readStorybookFile: (token, path) => readStorybookFile(deps, token, path),
    storybookPageOf: (token) => storybookPageOf(deps, token),
    putBuildStories: (project, buildId, stories) =>
      putBuildStories(deps, project, buildId, stories),
    getBuildStories: (principal, buildId) => getBuildStories(deps, principal, buildId),
  };
}
