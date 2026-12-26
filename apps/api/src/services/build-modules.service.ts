import { TargusError, type UploadFileResponse } from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { Project } from '../ports/project-repository.ts';
import { requireBuild } from './build.service.ts';
import type { ServiceDeps } from './deps.ts';
import { storeFile } from './file.service.ts';

type BuildModulesDeps = Pick<ServiceDeps, 'builds' | 'clock' | 'files' | 'fileStore'>;

/**
 * `PUT /api/builds/:id/modules`: keep the list of modules a build's stories were bundled from (ADR
 * 0064). Only the CLI reads it, so it is stored as it came, gzipped, and never opened here.
 */
export async function putBuildModules(
  deps: BuildModulesDeps,
  project: Project,
  buildId: string,
  bytes: Uint8Array,
): Promise<UploadFileResponse> {
  const build = await requireBuild(deps, project, buildId);
  const hash = await sha256Hex(bytes);
  const stored = await storeFile(deps, project.id, hash, bytes);
  await deps.builds.setModulesHash(build.id, hash);
  return { hash, stored };
}

/** `GET /api/builds/:id/modules`: the list as sent, or `not_found` when the build has none. */
export async function getBuildModules(
  deps: BuildModulesDeps,
  project: Project,
  buildId: string,
): Promise<ReadableStream<Uint8Array>> {
  const { modulesHash } = await requireBuild(deps, project, buildId);
  const modules = modulesHash === null ? null : await deps.fileStore.get(project.id, modulesHash);
  if (modules === null) throw new TargusError('not_found', `build ${buildId} has no module list`);
  return modules;
}
