import {
  checkRunName,
  defaultMaxDiffPixels,
  PublishStorybookRequest,
  SubmitResultsRequest,
  TargusError,
  thumbnailSize,
  type BuildStories,
  type CreateBuildRequest,
  type CreateBuildResponse,
  type CurrentProjectResponse,
  type FindBaselineRequest,
  type FindBaselineResponse,
  type SkipReviewRequest,
  type SkipReviewResponse,
  type Snapshot,
  type SubmitResultsResponse,
} from '@targus/core';

import { sha256Hex } from '../capture/png.ts';
import type { TargusApi } from './targus-api.ts';

export type FakeApiCall =
  | { readonly method: 'currentProject' }
  | { readonly method: 'findBaseline'; readonly request: FindBaselineRequest }
  | { readonly method: 'getModules'; readonly buildId: string }
  | { readonly method: 'putModules'; readonly buildId: string; readonly modules: Uint8Array }
  | { readonly method: 'getBuildStories'; readonly buildId: string }
  | {
      readonly method: 'putBuildStories';
      readonly buildId: string;
      readonly stories: BuildStories;
    }
  | { readonly method: 'createBuild'; readonly request: CreateBuildRequest }
  | { readonly method: 'uploadImage'; readonly hash: string }
  | { readonly method: 'uploadThumbnail'; readonly hash: string }
  | { readonly method: 'getImage'; readonly hash: string }
  | { readonly method: 'listSnapshots'; readonly buildId: string }
  | { readonly method: 'skipReview'; readonly request: SkipReviewRequest }
  | { readonly method: 'publishStorybook'; readonly request: PublishStorybookRequest }
  | { readonly method: 'uploadFile'; readonly hash: string }
  | { readonly method: 'completeStorybook'; readonly storybookId: string }
  | {
      readonly method: 'submitResults';
      readonly buildId: string;
      readonly request: SubmitResultsRequest;
    };

export interface FakeTargusApi extends TargusApi {
  readonly calls: FakeApiCall[];
  /** Every image the fake server holds, by hash. */
  readonly images: Map<string, Uint8Array>;
  /** Every thumbnail it was sent, by the hash of the image. */
  readonly thumbnails: Map<string, Uint8Array>;
  /** Calls of one method, in order. */
  callsOf<M extends FakeApiCall['method']>(method: M): Extract<FakeApiCall, { method: M }>[];
}

export interface FakeTargusApiOptions {
  /**
   * Accepted baseline PNG per story id, or `id@mode` for a mode's variant; the fake stores them
   * and serves them from `getImage`.
   */
  readonly baselines?: Readonly<Record<string, Uint8Array>>;
  /** The approved PNG per story that differs from its baseline, keyed and served as `baselines`. */
  readonly approvedImages?: Readonly<Record<string, Uint8Array>>;
  /** Extra images the server already has. */
  readonly stored?: readonly Uint8Array[];
  readonly checkRunId?: number | null;
  /** What `currentProject` rejects with, as the server would for a bad token; resolves if unset. */
  readonly currentProjectError?: Error;
  /** The project's default branch; `main` if unset. */
  readonly defaultBranch?: string;
  /** The commit of the baseline build; one of `ancestors` or another. Default: the merge base. */
  readonly baselineSha?: string;
  /**
   * What `findBaseline` answers, or the error it rejects with; null, for no baseline, if unset, and
   * `old` for a server that does not have the route.
   */
  readonly baseline?: FindBaselineResponse['baseline'] | 'old' | Error;
  /** What `getModules` answers, or the error it rejects with; `not_found` if unset. */
  readonly modules?: Uint8Array | Error;
  /** What `putModules` rejects with; it stores the list if unset. */
  readonly putModulesError?: Error;
  /** What `getBuildStories` answers, or the error it rejects with; `not_found` if unset. */
  readonly buildStories?: BuildStories | Error;
  /** What `putBuildStories` rejects with; it stores the document if unset. */
  readonly putBuildStoriesError?: Error;
  /** What each `uploadThumbnail` rejects with; it stores the thumbnail if unset. */
  readonly uploadThumbnailError?: Error;
  /** What `listSnapshots` answers; nothing if unset. */
  readonly snapshots?: readonly Snapshot[];
  /** Why `skipReview` posts no check; it posts one if unset. */
  readonly notPosted?: SkipReviewResponse['notPosted'];
  /** Hashes of the files the project sent before. */
  readonly sentFiles?: readonly string[];
  /** What `publishStorybook` rejects with, as a server without the feature would. */
  readonly publishStorybookError?: Error;
  /** What each `uploadFile` rejects with. */
  readonly uploadFileError?: Error;
  /** The limit the fake server returns with a new build. Default: core's default. */
  readonly maxDiffPixels?: number;
}

/** The project the fake answers `currentProject` with. */
export const fakeProject: CurrentProjectResponse['project'] = {
  id: 'project-1',
  orgId: 'org-1',
  githubOrg: 'example-org',
  repo: 'example-org/example-app',
  name: 'example-app',
  defaultBranch: 'main',
};

