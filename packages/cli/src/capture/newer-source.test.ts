import { utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createFakeExec, writeAppDir } from '../setup/app-dir.fake.ts';
import { newerSource } from './newer-source.ts';

const hour = 3600;

/** An app whose bundle was written at some time, and these files so many hours after it. */
async function changedAt(
  hours: Record<string, number>,
  platform: 'ios' | 'web' = 'ios',
): Promise<string | null> {
  const names = Object.keys(hours);
  const root = await writeAppDir(
    Object.fromEntries(['main.jsbundle', ...names].map((name) => [name, ''])),
  );
  for (const [name, at] of Object.entries({ 'main.jsbundle': 0, ...hours })) {
    const time = (100 + at) * hour;
    await utimes(path.join(root, name), time, time);
  }
  const { exec } = createFakeExec({ 'ls-files': ['deleted.ts', ...names].join('\0') });
  return newerSource({ dir: root, built: path.join(root, 'main.jsbundle'), platform }, exec);
}

describe('newerSource', () => {
  it('names the source file that was changed last, after the build', async () => {
    expect(await changedAt({ 'src/A.tsx': 1, 'src/B.stories.tsx': 3, 'src/C.js': 2 })).toBe(
      'src/B.stories.tsx',
    );
    expect(await changedAt({ 'src/A.tsx': -1 })).toBeNull();
  });

  it('does not count what no story is made of', async () => {
    const later = [
      'README.md',
      'src/A.test.tsx',
      'src/types.d.ts',
      'targus.config.ts',
      '.rnstorybook/storybook.requires.ts',
      'scripts/release.js',
    ];

    expect(await changedAt(Object.fromEntries(later.map((name) => [name, 1])))).toBeNull();
  });

  it('knows the Storybook of the device from the one for the web', async () => {
    const both = { '.rnstorybook/preview.tsx': 1, '.storybook/preview.ts': 2 };

    expect(await changedAt(both)).toBe('.rnstorybook/preview.tsx');
    expect(await changedAt(both, 'web')).toBe('.storybook/preview.ts');
  });

  it('says nothing without a build, or without git', async () => {
    const root = await writeAppDir({ 'main.jsbundle': '' });
    const { exec } = createFakeExec({});

    const newer = (name: string) =>
      newerSource({ dir: root, built: path.join(root, name), platform: 'ios' }, exec);

    expect(await newer('none')).toBeNull();
    expect(await newer('main.jsbundle')).toBeNull();
  });
});
