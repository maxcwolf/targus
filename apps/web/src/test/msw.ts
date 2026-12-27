import {
  type Build,
  CreateInstallationProjectRequest,
  buildStatusFromTally,
  defaultFeatureFlags,
  type FeatureFlags,
  type BuildWithSummary,
  type GetLibraryResponse,
  type GetStorybookResponse,
  type InstallationRepo,
  type ListInstallationsResponse,
  isReviewable,
  isSetAside,
  type ListQuarantineResponse,
  ReviewRequest,
  ReviewSnapshotsRequest,
  type Snapshot,
  type StoryFlakiness,
  tallySnapshots,
} from '@targus/core/browser';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

import { comment, commentHandlers, resetComments, storeThread } from './comments-api.ts';
import {
  initialLibrary,
  initialSnapshots,
  mainBuild,
  prBuild,
  project,
  publishedIndex,
  reviewer,
} from './fixtures.ts';

/** An in-memory API: handlers read and write it, `resetApiState` runs after every test. */
interface ApiState {
  signedIn: boolean;
  builds: Build[];
  snapshots: Snapshot[];
  library: GetLibraryResponse;
  /** What `?platform=` answers, by platform; a platform not listed gets `library`. */
  libraryByPlatform: Partial<Record<string, GetLibraryResponse>>;
  /** What the library answers to one exact query, such as `branch=next`, before the two above. */
  libraryByQuery: Partial<Record<string, GetLibraryResponse>>;
  /** The query of every request for the library. */
  libraryQueries: string[];
  /** The published Storybook, while `publishedStorybook` is on; null when there is none. */
  storybook: GetStorybookResponse['storybook'];
  /** The query of every request for it. */
  storybookQueries: string[];
  /** What `GET /api/me` says is on; the defaults unless a test changes it. */
  features: FeatureFlags;
  /** `GET /api/installations`. */
  installations: ListInstallationsResponse;
  /** The repositories installation 7 sees; any other installation is a 404. */
  installationRepos: InstallationRepo[];
  /** Whether the unfiltered list says that there are more. */
  installationReposTruncated: boolean;
  /** `METHOD /path` of every mutating request, for assertions. */
  calls: string[];
  /** Snapshots another reviewer denies while an approve-all runs, so it skips them. */
  deniedDuringApproveAll: string[];
  /** `GET /api/snapshots/:id/flakiness`, for every snapshot. */
  flakiness: StoryFlakiness;
}

/** Of a story that never differed. */
export const steady: StoryFlakiness = {
  captures: 20,
  differed: 0,
  steady: 20,
  unstable: 0,
  returned: 0,
  scattered: 0,
};

function initialInstallations(): ListInstallationsResponse {
  return {
    installations: [{ installationId: 7, account: 'acme' }],
    installUrl: 'https://github.com/apps/targus-review/installations/new',
    incomplete: false,
  };
}

function initialInstallationRepos(): InstallationRepo[] {
  return [
    { repo: 'acme/mobile', defaultBranch: 'main', projectId: project.id },
    { repo: 'acme/web', defaultBranch: 'trunk', projectId: null },
  ];
}

/** The token the stub API hands out for a new project. */
export const newProjectToken = 'tgs_test_0123456789abcdef0123456789abcdef';

export const apiState: ApiState = {
  signedIn: true,
  features: defaultFeatureFlags(),
  builds: [],
  snapshots: [],
  library: initialLibrary(),
  libraryByPlatform: {},
  libraryByQuery: {},
  libraryQueries: [],
  storybook: null,
  storybookQueries: [],
  installations: initialInstallations(),
  installationRepos: initialInstallationRepos(),
  installationReposTruncated: false,
  calls: [],
  deniedDuringApproveAll: [],
  flakiness: steady,
};

export function resetApiState(): void {
  apiState.signedIn = true;
  apiState.features = defaultFeatureFlags();
  apiState.builds = [prBuild, mainBuild];
  apiState.snapshots = initialSnapshots();
  apiState.library = initialLibrary();
  apiState.libraryByPlatform = {};
  apiState.libraryByQuery = {};
  apiState.libraryQueries = [];
  apiState.storybook = null;
  apiState.storybookQueries = [];
  apiState.installations = initialInstallations();
  apiState.installationRepos = initialInstallationRepos();
  apiState.installationReposTruncated = false;
  apiState.calls = [];
  apiState.deniedDuringApproveAll = [];
  resetComments();
  apiState.flakiness = steady;
}
resetApiState();

interface ErrorBody {
  error: { code: string; message: string; requestId?: string };
}

