import { TargusError, type BuildStories, type UploadFileResponse } from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { Project } from '../ports/project-repository.ts';
import { requireBuildAccess } from './access.service.ts';
import type { ServiceDeps } from './deps.ts';
import { storeFile } from './file.service.ts';
import type { Principal } from './principal.ts';

type BuildStoriesDeps = Pick<
  ServiceDeps,
  'builds' | 'clock' | 'files' | 'fileStore' | 'github' | 'log' | 'memberships' | 'projects'
>;

/**
 * `PUT /api/builds/:id/stories`: keep the details of a build's stories, replacing the ones it had.
 * The document is a file of the project, so builds with the same details share one copy of it.
 */
export async function putBuildStories(
  deps: BuildStoriesDeps,
  project: Project,
  buildId: string,
  stories: BuildStories,
): Promise<UploadFileResponse> {
  const { build } = await requireBuildAccess(deps, { kind: 'project', project }, buildId);
  const bytes = new TextEncoder().encode(JSON.stringify(stories));
  const hash = await sha256Hex(bytes);
  const stored = await storeFile(deps, project.id, hash, bytes);
  await deps.builds.setStoriesHash(build.id, hash);
  return { hash, stored };
}

/** `GET /api/builds/:id/stories`: the document as stored, or `not_found` when the build has none. */
export async function getBuildStories(
  deps: BuildStoriesDeps,
  principal: Principal,
  buildId: string,
): Promise<ReadableStream<Uint8Array>> {
  const { build, project } = await requireBuildAccess(deps, principal, buildId);
  const { storiesHash } = build;
  const stories = storiesHash === null ? null : await deps.fileStore.get(project.id, storiesHash);
  if (stories === null) throw new TargusError('not_found', `build ${buildId} has no story details`);
  return stories;
}
