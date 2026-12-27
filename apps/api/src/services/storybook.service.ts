import {
  TargusError,
  type CompleteStorybookResponse,
  type GetStorybookQuery,
  type GetStorybookResponse,
  type PublishStorybookRequest,
  type PublishStorybookResponse,
} from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { Project } from '../ports/project-repository.ts';
import { encodeManifest, type StorybookRecord } from '../ports/storybook-repository.ts';
import { requireProjectAccess } from './access.service.ts';
import type { ServiceDeps } from './deps.ts';
import type { Reviewer } from './principal.ts';
import { issueStorybookToken, readStorybookToken } from './storybook-link.ts';

/** Where `GET /api/storybook-files/:token/*` is mounted. */
const filesPath = '/api/storybook-files';

/**
 * `POST /api/storybooks`: open the Storybook of a commit, or find the one these files already
 * made, and say which files the project has yet to send.
 */
export async function publishStorybook(
  deps: Pick<ServiceDeps, 'clock' | 'files' | 'ids' | 'storybooks'>,
  project: Project,
  { files, ...request }: PublishStorybookRequest,
): Promise<PublishStorybookResponse> {
  const manifest = encodeManifest(files);
  const storybook = await deps.storybooks.open({
    ...request,
    id: deps.ids.next(),
    projectId: project.id,
    manifest,
    manifestHash: await sha256Hex(manifest),
    fileCount: files.length,
    totalBytes: files.reduce((sum, file) => sum + file.size, 0),
    createdAt: deps.clock.now(),
  });
  const hashes = [...new Set(files.map((file) => file.hash))];
  return {
    storybook: { id: storybook.id, status: storybook.status },
    missingFileHashes: await deps.files.notUploaded(project.id, hashes),
  };
}

/**
 * The review UI page that shows a Storybook. It asks for a sign-in, unlike a file link. It names the
 * commit, so that the address in an old CI log still opens what that run published.
 */
function pageUrl(publicUrl: string, { projectId, branch, sha }: StorybookRecord): string {
  const search = new URLSearchParams({ view: 'interactive', branch, sha });
  return `${publicUrl}/projects/${encodeURIComponent(projectId)}/library?${search.toString()}`;
}

/**
 * `POST /api/storybooks/:id/complete`: make the Storybook visible once the project has sent every
 * file, else `bad_request`. Idempotent. Another project's Storybook is `not_found`.
 */
export async function completeStorybook(
  deps: Pick<ServiceDeps, 'clock' | 'config' | 'files' | 'storybooks'>,
  project: Project,
  storybookId: string,
): Promise<CompleteStorybookResponse> {
  const storybook = await deps.storybooks.findById(storybookId);
  if (storybook?.projectId !== project.id) {
    throw new TargusError('not_found', `no Storybook ${storybookId}`);
  }
  const hashes = [...new Set(storybook.files.map((file) => file.hash))];
  const missing = await deps.files.notUploaded(project.id, hashes);
  if (missing.length > 0) {
    const message = `${String(missing.length)} files of the Storybook have not been uploaded`;
    throw new TargusError('bad_request', message);
  }
  await deps.storybooks.markReady(storybook.id, deps.clock.now());
  return {
    storybook: { id: storybook.id, status: 'ready' },
    url: pageUrl(deps.config.publicUrl, storybook),
  };
}

type GetStorybookDeps = Pick<
  ServiceDeps,
  'clock' | 'config' | 'github' | 'log' | 'memberships' | 'projects' | 'storybooks' | 'tokens'
>;

async function findStorybook(
  { storybooks }: Pick<ServiceDeps, 'storybooks'>,
  { id, defaultBranch }: Project,
  { sha, branch }: GetStorybookQuery,
): Promise<StorybookRecord | null> {
  const ofCommit = sha === undefined ? null : await storybooks.findReady(id, { sha });
  if (ofCommit !== null || branch === undefined) return ofCommit;
  return storybooks.findReady(id, { branch, pullRequests: branch !== defaultBranch });
}

/**
 * `GET /api/projects/:id/storybook`: the Storybook of the commit, else the newest of the branch,
 * with a link to its files. Only a member of the project's org is given one.
 */
export async function getStorybook(
  deps: GetStorybookDeps,
  reviewer: Reviewer,
  projectId: string,
  query: GetStorybookQuery,
): Promise<GetStorybookResponse> {
  const project = await deps.projects.findById(projectId);
  if (project === null) throw new TargusError('not_found', `no project ${projectId}`);
  await requireProjectAccess(deps, { kind: 'reviewer', reviewer }, project);
  const storybook = await findStorybook(deps, project, query);
  if (storybook === null) return { storybook: null };
  const { token, expiresAt } = await issueStorybookToken(deps, storybook.id);
  return {
    storybook: {
      id: storybook.id,
      sha: storybook.sha,
      branch: storybook.branch,
      createdAt: storybook.createdAt.toISOString(),
      storybookVersion: storybook.storybookVersion,
      baseUrl: `${filesPath}/${token}/`,
      expiresAt: expiresAt.toISOString(),
    },
  };
}

/** Where a tab that was pointed at a file of the Storybook is sent instead. */
export async function storybookPageOf(
  deps: Pick<ServiceDeps, 'clock' | 'config' | 'storybooks' | 'tokens'>,
  token: string,
): Promise<string> {
  const storybook = await deps.storybooks.findById(await readStorybookToken(deps, token));
  if (storybook === null) throw new TargusError('not_found', 'the Storybook is gone');
  return pageUrl(deps.config.publicUrl, storybook);
}

/**
 * `GET /api/storybook-files/:token/*`: one file of the Storybook the token opens. `path` is only
 * ever compared with the paths of the manifest; the bytes are found by the hash the manifest has
 * for it, so no path a browser sends can name another object.
 */
export async function readStorybookFile(
  deps: Pick<ServiceDeps, 'clock' | 'config' | 'fileStore' | 'storybooks' | 'tokens'>,
  token: string,
  path: string,
): Promise<ReadableStream<Uint8Array>> {
  const storybook = await deps.storybooks.findById(await readStorybookToken(deps, token));
  const file = storybook?.files.find((entry) => entry.path === path);
  const bytes = storybook && file ? await deps.fileStore.get(storybook.projectId, file.hash) : null;
  if (bytes === null) throw new TargusError('not_found', 'the Storybook has no such file');
  return bytes;
}