/** An API error body; pass `requestId` to answer as the real API does (ADR 0020). */
export function apiError(
  status: number,
  code: string,
  message: string,
  requestId?: string,
): HttpResponse<ErrorBody> {
  const error = requestId === undefined ? { code, message } : { code, message, requestId };
  return HttpResponse.json({ error }, { status });
}

export function withSummary(build: Build): BuildWithSummary {
  const own = apiState.snapshots.filter((s) => s.buildId === build.id);
  const isQuarantined = (s: Snapshot): boolean => s.quarantine !== undefined;
  const tally = tallySnapshots(own, isQuarantined);
  const result = buildStatusFromTally(tally);
  return {
    build: { ...build, status: result.status },
    summary: { ...result },
    counts: tally.counts,
  };
}

export function findBuild(id: unknown): Build | undefined {
  return apiState.builds.find((build) => build.id === id);
}

const reviewedAt = '2026-11-03T12:00:00Z';

const reviewOf = { approve: 'approved', deny: 'denied', undo: 'pending' } as const;

function decide(snapshot: Snapshot, review: Snapshot['review']): Snapshot {
  const by =
    review === 'pending'
      ? { reviewedBy: null, reviewedAt: null }
      : { reviewedBy: reviewer.login, reviewedAt };
  const updated = { ...snapshot, review, ...by };
  apiState.snapshots = apiState.snapshots.map((s) => (s.id === snapshot.id ? updated : s));
  return updated;
}

const notFound = (): HttpResponse<ErrorBody> => apiError(404, 'not_found', 'Build not found');

/** As the API: the quarantined stories with the variants that were quarantined together. */
function quarantinedStories(): ListQuarantineResponse['stories'] {
  const stories = new Map<string, ListQuarantineResponse['stories'][number]>();
  for (const { quarantine, storyId, variant, title, name, ...rest } of apiState.snapshots) {
    const build = findBuild(rest.buildId);
    if (quarantine === undefined || !build) continue;
    const key = `${storyId} ${quarantine.at}`;
    const variants = [...(stories.get(key)?.variants ?? []), variant];
    const latest = { snapshotId: rest.id, state: rest.state, build };
    const { platform } = build;
    stories.set(key, { platform, storyId, variants, title, name, quarantine, latest });
  }
  return [...stories.values()];
}

