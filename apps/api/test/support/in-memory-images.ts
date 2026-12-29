import type { ImageStore, StoryResult } from '@targus/core';

import {
  useRenewedAfterMs,
  type ImageRecord,
  type ImageRepository,
  type ImageUpload,
  type UploaderOrg,
} from '../../src/ports/image-repository.ts';
import type { MembershipRepository } from '../../src/ports/membership-repository.ts';
import type { ProjectRepository } from '../../src/ports/project-repository.ts';
import { foreignKeyViolation } from './d1-semantics.ts';
import type { InMemoryApprovals } from './in-memory-approvals.ts';
import type { InMemoryBuilds } from './in-memory-builds.ts';

type StoredImage = ImageRecord & { lastReferencedAt: Date };

export interface InMemoryImages extends ImageRepository, ImageStore {
  readonly records: Map<string, StoredImage>;
  readonly bytes: Map<string, Uint8Array>;
  /** The hashes each project uploaded, by project id. */
  readonly uploads: Map<string, Set<string>>;
  /** The thumbnail of each image that has one, by project id, then by the image's hash. */
  readonly thumbnails: Map<string, Map<string, string>>;
}

/**
 * What `uploaderOrgs` joins, and what `recordUpload` checks its project against (the foreign
 * key on project_id): the projects and membership doubles of the same test deps.
 */
export interface UploaderSources {
  readonly projects: Pick<ProjectRepository, 'findById'>;
  readonly memberships: Pick<MembershipRepository, 'get'>;
}

/** What keeps an image from `forgetUnused`: the doubles of the tables that name images. */
export interface ImageUsers {
  readonly builds: Pick<InMemoryBuilds, 'snapshots'>;
  readonly approvals: Pick<InMemoryApprovals, 'all'>;
}

const hashesNamed = ({ builds, approvals }: ImageUsers): ReadonlySet<string | null> =>
  new Set([
    ...approvals.all.map((approval) => approval.toHash),
    ...[...builds.snapshots.values()]
      .flat()
      .flatMap(({ imageHash, baselineHash, diffHash }) => [imageHash, baselineHash, diffHash]),
  ]);

/** `touch` and `forgetUnused` over the rows of the images double. */
function imageUse(
  records: Map<string, StoredImage>,
  { uploads, thumbnails }: Pick<InMemoryImages, 'uploads' | 'thumbnails'>,
  users: ImageUsers | undefined,
): Pick<ImageRepository, 'touch' | 'forgetUnused'> {
  const touch = (hashes: readonly string[], at: Date) => {
    for (const hash of hashes) {
      const record = records.get(hash);
      if (record === undefined) continue;
      const age = at.getTime() - record.lastReferencedAt.getTime();
      if (age > useRenewedAfterMs) records.set(hash, { ...record, lastReferencedAt: at });
    }
    return Promise.resolve();
  };
  return {
    touch,
    async forgetUnused(before, at, limit) {
      const named = users === undefined ? new Set() : hashesNamed(users);
      const unused = [...records.values()]
        .filter((record) => record.lastReferencedAt < before)
        .sort((a, b) => a.lastReferencedAt.getTime() - b.lastReferencedAt.getTime())
        .slice(0, limit)
        .map((record) => record.hash);
      const forgotten = unused.filter((hash) => !named.has(hash));
      await touch(
        unused.filter((hash) => named.has(hash)),
        at,
      );
      for (const hash of forgotten) {
        records.delete(hash);
        for (const ofProject of [...uploads.values(), ...thumbnails.values()]) {
          ofProject.delete(hash);
        }
      }
      return forgotten;
    },
  };
}

/** The orgs of the projects that uploaded `hash`, each once, like the D1 query. */
async function uploaderOrgsOf(
  sources: UploaderSources,
  uploads: ReadonlyMap<string, ReadonlySet<string>>,
  hash: string,
  userId: string,
): Promise<UploaderOrg[]> {
  const found = new Map<string, UploaderOrg>();
  for (const [projectId, hashes] of uploads) {
    const project = hashes.has(hash) ? await sources.projects.findById(projectId) : null;
    if (project === null || found.has(project.orgId)) continue;
    found.set(project.orgId, {
      orgId: project.orgId,
      ...project.org,
      membership: await sources.memberships.get(userId, project.orgId),
    });
  }
  return [...found.values()];
}

