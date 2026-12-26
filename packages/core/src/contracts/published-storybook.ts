import { z } from 'zod';

import { GitSha } from './build.ts';
import { ImageHash } from './snapshot.ts';

// A static Storybook published for a commit (the `publishedStorybook` feature, ADR 0052): the CLI
// names every file by its hash, uploads the ones the project has not sent before, and completes it.

/** The largest file of a published Storybook, and of any other file a project uploads. */
export const maxProjectFileBytes = 25 * 1024 * 1024;
/** The most files one Storybook may have, and their size together. */
export const maxStorybookFiles = 2000;
export const maxStorybookBytes = 150 * 1024 * 1024;

/** The files without which a directory is not a Storybook the review UI can open. */
const requiredFiles = ['index.json', 'iframe.html'];

/** A backslash or a control character, which no served path needs. */
const forbiddenCharacter = /[\\\p{Cc}]/u;

function isPlainRelativePath(path: string): boolean {
  if (forbiddenCharacter.test(path)) return false;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** Where a file is in the Storybook's directory: relative, `/` between its parts, no `..`. */
export const StorybookFilePath = z
  .string()
  .min(1)
  .max(512)
  .refine(isPlainRelativePath, 'expected a relative path of plain parts separated by "/"');

/** One file of a published Storybook: its path, and its content by SHA-256. */
export const StorybookFile = z.object({
  path: StorybookFilePath,
  hash: ImageHash,
  size: z.number().int().min(0).max(maxProjectFileBytes),
});
export type StorybookFile = z.infer<typeof StorybookFile>;

const BranchName = z.string().min(1).max(255);

/** `POST /api/storybooks`: the commit and every file of its Storybook. */
export const PublishStorybookRequest = z.object({
  sha: GitSha,
  branch: BranchName,
  prNumber: z.number().int().positive().nullable(),
  storybookVersion: z.string().min(1).max(64).nullable(),
  files: z
    .array(StorybookFile)
    .min(1)
    .max(maxStorybookFiles)
    .refine((files) => new Set(files.map((file) => file.path)).size === files.length, {
      message: 'a path is listed twice',
    })
    .refine((files) => requiredFiles.every((path) => files.some((file) => file.path === path)), {
      message: `a Storybook has ${requiredFiles.join(' and ')}`,
    })
    .refine((files) => files.reduce((sum, file) => sum + file.size, 0) <= maxStorybookBytes, {
      message: `the files are larger than ${String(maxStorybookBytes / 1024 / 1024)} MB together`,
    }),
});
export type PublishStorybookRequest = z.infer<typeof PublishStorybookRequest>;

/** `uploading` until `POST /api/storybooks/:id/complete` has found every file. */
export const StorybookStatus = z.enum(['uploading', 'ready']);
export type StorybookStatus = z.infer<typeof StorybookStatus>;

/**
 * The Storybook, and the hashes of the files to send with `PUT /api/files/:hash`, each once.
 * Publishing the same files for the same commit and branch again answers with the same Storybook.
 */
export const PublishStorybookResponse = z.object({
  storybook: z.object({ id: z.string().min(1), status: StorybookStatus }),
  missingFileHashes: z.array(ImageHash),
});
export type PublishStorybookResponse = z.infer<typeof PublishStorybookResponse>;

/** `PUT /api/files/:hash`; `stored` is false when the project had sent the file before. */
export const UploadFileResponse = z.object({ hash: ImageHash, stored: z.boolean() });
export type UploadFileResponse = z.infer<typeof UploadFileResponse>;

/** `url` is the page of the review UI that shows the Storybook, to whoever may see the project. */
export const CompleteStorybookResponse = z.object({
  storybook: z.object({ id: z.string().min(1), status: z.literal('ready') }),
  url: z.url(),
});
export type CompleteStorybookResponse = z.infer<typeof CompleteStorybookResponse>;

/** Which Storybook to show: the one of `sha`, else the newest of `branch`. */
export const GetStorybookQuery = z
  .object({ sha: GitSha.optional(), branch: BranchName.optional() })
  .refine((query) => query.sha !== undefined || query.branch !== undefined, {
    message: 'sha or branch is required',
  });
export type GetStorybookQuery = z.infer<typeof GetStorybookQuery>;

/**
 * `GET /api/projects/:id/storybook`. `sha` is the commit of the Storybook found, which differs
 * from the one asked for when only the branch had one. `baseUrl` is a path on the API's origin
 * that ends in `/`: append a file's path to it (`iframe.html?id=…`). It needs no session and works
 * until `expiresAt`, so treat it as a secret and never put it in a log or a shared link.
 */
export const GetStorybookResponse = z.object({
  storybook: z
    .object({
      id: z.string().min(1),
      sha: GitSha,
      branch: z.string().min(1),
      createdAt: z.iso.datetime(),
      storybookVersion: z.string().nullable(),
      baseUrl: z.string().min(1),
      expiresAt: z.iso.datetime(),
    })
    .nullable(),
});
export type GetStorybookResponse = z.infer<typeof GetStorybookResponse>;

/**
 * The parts of a built Storybook's `index.json` (Storybook 7 and later) that targus reads: every
 * entry with its type, `docs` entries included. An entry without a type is a story.
 */
export const StorybookIndex = z.object({
  entries: z.record(
    z.string(),
    z.object({
      id: z.string().min(1),
      title: z.string(),
      name: z.string(),
      type: z.string().optional(),
      importPath: z.string().optional(),
    }),
  ),
});
export type StorybookIndex = z.infer<typeof StorybookIndex>;
