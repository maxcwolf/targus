import type { CachedMembership } from './membership-repository.ts';

/**
 * How long a use of an image counts before another is written down. Retention thinks in weeks, and a
 * build names a thousand images that the build before it named too.
 */
export const useRenewedAfterMs = 24 * 3_600_000;

/** What the API knows about one stored PNG. */
export interface ImageRecord {
  readonly hash: string;
  readonly sizeBytes: number;
  readonly width: number;
  readonly height: number;
}

/** An image as one project uploaded it. */
export interface ImageUpload extends Pick<ImageRecord, 'hash' | 'width' | 'height'> {
  /** The project's file with a small version of the image (ADR 0068); null when it sent none. */
  readonly thumbnailHash: string | null;
}

/** An org with a project that uploaded an image, and one user's cached membership of it. */
export interface UploaderOrg {
  readonly orgId: string;
  readonly githubOrg: string;
  readonly installationId: number | null;
  /** The installation's account id (ADR 0024); null until read from GitHub. */
  readonly githubAccountId: number | null;
  /** The user's row in the one-hour membership cache, fresh or not; null when there is none. */
  readonly membership: CachedMembership | null;
}

/**
 * The `images` metadata table. The image store holds the bytes; this table answers "which hashes are
 * missing" with one indexed query instead of a bucket listing (plan.md section 9).
 */
export interface ImageRepository {
  /** The subset of `hashes` with no row, in input order. */
  missing(hashes: readonly string[]): Promise<string[]>;
  /** Insert the row. One that exists keeps what it says, and is touched. */
  record(image: ImageRecord, at: Date): Promise<void>;
  /**
   * Say that the images are in use, for `forgetUnused`: sets `last_referenced_at` of the rows that
   * exist, unless it is less than `useRenewedAfterMs` old already.
   */
  touch(hashes: readonly string[], at: Date): Promise<void>;
  /**
   * Drop the rows, and every project's uploads, of images last used before `before` that no
   * snapshot shows or was compared with, and that nobody approved (ADR 0060). It looks at the
   * `limit` images unused for longest, and touches those that turn out to be needed. Answers the
   * hashes dropped, whose bytes the caller deletes.
   */
  forgetUnused(before: Date, at: Date, limit: number): Promise<string[]>;
  /** Remember that `projectId` sent the bytes of `hash` itself. Idempotent. */
  recordUpload(projectId: string, hash: string, at: Date): Promise<void>;
  /**
   * The subset of `hashes` whose bytes `projectId` has never sent, in input order. Images are
   * shared between tenants, so this, not `missing`, decides what a project may read or name.
   */
  notUploadedBy(projectId: string, hashes: readonly string[]): Promise<string[]>;
  /** The images among `hashes` that `projectId` uploaded, but sent no thumbnail of, in any order. */
  withoutThumbnail(projectId: string, hashes: readonly string[]): Promise<ImageUpload[]>;
  /**
   * Remember that the project's file `thumbnailHash` is the thumbnail of an image it uploaded,
   * in place of any it had. Nothing happens when it did not upload the image.
   */
  setThumbnail(projectId: string, hash: string, thumbnailHash: string): Promise<void>;
  /** What `projectId` uploaded as `hash`, or null when it never sent the image. */
  findUpload(projectId: string, hash: string): Promise<ImageUpload | null>;
  /**
   * Every org with a project, not deleted, that uploaded `hash`, each with `userId`'s cached membership, in
   * one query: what authorizes a reviewer's read of an image.
   */
  uploaderOrgs(hash: string, userId: string): Promise<UploaderOrg[]>;
}
