import { chmod, copyFile, mkdtemp, readFile, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Exec } from '../adapters/exec.adapter.ts';
import { shortHash } from '../storybook/list-vite-modules.ts';
import { listFiles } from './list-files.ts';

/**
 * What a rebuild changes though the source is the same: the signature, and Expo's manifest with the
 * time of the build. The JavaScript is compared by its module list.
 */
const leftOut = /^main\.jsbundle$|(?:^|\/)(?:_CodeSignature\/|EXUpdates\.bundle\/app\.manifest$)/;

/** A module's path from the folder that holds it and the app: `../../a.png` is `a.png`. */
const withoutParents = (file: string): string => file.replace(/^(?:\.\.\/)+/, '');

/**
 * Whether Metro copied the file there for a module: `../../ui/icon.png` is in the app as
 * `assets/__ui/icon@2x.png`. An app may have files of its own in `assets/`.
 */
function isListedAsset(file: string, listed: ReadonlySet<string>): boolean {
  if (!file.startsWith('assets/')) return false;
  const name = file.replace(/^assets\/_*/, '').replace(/@[\d.]+x(?=\.\w+$)/, '');
  const folders = name.split('/');
  return folders.some((_folder, from) => listed.has(folders.slice(from).join('/')));
}

/** The first bytes of a program or library for one processor, or for several. */
const programs = new Set(['cffaedfe', 'cafebabe']);

const isProgram = (bytes: Buffer): boolean => programs.has(bytes.subarray(0, 4).toString('hex'));

/**
 * A program without its signature, its debug entries and its id, in which the linker writes when each
 * part of it was compiled. The code itself is left.
 */
async function withoutBuildTraces(file: string, exec: Exec, scratch: string): Promise<Buffer> {
  const copy = path.join(scratch, 'program');
  await copyFile(file, copy);
  await chmod(copy, 0o600);
  await exec('codesign', ['--remove-signature', copy]);
  await exec('xcrun', ['strip', '-S', '-no_uuid', copy]);
  return readFile(copy);
}

async function contentOf(file: string, exec: Exec, scratch: string): Promise<Buffer> {
  const bytes = await readFile(file).catch(async (error: unknown) => {
    // A link to a folder, as frameworks have for their versions, is what it points to.
    if ((error as { code?: unknown }).code !== 'EISDIR') throw error;
    return Buffer.from(await readlink(file));
  });
  if (!isProgram(bytes)) return bytes;
  // Without Xcode's tools two builds of the same source differ, and every story is captured.
  return withoutBuildTraces(file, exec, scratch).catch(() => bytes);
}

/**
 * A hash of each file of the native app at `appPath` that `modules`, the paths of the bundled ones,
 * does not cover, by its path in the app.
 */
export async function hashApp(
  appPath: string,
  modules: readonly string[],
  exec: Exec,
): Promise<Record<string, string>> {
  const listed = new Set(modules.map(withoutParents));
  const scratch = await mkdtemp(path.join(tmpdir(), 'targus-app-'));
  try {
    const hashes: Record<string, string> = {};
    for (const file of await listFiles(appPath)) {
      if (leftOut.test(file) || isListedAsset(file, listed)) continue;
      hashes[file] = shortHash(await contentOf(path.join(appPath, file), exec, scratch));
    }
    return hashes;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
