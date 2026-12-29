import { ImageHash, TargusError, type UploadImageResponse } from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import { canAccessOrg, checkOrSkip, logUnchecked, type UncheckedOrg } from './access.service.ts';
import type { UploaderOrg } from '../ports/image-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import type { Principal, Reviewer } from './principal.ts';
import { readPngDimensions } from './png.ts';

type ImageDeps = Pick<ServiceDeps, 'clock' | 'images' | 'imageStore'>;

export function parseHash(hash: string): string {
  const parsed = ImageHash.safeParse(hash);
  if (!parsed.success)
    throw new TargusError('bad_request', 'expected a lowercase sha256 hex digest');
  return parsed.data;
}

/**
 * `PUT /api/images/:hash`: store a PNG under its SHA-256. The body must be a PNG whose digest is
 * the path hash. Idempotent: an image that is already stored is only touched. Either way the
 * project has now sent the bytes itself, which is what lets it read the image back and name it
 * in its results.
 */
export async function uploadImage(
  deps: ImageDeps,
  project: Project,
  hash: string,
  bytes: Uint8Array,
): Promise<UploadImageResponse> {
  const expected = parseHash(hash);
  const { width, height } = readPngDimensions(bytes);
  if ((await sha256Hex(bytes)) !== expected) {
    throw new TargusError('bad_request', 'body sha256 does not match the path hash');
  }
  const now = deps.clock.now();
  const [missing] = await deps.imageStore.missing([expected]);
  if (missing === undefined) {
    await deps.images.touch([expected], now);
  } else {
    await deps.imageStore.put(expected, bytes);
    await deps.images.record({ hash: expected, sizeBytes: bytes.length, width, height }, now);
  }
  await deps.images.recordUpload(project.id, expected, now);
  return { hash: expected, stored: missing !== undefined };
}

type ReadImageDeps = Pick<
  ServiceDeps,
  'clock' | 'github' | 'images' | 'imageStore' | 'log' | 'memberships' | 'projects'
>;

/**
 * Whether a project of an org the reviewer belongs to uploaded the image. One query finds every
 * such org with the reviewer's cached membership. The orgs that had them as a member go first, so
 * GitHub is usually asked only when the cache grants nothing. An org whose membership cannot be checked
 * grants nothing, and the next org is tried; when none grants, those orgs are logged once.
 */
async function reviewerMayRead(
  deps: ReadImageDeps,
  reviewer: Reviewer,
  hash: string,
): Promise<boolean> {
  const uploaders = await deps.images.uploaderOrgs(hash, reviewer.user.id);
  const wasMember = ({ membership }: UploaderOrg): boolean => membership?.member === true;
  const membersFirst = [...uploaders].sort((a, b) => Number(wasMember(b)) - Number(wasMember(a)));
  const unchecked: UncheckedOrg[] = [];
  for (const org of membersFirst) {
    const access = await checkOrSkip(org.githubOrg, () =>
      canAccessOrg(deps, reviewer, org, () => Promise.resolve(org.membership)),
    );
    if (access === true) return true;
    if (access !== false) unchecked.push(access);
  }
  logUnchecked(deps, unchecked);
  return false;
}

/** Whether the project sent the bytes of the image itself. */
async function projectMayRead(
  deps: ReadImageDeps,
  project: Project,
  hash: string,
): Promise<boolean> {
  return (await deps.images.notUploadedBy(project.id, [hash])).length === 0;
}

/**
 * `GET /api/images/:hash`: the PNG as a stream, or `not_found`. The CLI reads with its project token
 * (baselines) and gets only images that project uploaded; a reviewer only images a project of
 * one of their orgs uploaded. An image the caller may not read answers `not_found` exactly like a missing one,
 * so neither a token nor a session learns that a hash exists in another tenant.
 */
export async function getImage(
  deps: ReadImageDeps,
  principal: Principal,
  hash: string,
): Promise<ReadableStream<Uint8Array>> {
  const expected = parseHash(hash);
  const allowed =
    principal.kind === 'project'
      ? await projectMayRead(deps, principal.project, expected)
      : await reviewerMayRead(deps, principal.reviewer, expected);
  const image = allowed ? await deps.imageStore.get(expected) : null;
  if (image === null) throw new TargusError('not_found', `no image ${hash}`);
  return image;
}
