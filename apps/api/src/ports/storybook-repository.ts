import type { StorybookFile, StorybookStatus } from '@targus/core';

/** A published Storybook, without its list of files, which can be long. */
export interface StorybookRecord {
  readonly id: string;
  readonly projectId: string;
  readonly sha: string;
  readonly branch: string;
  readonly prNumber: number | null;
  readonly storybookVersion: string | null;
  readonly status: StorybookStatus;
  /** When it was last published: the same files published again renew it. */
  readonly createdAt: Date;
  /** When its last file was found, null until then. */
  readonly readyAt: Date | null;
}

/** A Storybook to publish. */
export interface NewStorybook extends Omit<StorybookRecord, 'status' | 'readyAt'> {
  /** Its files, as `encodeManifest` writes them, and the SHA-256 of that text. */
  readonly manifest: string;
  readonly manifestHash: string;
  readonly fileCount: number;
  readonly totalBytes: number;
}

/**
 * What names the Storybook to show: a commit, or a branch for its newest one. `pullRequests` says
 * whether those of a pull request from a branch of that name count, as in `BranchLibraryOptions`: one
 * from a fork's `main` is not the default branch.
 */
export type StorybookSelector =
  { readonly sha: string } | { readonly branch: string; readonly pullRequests: boolean };

export interface StorybookRepository {
  /**
   * Store a new Storybook as `uploading`. When the project already published the same manifest for
   * the commit on the branch, that one is returned instead, with its own id and status, now with
   * the time given: publishing again is the same Storybook, and the newest. It gets the pull request
   * given too, but one that was published without stays the branch's own.
   */
  open(storybook: NewStorybook): Promise<StorybookRecord>;
  /** Mark it `ready`. One that is ready already keeps the time it became so. */
  markReady(id: string, at: Date): Promise<void>;
  /** A Storybook of any project that is not deleted, with its files; the caller authorizes it. */
  findById(id: string): Promise<(StorybookRecord & { files: readonly StorybookFile[] }) | null>;
  /** The newest `ready` Storybook of the project's commit or branch. */
  findReady(projectId: string, selector: StorybookSelector): Promise<StorybookRecord | null>;
  /**
   * Delete the Storybooks of every project last published before `before`, except each project's
   * newest `ready` one of its default branch, pull requests left out, which its library shows (ADR 0060). Answers the ids of
   * the projects that lost any, once each: their files may be unused now.
   */
  deleteOlderThan(before: Date): Promise<string[]>;
}

/**
 * The files of a Storybook as the text every database stores: ordered by path, each with its
 * fields in one order, so that the same files always make the same text and the same hash.
 */
export function encodeManifest(files: readonly StorybookFile[]): string {
  const ordered = [...files].sort((a, b) => (a.path < b.path ? -1 : 1));
  return JSON.stringify(ordered.map(({ path, hash, size }) => ({ path, hash, size })));
}

/** Reads back what `encodeManifest` wrote; the contract validated it on the way in. */
export function decodeManifest(manifest: string): StorybookFile[] {
  return JSON.parse(manifest) as StorybookFile[];
}
