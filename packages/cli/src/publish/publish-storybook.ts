import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { isTargusError, TargusError, type PublishStorybookResponse } from '@targus/core';
import { z } from 'zod';

import { inParallel } from '../capture/in-parallel.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { collectFiles, type CollectedFile } from './collect-files.ts';

/** How many files are sent at once. */
const uploads = 6;

export interface PublishStorybookInput {
  /** What `storybook build` wrote, already checked with `checkBuiltStorybook`. */
  readonly dir: string;
  readonly sha: string;
  readonly branch: string;
  readonly prNumber: number | null;
  readonly api: Pick<TargusApi, 'publishStorybook' | 'uploadFile' | 'completeStorybook'>;
  /** The server's address, for the message when it takes no Storybooks. */
  readonly apiUrl: string;
  readonly log: (line: string) => void;
}

/** What Storybook writes about the project beside the build. */
const ProjectJson = z.object({ storybookVersion: z.string().min(1).max(64) });

/** The version of Storybook that built `dir`. A project can turn off the file that says it. */
async function storybookVersion(dir: string): Promise<string | null> {
  try {
    const text = await readFile(path.join(dir, 'project.json'), 'utf8');
    return ProjectJson.parse(JSON.parse(text)).storybookVersion;
  } catch {
    return null;
  }
}

/** The route of a feature that is off is not there, as on a server that never heard of it. */
function noStorybooks(apiUrl: string, error: unknown): unknown {
  if (!isTargusError(error) || error.code !== 'not_found') return error;
  return new TargusError(
    'not_found',
    `the targus server at ${apiUrl} takes no Storybooks: its publishedStorybook feature is off, ` +
      'or it is older than this CLI',
    { cause: error },
  );
}

async function open(
  { dir, sha, branch, prNumber, api, apiUrl }: PublishStorybookInput,
  files: readonly CollectedFile[],
): Promise<PublishStorybookResponse> {
  const request = {
    sha,
    branch,
    prNumber,
    storybookVersion: await storybookVersion(dir),
    files: files.map(({ path: name, hash, size }) => ({ path: name, hash, size })),
  };
  return api.publishStorybook(request).catch((error: unknown) => {
    throw noStorybooks(apiUrl, error);
  });
}

/**
 * Publish a built Storybook for a commit (ADR 0052): name its files by their hash, send those the
 * project has not sent before, and show it. Prints and answers the review UI page it is on.
 */
export async function publishStorybook(input: PublishStorybookInput): Promise<string> {
  const { dir, api, log } = input;
  const { files, leftOut } = await collectFiles(dir);
  for (const link of leftOut) {
    log(`warning: ${link} is a link to something that is not published, and is left out`);
  }
  const { storybook, missingFileHashes } = await open(input, files);
  log(`publishing the Storybook in ${dir}: ${files.length} files, ${missingFileHashes.length} new`);
  const byHash = new Map(files.map((file) => [file.hash, file.file]));
  const missing = missingFileHashes.flatMap((hash) => {
    const file = byHash.get(hash);
    return file === undefined ? [] : [{ hash, file }];
  });
  await inParallel(missing, Array.from({ length: uploads }), async ({ hash, file }) =>
    api.uploadFile(hash, await readFile(file)),
  );
  const { url } = await api.completeStorybook(storybook.id);
  log(`storybook: ${url}`);
  return url;
}
