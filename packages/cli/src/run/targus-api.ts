import type {
  CompleteStorybookResponse,
  CreateBuildRequest,
  CreateBuildResponse,
  CurrentProjectResponse,
  ListSnapshotsResponse,
  PublishStorybookRequest,
  PublishStorybookResponse,
  SkipReviewRequest,
  SkipReviewResponse,
  SubmitResultsRequest,
  SubmitResultsResponse,
  UploadFileResponse,
  UploadImageResponse,
} from '@targus/core';

/**
 * The targus API calls the commands make (plan.md section 5.2), authenticated by the project token. `TargusApiClient` implements it over HTTP; `createFakeTargusApi` in memory.
 */
export interface TargusApi {
  /** The token's project; a 401 means the token is wrong or revoked. Asked before capturing. */
  currentProject(): Promise<CurrentProjectResponse>;
  createBuild(request: CreateBuildRequest): Promise<CreateBuildResponse>;
  uploadImage(hash: string, png: Uint8Array): Promise<UploadImageResponse>;
  getImage(hash: string): Promise<Uint8Array>;
  submitResults(buildId: string, request: SubmitResultsRequest): Promise<SubmitResultsResponse>;
  /** Every story of a build as the server stored it, with its review. Asked for the reports. */
  listSnapshots(buildId: string): Promise<ListSnapshotsResponse>;
  /** Let the check of a commit pass without a build. */
  skipReview(request: SkipReviewRequest): Promise<SkipReviewResponse>;
  /** Open the Storybook of a commit; `not_found` when the server takes none (ADR 0052). */
  publishStorybook(request: PublishStorybookRequest): Promise<PublishStorybookResponse>;
  uploadFile(hash: string, bytes: Uint8Array): Promise<UploadFileResponse>;
  /** Show the Storybook, once every file of it is there. */
  completeStorybook(storybookId: string): Promise<CompleteStorybookResponse>;
}