function submitResponse(
  buildId: string,
  request: SubmitResultsRequest,
  checkRunId: number | null,
): SubmitResultsResponse {
  const pendingCount =
    request.autoAccept === true
      ? []
      : request.results.filter((r) => r.state === 'changed' || r.state === 'new');
  const errorCount = request.results.filter((r) => r.state === 'error').length;
  const pending = pendingCount.length;
  return {
    build: { id: buildId, number: 1 },
    summary: {
      status: errorCount > 0 ? 'failed' : pending > 0 ? 'pending' : 'passed',
      conclusion: errorCount > 0 ? 'failure' : pending > 0 ? null : 'success',
      pendingCount: pending,
      deniedCount: 0,
      errorCount,
    },
    reviewUrl: `https://targus.test/builds/${buildId}`,
    checkRun: checkRunId === null ? null : { id: checkRunId },
    checkRunMissing: checkRunId === null ? 'no_installation' : null,
  };
}

/** `currentProject`: `fakeProject`, or a rejection as for a bad token. */
function currentProject({
  currentProjectError,
  defaultBranch = fakeProject.defaultBranch,
}: FakeTargusApiOptions): Promise<CurrentProjectResponse> {
  return currentProjectError === undefined
    ? Promise.resolve({ project: { ...fakeProject, defaultBranch } })
    : Promise.reject(currentProjectError);
}

/** The calls that only answer what the options say. */
function answers(
  options: FakeTargusApiOptions,
  calls: FakeApiCall[],
): Pick<TargusApi, 'currentProject' | 'listSnapshots' | 'skipReview'> {
  return {
    currentProject: () => {
      calls.push({ method: 'currentProject' });
      return currentProject(options);
    },
    listSnapshots: (buildId) => {
      calls.push({ method: 'listSnapshots', buildId });
      return Promise.resolve({ snapshots: [...(options.snapshots ?? [])] });
    },
    skipReview: (request) => {
      calls.push({ method: 'skipReview', request });
      const notPosted = options.notPosted ?? null;
      return Promise.resolve({ check: checkRunName(request), notPosted });
    },
  };
}

/** The calls about module lists (ADR 0064). */
function moduleCalls(
  options: FakeTargusApiOptions,
  calls: FakeApiCall[],
): Pick<TargusApi, 'findBaseline' | 'getModules' | 'putModules'> {
  const notFound = new TargusError('not_found', 'Not found');
  return {
    findBaseline: (request) => {
      calls.push({ method: 'findBaseline', request });
      const { baseline = null } = options;
      if (baseline instanceof Error) return Promise.reject(baseline);
      return baseline === 'old' ? Promise.reject(notFound) : Promise.resolve({ baseline });
    },
    getModules: (buildId) => {
      calls.push({ method: 'getModules', buildId });
      const { modules = notFound } = options;
      return modules instanceof Error ? Promise.reject(modules) : Promise.resolve(modules);
    },
    putModules: (buildId, modules) => {
      calls.push({ method: 'putModules', buildId, modules });
      const { putModulesError: error } = options;
      return error === undefined ? Promise.resolve() : Promise.reject(error);
    },
  };
}

