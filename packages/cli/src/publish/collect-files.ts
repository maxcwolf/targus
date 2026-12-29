import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  maxProjectFileBytes,
  maxStorybookBytes,
  maxStorybookFiles,
  StorybookFilePath,
  TargusError,
  type StorybookFile,
} from '@targus/core';

import { sha256Hex } from '../capture/png.ts';
import { modulesFileName } from '../storybook/list-vite-modules.ts';

/** A file as it is published, and where it is on this machine. */
export interface CollectedFile extends StorybookFile {
  readonly file: string;
}

export interface CollectedFiles {
  /** Sorted by path. */
  readonly files: readonly CollectedFile[];
  /** Paths of the links to something that is not published: hidden, elsewhere or nowhere. */
  readonly leftOut: readonly string[];
}

interface FoundFile {
  readonly path: string;
  readonly file: string;
  readonly size: number;
}

interface Walk {
  /** The published directory, with no link in its path. */
  readonly root: string;
  readonly found: FoundFile[];
  readonly leftOut: string[];
}

/** Source maps are large, and hold the source; dotfiles are never part of a Storybook. */
const isPublished = (name: string): boolean => !name.startsWith('.') && !name.endsWith('.map');

/** Whether a link to `file` may be followed: it is in the directory, and published by itself. */
function isLinkable(root: string, file: string): boolean {
  const inside = path.relative(root, file);
  return !path.isAbsolute(inside) && inside.split(path.sep).every(isPublished);
}

/**
 * The module list that the addon writes is for the run, and names every source file.
 * `parents` are the directories the walk is in, so that a link to one of them ends there.
 */
async function walk(dir: string, prefix: string, parents: readonly string[], to: Walk) {
  const isOwn = (name: string) => prefix === '' && name === modulesFileName;
  const entries = (await readdir(dir)).filter((name) => isPublished(name) && !isOwn(name));
  for (const name of entries) {
    const publishedPath = `${prefix}${name}`;
    const file = await realpath(path.join(dir, name)).catch(() => null);
    if (file === null || !isLinkable(to.root, file)) {
      to.leftOut.push(publishedPath);
      continue;
    }
    const info = await stat(file);
    if (info.isFile()) to.found.push({ path: publishedPath, file, size: info.size });
    if (info.isDirectory() && !parents.includes(file)) {
      await walk(file, `${publishedPath}/`, [...parents, file], to);
    }
  }
}

const megabytes = (bytes: number): string => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** What the API would refuse, by the name of the file and before anything is read or sent. */
function limitProblem(files: readonly FoundFile[]): string | null {
  const unnameable = files.find((file) => !StorybookFilePath.safeParse(file.path).success);
  if (unnameable !== undefined) {
    return `the name of ${JSON.stringify(unnameable.path)} is too long or has a character that cannot be published`;
  }
  const large = files.find((file) => file.size > maxProjectFileBytes);
  if (large !== undefined) {
    return `${large.path} is ${megabytes(large.size)}, and a file may have ${megabytes(maxProjectFileBytes)}`;
  }
  if (files.length > maxStorybookFiles) {
    return `it has ${files.length} files, and may have ${maxStorybookFiles}`;
  }
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > maxStorybookBytes) {
    return `it is ${megabytes(total)}, and may have ${megabytes(maxStorybookBytes)}`;
  }
  return null;
}

/** The files of a built Storybook to publish, each with its hash. */
export async function collectFiles(dir: string): Promise<CollectedFiles> {
  const root = await realpath(dir);
  const to: Walk = { root, found: [], leftOut: [] };
  await walk(root, '', [root], to);
  const problem = limitProblem(to.found);
  if (problem !== null) {
    throw new TargusError('bad_request', `cannot publish the Storybook in ${dir}: ${problem}`);
  }
  const files: CollectedFile[] = [];
  for (const found of to.found) {
    const bytes = await readFile(found.file);
    files.push({ ...found, size: bytes.length, hash: sha256Hex(bytes) });
  }
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files, leftOut: to.leftOut };
}
