import {
  maxThumbnailSize,
  TargusError,
  thumbnailSize,
  type CreateBuildRequest,
  type UploadImageResponse,
} from '@targus/core';

import { sha256Hex } from '../lib/sha256.ts';
import type { ImageRecord } from '../ports/image-repository.ts';
import type { Project } from '../ports/project-repository.ts';
import type { ServiceDeps } from './deps.ts';
import { storeFile } from './file.service.ts';
import { parseHash } from './image.service.ts';
import { readPngDimensions } from './png.ts';
import type { Reviewer } from './principal.ts';
import { requireProject } from './project-access.service.ts';

// Small versions of the captures, for lists of many (ADR 0068). The CLI makes them. An image is
// shared between tenants, and nothing proves that a thumbnail is of it, so each project has its own.

const needsOne = (image: Pick<ImageRecord, 'width' | 'height'>): boolean =>
  thumbnailSize(image) !== null;

/** The captures of a new build, and the images they are compared with. */
export interface ImagesOfBuild {
  readonly snapshots: CreateBuildRequest['snapshots'];
  /** The hashes of the captures that the project has not uploaded yet. */
  readonly missing: readonly string[];
  /** The hashes of the images accepted before: lists show these, not a capture that is as good. */
  readonly compared: readonly string[];
}

/** The images of a new build that need a thumbnail and have none, each once. */
export async function withoutThumbnail(
  deps: Pick<ServiceDeps, 'images'>,
  project: Project,
  { snapshots, missing, compared }: ImagesOfBuild,
): Promise<string[]> {
  const isMissing = new Set(missing);
  const hashes = new Set([...snapshots.map((snapshot) => snapshot.imageHash), ...compared]);
  const uploaded = await deps.images.withoutThumbnail(project.id, [...hashes]);
  const expected = snapshots.filter((snapshot) => isMissing.has(snapshot.imageHash));
  const wanted = [
    ...uploaded.filter(needsOne).map((image) => image.hash),
    ...expected.filter(needsOne).map((snapshot) => snapshot.imageHash),
  ];
  return [...new Set(wanted)];
}

/**
 * `PUT /api/images/:hash/thumbnail`: keep a small PNG as the thumbnail of an image that the project
 * uploaded. Idempotent; another one replaces it. Answers the thumbnail's own hash.
 */
export async function uploadThumbnail(
  deps: Pick<ServiceDeps, 'clock' | 'files' | 'fileStore' | 'images'>,
  project: Project,
  hash: string,
  bytes: Uint8Array,
): Promise<UploadImageResponse> {
  const image = parseHash(hash);
  const { width, height } = readPngDimensions(bytes);
  if (width > maxThumbnailSize.width || height > maxThumbnailSize.height) {
    const most = `${String(maxThumbnailSize.width)}x${String(maxThumbnailSize.height)}`;
    throw new TargusError('bad_request', `a thumbnail has at most ${most} pixels`);
  }
  if ((await deps.images.findUpload(project.id, image)) === null) {
    throw new TargusError('not_found', `no image ${image}`);
  }
  const thumbnailHash = await sha256Hex(bytes);
  const stored = await storeFile(deps, project.id, thumbnailHash, bytes);
  await deps.images.setThumbnail(project.id, image, thumbnailHash);
  return { hash: thumbnailHash, stored };
}

/** The picture a list shows of an image. */
export interface ShownImage {
  /** The SHA-256 of the bytes. */
  readonly hash: string;
  /** In one piece or as they are read from the store. */
  readonly bytes: Uint8Array | ReadableStream<Uint8Array>;
  /** Whether it is shown only until the CLI has sent a thumbnail. */
  readonly isStopgap: boolean;
}

/**
 * `GET /api/projects/:id/images/:hash/thumbnail`: a small version of an image the project uploaded,
 * or the image itself when it has none: it needs none, or the CLI has not sent it yet.
 */
export async function getThumbnail(
  deps: Pick<
    ServiceDeps,
    'clock' | 'fileStore' | 'github' | 'images' | 'imageStore' | 'log' | 'memberships' | 'projects'
  >,
  reviewer: Reviewer,
  projectId: string,
  hash: string,
): Promise<ShownImage> {
  const image = parseHash(hash);
  const project = await requireProject(deps, reviewer, projectId);
  const upload = await deps.images.findUpload(project.id, image);
  if (upload === null) throw new TargusError('not_found', `no image ${image}`);
  const { thumbnailHash } = upload;
  const small = thumbnailHash === null ? null : await deps.fileStore.get(project.id, thumbnailHash);
  if (thumbnailHash !== null && small !== null) {
    return { hash: thumbnailHash, bytes: small, isStopgap: false };
  }
  const bytes = await deps.imageStore.get(image);
  if (bytes === null) throw new TargusError('not_found', `no image ${image}`);
  return { hash: image, bytes, isStopgap: needsOne(upload) };
}
