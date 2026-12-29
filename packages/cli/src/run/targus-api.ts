import type {
  BuildStories,
  CompleteStorybookResponse,
  CreateBuildRequest,
  CreateBuildResponse,
  CurrentProjectResponse,
  FindBaselineRequest,
  FindBaselineResponse,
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
  /** The baseline such a build would get; `not_found` from a server before ADR 0064. */
  findBaseline(request: FindBaselineRequest): Promise<FindBaselineResponse>;
  /** What the stories of a build were bundled from, gzipped; `not_found` when it is not kept. */
  getModules(buildId: string): Promise<Uint8Array>;
  putModules(buildId: string, modules: Uint8Array): Promise<void>;
  /** What a build knows of its stories; `not_found` when it has nothing. */
  getBuildStories(buildId: string): Promise<BuildStories>;
  putBuildStories(buildId: string, stories: BuildStories): Promise<void>;
  createBuild(request: CreateBuildRequest): Promise<CreateBuildResponse>;
  uploadImage(hash: string, png: Uint8Array): Promise<UploadImageResponse>;
  /** `hash` is of the image, uploaded before, that `png` is a small version of. */
  uploadThumbnail(hash: string, png: Uint8Array): Promise<UploadImageResponse>;
  getImage(hash: string): Promise<Uint8Array>;
  submitResults(buildId: string, request: SubmitResultsRequest): Promise<SubmitResultsResponse>;
  /** Every story of a build as the server stored it, with its review. Asked for the reports. */
  listSnapshots(buildId: string): Promise<ListSnapshotsResponse>;
  /** Let the check of a commit without a build pass, or fail with the `outcome` `failed`. */
  skipReview(request: SkipReviewRequest): Promise<SkipReviewResponse>;
  /** Open the Storybook of a commit; `not_found` when the server takes none (ADR 0052). */
  publishStorybook(request: PublishStorybookRequest): Promise<PublishStorybookResponse>;
  uploadFile(hash: string, bytes: Uint8Array): Promise<UploadFileResponse>;
  /** Show the Storybook, once every file of it is there. */
  completeStorybook(storybookId: string): Promise<CompleteStorybookResponse>;
}