const streamOf = (bytes: Uint8Array<ArrayBuffer> | undefined): ReadableStream<Uint8Array> | null =>
  bytes === undefined ? null : new Blob([bytes]).stream();

/** The thumbnail column of the uploads double. */
function thumbnailUse({
  records,
  uploads,
  thumbnails,
}: Pick<InMemoryImages, 'records' | 'uploads' | 'thumbnails'>): Pick<
  ImageRepository,
  'withoutThumbnail' | 'setThumbnail' | 'findUpload'
> {
  const isUploaded = (projectId: string, hash: string) =>
    uploads.get(projectId)?.has(hash) === true;
  const uploadOf = (projectId: string, hash: string): ImageUpload | null => {
    const record = isUploaded(projectId, hash) ? records.get(hash) : undefined;
    if (record === undefined) return null;
    const { width, height } = record;
    return { hash, width, height, thumbnailHash: thumbnails.get(projectId)?.get(hash) ?? null };
  };
  return {
    withoutThumbnail(projectId, hashes) {
      const found = [...new Set(hashes)].flatMap((hash) => uploadOf(projectId, hash) ?? []);
      return Promise.resolve(found.filter((upload) => upload.thumbnailHash === null));
    },
    setThumbnail(projectId, hash, thumbnailHash) {
      if (isUploaded(projectId, hash)) {
        const known = thumbnails.get(projectId) ?? new Map<string, string>();
        thumbnails.set(projectId, known.set(hash, thumbnailHash));
      }
      return Promise.resolve();
    },
    findUpload: (projectId, hash) => Promise.resolve(uploadOf(projectId, hash)),
  };
}

/** The image metadata table and the R2 store in one, kept in step like the real pair. */
export function createInMemoryImages(sources: UploaderSources, users?: ImageUsers): InMemoryImages {
  const records = new Map<string, StoredImage>();
  const bytes = new Map<string, Uint8Array>();
  const uploads = new Map<string, Set<string>>();
  const thumbnails = new Map<string, Map<string, string>>();
  const use = imageUse(records, { uploads, thumbnails }, users);
  return {
    ...use,
    ...thumbnailUse({ records, uploads, thumbnails }),
    records,
    bytes,
    missing: (hashes) => Promise.resolve(hashes.filter((hash) => !records.has(hash))),
    record(image, at) {
      if (records.has(image.hash)) return use.touch([image.hash], at);
      records.set(image.hash, { ...image, lastReferencedAt: at });
      return Promise.resolve();
    },
    // Copies in and out, as R2 holds its own bytes: a caller's later write to its buffer, or to
    // what `get` streamed, changes nothing stored.
    put(hash, value) {
      if (!bytes.has(hash)) bytes.set(hash, value.slice());
      return Promise.resolve();
    },
    get: (hash) => Promise.resolve(streamOf(bytes.get(hash)?.slice())),
    delete(hashes) {
      for (const hash of hashes) bytes.delete(hash);
      return Promise.resolve();
    },
    async recordUpload(projectId, hash) {
      if ((await sources.projects.findById(projectId)) === null) {
        return foreignKeyViolation('project_images.project_id');
      }
      uploads.set(projectId, (uploads.get(projectId) ?? new Set()).add(hash));
    },
    notUploadedBy: (projectId, hashes) =>
      Promise.resolve(hashes.filter((hash) => uploads.get(projectId)?.has(hash) !== true)),
    uploaderOrgs: (hash, userId) => uploaderOrgsOf(sources, uploads, hash, userId),
    uploads,
    thumbnails,
  };
}

/** The capture and diff hashes that `results` name, each once. */
export function hashesOf(results: readonly StoryResult[]): string[] {
  const named = results.flatMap((result) => [result.imageHash, result.diffHash]);
  return [...new Set(named.filter((hash) => hash !== null))];
}

/**
 * Mark every image `results` name as uploaded by the project, for tests that submit results
 * with made-up hashes and are not about the upload itself.
 */
export async function markUploaded(
  images: Pick<ImageRepository, 'recordUpload'>,
  projectId: string,
  results: readonly StoryResult[],
  at: Date = new Date(0),
): Promise<void> {
  for (const hash of hashesOf(results)) await images.recordUpload(projectId, hash, at);
}