/** The calls about the details of the stories. */
function detailsCalls(
  { buildStories, putBuildStoriesError }: FakeTargusApiOptions,
  calls: FakeApiCall[],
): Pick<TargusApi, 'getBuildStories' | 'putBuildStories'> {
  return {
    getBuildStories: (buildId) => {
      calls.push({ method: 'getBuildStories', buildId });
      const answer = buildStories ?? new TargusError('not_found', 'Not found');
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
    putBuildStories: (buildId, stories) => {
      calls.push({ method: 'putBuildStories', buildId, stories });
      return putBuildStoriesError === undefined
        ? Promise.resolve()
        : Promise.reject(putBuildStoriesError);
    },
  };
}

/** Thumbnails: only of an image that the fake server holds, as on the real one. */
function thumbnailCalls(
  { uploadThumbnailError: error }: FakeTargusApiOptions,
  calls: FakeApiCall[],
  images: ReadonlyMap<string, Uint8Array>,
): Pick<FakeTargusApi, 'thumbnails' | 'uploadThumbnail'> {
  const thumbnails = new Map<string, Uint8Array>();
  return {
    thumbnails,
    uploadThumbnail: (hash, png) => {
      calls.push({ method: 'uploadThumbnail', hash });
      if (error !== undefined) return Promise.reject(error);
      if (!images.has(hash)) {
        return Promise.reject(new TargusError('not_found', `no image ${hash}`));
      }
      thumbnails.set(hash, png);
      return Promise.resolve({ hash: sha256Hex(png), stored: true });
    },
  };
}

/** Publishing a Storybook: only a complete one has a page, as on the real server. */
function storybookCalls(
  { sentFiles = [], publishStorybookError, uploadFileError }: FakeTargusApiOptions,
  calls: FakeApiCall[],
): Pick<TargusApi, 'publishStorybook' | 'uploadFile' | 'completeStorybook'> {
  const sent = new Set(sentFiles);
  let expected: string[] = [];
  return {
    publishStorybook: (request) => {
      calls.push({ method: 'publishStorybook', request });
      if (publishStorybookError !== undefined) return Promise.reject(publishStorybookError);
      const { files } = PublishStorybookRequest.parse(request);
      expected = [...new Set(files.map((file) => file.hash))];
      return Promise.resolve({
        storybook: { id: 'storybook-1', status: 'uploading' },
        missingFileHashes: expected.filter((hash) => !sent.has(hash)),
      });
    },
    uploadFile: (hash, bytes) => {
      calls.push({ method: 'uploadFile', hash });
      if (uploadFileError !== undefined) return Promise.reject(uploadFileError);
      if (sha256Hex(bytes) !== hash) {
        return Promise.reject(new TargusError('bad_request', 'body does not match the hash'));
      }
      sent.add(hash);
      return Promise.resolve({ hash, stored: true });
    },
    completeStorybook: (storybookId) => {
      calls.push({ method: 'completeStorybook', storybookId });
      if (expected.some((hash) => !sent.has(hash))) {
        return Promise.reject(new TargusError('bad_request', 'files have not been uploaded'));
      }
      const url = 'https://targus.test/projects/project-1/library?view=interactive';
      return Promise.resolve({ storybook: { id: storybookId, status: 'ready' }, url });
    },
  };
}

/** The baseline build by number and commit, as the server names it. */
function baselineBuild(options: FakeTargusApiOptions, request: CreateBuildRequest) {
  const sha = options.baselineSha ?? request.mergeBaseSha;
  return options.baselines === undefined || sha === null ? null : { number: 12, sha };
}

/** What the CLI has to send: images the fake does not hold, and thumbnails, of which it has none. */
function missingOf({ snapshots }: CreateBuildRequest, images: ReadonlyMap<string, Uint8Array>) {
  const byHash = new Map(snapshots.map((snapshot) => [snapshot.imageHash, snapshot]));
  const large = [...byHash.values()].filter((capture) => thumbnailSize(capture) !== null);
  return {
    missingImageHashes: [...byHash.keys()].filter((hash) => !images.has(hash)),
    missingThumbnails: large.map((capture) => capture.imageHash),
  };
}

/** Entries for images keyed `id` or `id@mode`, which are stored. */
function seedImages(pngs: Readonly<Record<string, Uint8Array>>, images: Map<string, Uint8Array>) {
  return Object.entries(pngs).map(([key, png]) => {
    const imageHash = sha256Hex(png);
    images.set(imageHash, png);
    const [storyId = key, variant = 'default'] = key.split('@');
    return { storyId, variant, imageHash };
  });
}

/**
 * An in-memory targus API: it serves the given baselines, reports every snapshot hash it does
 * not hold as missing, stores uploads, checks submitted results against the contract, and
 * records every call.
 */
export function createFakeTargusApi(options: FakeTargusApiOptions = {}): FakeTargusApi {
  const calls: FakeApiCall[] = [];
  const images = new Map<string, Uint8Array>();
  const baselines = seedImages(options.baselines ?? {}, images);
  const approvedImages = seedImages(options.approvedImages ?? {}, images);
  for (const png of options.stored ?? []) images.set(sha256Hex(png), png);
  const thumbnails = thumbnailCalls(options, calls, images);
  const checkRunId = options.checkRunId === undefined ? 1 : options.checkRunId;

  return {
    calls,
    images,
    callsOf: <M extends FakeApiCall['method']>(method: M) =>
      calls.filter((call): call is Extract<FakeApiCall, { method: M }> => call.method === method),
    ...answers(options, calls),
    ...moduleCalls(options, calls),
    ...detailsCalls(options, calls),
    ...storybookCalls(options, calls),
    ...thumbnails,
    createBuild: (request): Promise<CreateBuildResponse> => {
      calls.push({ method: 'createBuild', request });
      return Promise.resolve({
        build: { id: 'build-1', number: 1 },
        baselineBuildId: baselines.length > 0 ? 'build-0' : null,
        baselineBuild: baselineBuild(options, request),
        baselines,
        approvedImages,
        ...missingOf(request, images),
        maxDiffPixels: options.maxDiffPixels ?? defaultMaxDiffPixels,
      });
    },
    uploadImage: (hash, png) => {
      calls.push({ method: 'uploadImage', hash });
      const stored = !images.has(hash);
      images.set(hash, png);
      return Promise.resolve({ hash, stored });
    },
    getImage: (hash) => {
      calls.push({ method: 'getImage', hash });
      const png = images.get(hash);
      if (png === undefined)
        return Promise.reject(new TargusError('not_found', `no image ${hash}`));
      return Promise.resolve(png);
    },
    submitResults: (buildId, request) => {
      calls.push({ method: 'submitResults', buildId, request });
      // The real server validates the body against the contract, so the fake does too.
      SubmitResultsRequest.parse(request);
      return Promise.resolve(submitResponse(buildId, request, checkRunId));
    },
  };
}
