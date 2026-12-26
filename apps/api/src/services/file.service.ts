import { ImageHash, TargusError, type UploadFileResponse } from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';

type FileDeps = Pick<ServiceDeps, 'clock' | 'files' | 'fileStore'>;

/**
 * Keep `bytes`, whose SHA-256 is `hash`, as a file of the project. The bytes are stored before
 * they are recorded, so a file that is recorded can always be read. False when the project had it:
 * it is recorded again all the same, which keeps retention from taking it before it is named.
 */
export async function storeFile(
  deps: FileDeps,
  projectId: string,
  hash: string,
  bytes: Uint8Array,
): Promise<boolean> {
  const isNew = (await deps.files.notUploaded(projectId, [hash])).length > 0;
  if (isNew) await deps.fileStore.put(projectId, hash, bytes);
  await deps.files.record(projectId, { hash, sizeBytes: bytes.length }, deps.clock.now());
  return isNew;
}

/**
 * `PUT /api/files/:hash`: store a file of the project under its SHA-256, which must be the path
 * hash. Idempotent. The answer says only what this project had sent, never what another has.
 */
export async function uploadFile(
  deps: FileDeps,
  project: Project,
  hash: string,
  bytes: Uint8Array,
): Promise<UploadFileResponse> {
  if (!ImageHash.safeParse(hash).success) {
    throw new TargusError('bad_request', 'expected a lowercase sha256 hex digest');
  }
  if ((await sha256Hex(bytes)) !== hash) {
    throw new TargusError('bad_request', 'body sha256 does not match the path hash');
  }
  return { hash, stored: await storeFile(deps, project.id, hash, bytes) };
}