export const handlers = [
  http.get('*/api/projects/:projectId/quarantine', () =>
    HttpResponse.json({ stories: quarantinedStories() }),
  ),
  http.get('*/api/snapshots/:snapshotId/flakiness', () => HttpResponse.json(apiState.flakiness)),
  http.get('*/api/me', () =>
    apiState.signedIn
      ? HttpResponse.json({ user: reviewer, features: apiState.features })
      : apiError(401, 'unauthorized', 'Sign in first'),
  ),
  http.post('*/api/auth/logout', () => {
    apiState.calls.push('POST /api/auth/logout');
    apiState.signedIn = false;
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('*/api/projects', () => HttpResponse.json({ projects: [project] })),
  http.get('*/api/installations', () => HttpResponse.json(apiState.installations)),
  http.get('*/api/installations/:id/repos', ({ params, request }) => {
    if (params.id !== '7') return apiError(404, 'not_found', 'Installation not found');
    const search = new URL(request.url).searchParams.get('search') ?? '';
    const repos = apiState.installationRepos.filter(({ repo }) => repo.includes(search));
    const truncated = apiState.installationReposTruncated && search === '';
    return HttpResponse.json({ account: 'acme', repos, truncated });
  }),
  http.post('*/api/installations/:id/projects', async ({ params, request }) => {
    const { repo } = CreateInstallationProjectRequest.parse(await request.json());
    apiState.calls.push(`POST /api/installations/${String(params.id)}/projects ${repo}`);
    const id = `project-${repo.replace('/', '-')}`;
    apiState.installationRepos = apiState.installationRepos.map((entry) =>
      entry.repo === repo ? { ...entry, projectId: id } : entry,
    );
    const created = { id, orgId: 'org-1', repo, name: repo.split('/')[1], defaultBranch: 'trunk' };
    return HttpResponse.json({ project: created, token: newProjectToken }, { status: 201 });
  }),
  http.get('*/api/projects/:projectId/builds', ({ params }) => {
    if (params.projectId !== project.id) return apiError(404, 'not_found', 'No project');
    return HttpResponse.json({ builds: apiState.builds.map(withSummary) });
  }),
  http.get('*/api/projects/:projectId/library', ({ params, request }) => {
    if (params.projectId !== project.id) return apiError(404, 'not_found', 'No project');
    const query = new URL(request.url).searchParams;
    apiState.libraryQueries.push(query.toString());
    const platform = query.get('platform');
    return HttpResponse.json(
      apiState.libraryByQuery[query.toString()] ??
        (platform === null ? undefined : apiState.libraryByPlatform[platform]) ??
        apiState.library,
    );
  }),
  http.get('*/api/projects/:projectId/storybook', ({ request }) => {
    apiState.storybookQueries.push(new URL(request.url).search);
    return HttpResponse.json({ storybook: apiState.storybook });
  }),
  http.get('*/api/storybook-files/:token/index.json', () => HttpResponse.json(publishedIndex)),
  // As the API: the story's snapshots that are not `unchanged`, newest build first.
  http.get('*/api/projects/:projectId/history', ({ params, request }) => {
    if (params.projectId !== project.id) return apiError(404, 'not_found', 'No project');
    const query = new URL(request.url).searchParams;
    const entries = [...apiState.builds]
      .filter((build) => build.platform === query.get('platform'))
      .sort((a, b) => b.number - a.number)
      .flatMap((build) =>
        apiState.snapshots
          .filter(
            (snapshot) =>
              snapshot.buildId === build.id &&
              snapshot.storyId === query.get('storyId') &&
              snapshot.variant === query.get('variant') &&
              snapshot.state !== 'unchanged',
          )
          .map((snapshot) => ({ build, snapshot, repeatedIn: [] })),
      );
    return HttpResponse.json({ entries, nextCursor: null });
  }),
  http.get('*/api/builds/:buildId', ({ params }) => {
    const build = findBuild(params.buildId);
    return build ? HttpResponse.json(withSummary(build)) : notFound();
  }),
  http.get('*/api/builds/:buildId/snapshots', ({ params }) => {
    const build = findBuild(params.buildId);
    if (!build) return notFound();
    return HttpResponse.json({
      snapshots: apiState.snapshots.filter((s) => s.buildId === build.id),
    });
  }),
  http.get('*/api/builds/:buildId/stories', () => notFound()),
  http.post('*/api/snapshots/:snapshotId/review', async ({ params, request }) => {
    apiState.calls.push(`POST /api/snapshots/${String(params.snapshotId)}/review`);
    const { decision, reason } = ReviewRequest.parse(await request.json());
    const snapshot = apiState.snapshots.find((s) => s.id === params.snapshotId);
    const build = findBuild(snapshot?.buildId);
    if (!snapshot || !build) return apiError(404, 'not_found', 'No snapshot');
    if (!isReviewable(snapshot)) return apiError(409, 'conflict', 'Not reviewable');
    const updated = decide(snapshot, reviewOf[decision]);
    if (reason !== undefined) {
      storeThread(snapshot.id, [comment('denial', { kind: 'denial', body: reason })]);
    }
    return HttpResponse.json({ snapshot: updated, ...withSummary(build) });
  }),
  http.post('*/api/builds/:buildId/review', async ({ params, request }) => {
    apiState.calls.push(`POST /api/builds/${String(params.buildId)}/review`);
    const build = findBuild(params.buildId);
    if (!build) return notFound();
    const body = ReviewSnapshotsRequest.parse(await request.json());
    const review = reviewOf[body.decision];
    const others = apiState.snapshots.filter(
      (s) => s.buildId === build.id && body.snapshotIds.includes(s.id) && s.review !== review,
    );
    const decided = others.filter((s) => body.onlyPending !== true || s.review === 'pending');
    for (const snapshot of decided) decide(snapshot, review);
    return HttpResponse.json({
      ...withSummary(build),
      decidedCount: decided.length,
      skippedCount: others.length - decided.length,
    });
  }),
  http.post('*/api/builds/:buildId/approve-all', ({ params }) => {
    apiState.calls.push(`POST /api/builds/${String(params.buildId)}/approve-all`);
    const build = findBuild(params.buildId);
    if (!build) return notFound();
    const pending = apiState.snapshots.filter(
      (s) => s.buildId === build.id && isReviewable(s) && s.review === 'pending' && !isSetAside(s),
    );
    const denied = pending.filter((s) => apiState.deniedDuringApproveAll.includes(s.id));
    for (const snapshot of pending)
      decide(snapshot, denied.includes(snapshot) ? 'denied' : 'approved');
    const skippedCount = denied.length;
    const approvedCount = pending.length - skippedCount;
    return HttpResponse.json({ ...withSummary(build), approvedCount, skippedCount });
  }),
  ...commentHandlers,
  ...['*/api/images/:hash', '*/api/projects/:id/images/:hash/thumbnail'].map((path) =>
    http.get(path, () =>
      HttpResponse.arrayBuffer(new ArrayBuffer(0), { headers: { 'content-type': 'image/png' } }),
    ),
  ),
];

export const server = setupServer(...handlers);
