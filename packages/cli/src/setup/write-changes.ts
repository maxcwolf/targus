import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { TargusError } from '@targus/core';

import { readText } from './app-files.ts';
import type { FileChange } from './plan-builder.ts';

async function requireUnchanged(root: string, changes: readonly FileChange[]): Promise<void> {
  for (const change of changes) {
    if ((await readText(path.join(root, change.path))) === change.before) continue;
    throw new TargusError(
      'conflict',
      `${change.path} changed while targus init was waiting: nothing was written, run it again`,
    );
  }
}

/** Put the files back as they were, the last one first. */
async function undo(root: string, written: readonly FileChange[]): Promise<void> {
  for (const { path: name, before } of [...written].reverse()) {
    const file = path.join(root, name);
    if (before === null) await rm(file, { force: true });
    else await writeFile(file, before);
  }
}

/**
 * Write the plan's files, all of them or none: when one changed since the plan was shown nothing is
 * written, and when one cannot be written the others are put back.
 */
export async function writeChanges(root: string, changes: readonly FileChange[]): Promise<void> {
  await requireUnchanged(root, changes);
  const written: FileChange[] = [];
  let current = '';
  try {
    for (const change of changes) {
      current = change.path;
      const file = path.join(root, change.path);
      await mkdir(path.dirname(file), { recursive: true });
      if (change.before === null) {
        // `wx`: never over a file that appeared in the meantime, which is not ours to undo either.
        await writeFile(file, change.after, { flag: 'wx' });
        written.push(change);
      } else {
        // Undone also when only a part of it could be written.
        written.push(change);
        await writeFile(file, change.after);
      }
    }
  } catch (error) {
    await undo(root, written);
    const why = error instanceof Error ? error.message : String(error);
    const message = `cannot write ${current}, so no file was changed: ${why}`;
    throw new TargusError('bad_request', message, { cause: error });
  }
}
