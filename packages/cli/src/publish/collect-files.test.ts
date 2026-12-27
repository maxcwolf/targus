import { mkdir, mkdtemp, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { maxProjectFileBytes } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sha256Hex } from '../capture/png.ts';
import { collectFiles } from './collect-files.ts';
import { writeBuiltStorybook } from './storybook-dir.fake.ts';

let parent: string;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), 'targus-publish-'));
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

const pathsOf = async (dir: string) => (await collectFiles(dir)).files.map((file) => file.path);

describe('collectFiles', () => {
  it('names every file by its path, hash and size, in the order of the paths', async () => {
    const { files, leftOut } = await collectFiles(
      await writeBuiltStorybook(parent, { 'empty.txt': '' }),
    );

    expect(files.map(({ path: name, hash, size }) => ({ name, hash, size }))).toEqual([
      { name: 'assets/iframe-1.js', hash: sha256Hex(Buffer.from('export {}')), size: 9 },
      { name: 'empty.txt', hash: sha256Hex(Buffer.from('')), size: 0 },
      { name: 'iframe.html', hash: sha256Hex(Buffer.from('<p>preview</p>')), size: 14 },
      expect.objectContaining({ name: 'index.json' }),
    ]);
    expect(leftOut).toEqual([]);
  });

  it('leaves out the module list of --only-changed, which names the source files', async () => {
    const dir = await writeBuiltStorybook(parent, {
      'targus-modules.json': '{}',
      'data/targus-modules.json': '{}',
    });

    expect(await pathsOf(dir)).toEqual([
      'assets/iframe-1.js',
      'data/targus-modules.json',
      'iframe.html',
      'index.json',
    ]);
  });

  it('leaves out source maps, dotfiles and what is in a dot directory', async () => {
    const dir = await writeBuiltStorybook(parent, {
      'assets/iframe-1.js.map': '{}',
      '.env': 'SECRET=1',
      '.cache/x.js': '',
    });

    expect(await pathsOf(dir)).toEqual(['assets/iframe-1.js', 'iframe.html', 'index.json']);
  });
});

describe('collectFiles and links', () => {
  it('follows a link inside the directory, and leaves out one that leads out of it', async () => {
    const dir = await writeBuiltStorybook(parent);
    const outside = path.join(path.dirname(dir), 'storybook-static-secrets');
    await mkdir(outside);
    await writeFile(path.join(outside, 'key.txt'), 'secret');
    await symlink(path.join(dir, 'iframe.html'), path.join(dir, 'page.html'));
    await symlink(path.join(outside, 'key.txt'), path.join(dir, 'key.txt'));
    await symlink(outside, path.join(dir, 'more'));
    await symlink(path.join(dir, 'nowhere'), path.join(dir, 'broken'));

    const { files, leftOut } = await collectFiles(dir);

    expect(files.map((file) => file.path)).toEqual([
      ...['assets/iframe-1.js', 'iframe.html', 'index.json', 'page.html'],
    ]);
    expect([...leftOut].sort()).toEqual(['broken', 'key.txt', 'more']);
  });

  it('leaves out a link to what is not published by its own name', async () => {
    const dir = await writeBuiltStorybook(parent, {
      '.env': 'SECRET=1',
      '.git/config': '',
      '.git/hooks/x': '',
      'assets/a.js.map': '{}',
    });
    await symlink('.env', path.join(dir, 'env.txt'));
    await symlink('.git', path.join(dir, 'gitdir'));
    await symlink(path.join('.git', 'hooks'), path.join(dir, 'hooks'));
    await symlink('a.js.map', path.join(dir, 'assets', 'a.txt'));

    const { files, leftOut } = await collectFiles(dir);

    expect(files.map((file) => file.path)).toEqual([
      ...['assets/iframe-1.js', 'iframe.html', 'index.json'],
    ]);
    expect([...leftOut].sort()).toEqual(['assets/a.txt', 'env.txt', 'gitdir', 'hooks']);
  });

  it('ends at a link to a directory it is in, and takes a directory that is a link', async () => {
    const dir = await writeBuiltStorybook(parent);
    await symlink(path.join(dir, 'assets'), path.join(dir, 'assets', 'again'));
    const link = `${dir}-link`;
    await symlink(dir, link);

    expect(await pathsOf(link)).toEqual(['assets/iframe-1.js', 'iframe.html', 'index.json']);
  });
});

describe('collectFiles limits', () => {
  it('names the file that is too large', async () => {
    const dir = await writeBuiltStorybook(parent, { 'intro.mp4': '' });
    await truncate(path.join(dir, 'intro.mp4'), maxProjectFileBytes + 1024 * 1024);

    await expect(collectFiles(dir)).rejects.toThrow(
      `cannot publish the Storybook in ${dir}: intro.mp4 is 26.0 MB, and a file may have 25.0 MB`,
    );
  });

  it('refuses more than the server takes in all, and more files', async () => {
    const heavy = await writeBuiltStorybook(
      parent,
      Object.fromEntries(Array.from({ length: 7 }, (_, index) => [`${index}.bin`, ''])),
    );
    for (let index = 0; index < 7; index += 1) {
      await truncate(path.join(heavy, `${index}.bin`), maxProjectFileBytes);
    }
    const many = await writeBuiltStorybook(
      parent,
      Object.fromEntries(Array.from({ length: 1998 }, (_, index) => [`${index}.txt`, ''])),
    );

    await expect(collectFiles(heavy)).rejects.toThrow('it is 175.0 MB, and may have 150.0 MB');
    await expect(collectFiles(many)).rejects.toThrow('it has 2001 files, and may have 2000');
    // Some 2,000 files take longer than the usual 5 s on a busy machine.
  }, 30_000);

  it('refuses a name that no address can have', async () => {
    const dir = await writeBuiltStorybook(parent, { 'a\\b.js': '' });

    await expect(collectFiles(dir)).rejects.toThrow(/the name of "a\\\\b.js" is too long or has/);
  });
});
