import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { addFiles, writeAppDir } from './app-dir.fake.ts';
import { writeChanges } from './write-changes.ts';

const changes = [
  { path: 'preview.tsx', before: 'old\n', after: 'new\n', why: '' },
  { path: 'targus.config.ts', before: null, after: 'config\n', why: '' },
  { path: 'scripts/bundle-js.sh', before: null, after: 'bundle\n', why: '' },
];

const read = (root: string, file: string): Promise<string> =>
  readFile(path.join(root, file), 'utf8');

describe('writeChanges', () => {
  it('writes every file, and the folders they need', async () => {
    const root = await writeAppDir({ 'preview.tsx': 'old\n' });
    await writeChanges(root, changes);

    expect(await read(root, 'preview.tsx')).toBe('new\n');
    expect(await read(root, 'scripts/bundle-js.sh')).toBe('bundle\n');
  });

  it('writes nothing when a file changed since the plan', async () => {
    const root = await writeAppDir({ 'preview.tsx': 'old\n', 'scripts/bundle-js.sh': 'mine' });

    await expect(writeChanges(root, changes)).rejects.toThrow(
      'scripts/bundle-js.sh changed while targus init was waiting: nothing was written',
    );
    await expect(read(root, 'targus.config.ts')).rejects.toThrow('ENOENT');
    expect(await read(root, 'scripts/bundle-js.sh')).toBe('mine');
  });

  it('puts back what it wrote when a later file cannot be written', async () => {
    const root = await writeAppDir({ 'preview.tsx': 'old\n' });
    await addFiles(root, { scripts: 'a file where the folder should be' });

    await expect(writeChanges(root, changes)).rejects.toThrow(
      /^cannot write scripts\/bundle-js\.sh, so no file was changed: EEXIST/,
    );
    expect(await read(root, 'preview.tsx')).toBe('old\n');
    await expect(read(root, 'targus.config.ts')).rejects.toThrow('ENOENT');
  });
});
