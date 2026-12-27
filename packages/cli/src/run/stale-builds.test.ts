import { utimes } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createFakeExec, writeAppDir } from '../setup/app-dir.fake.ts';
import type { PreparedTarget } from './prepare-target.ts';
import { staleBuilds } from './stale-builds.ts';

const prepared = (target: object): PreparedTarget => ({ target }) as unknown as PreparedTarget;

/** An app built long ago for both platforms, whose `src/Button.tsx` was just changed. */
async function changedApp(files: Record<string, string> = {}) {
  const built = ['build/A.app/main.jsbundle', 'storybook-static/index.json'];
  const root = await writeAppDir({
    'src/Button.tsx': '',
    ...Object.fromEntries(built.map((file) => [file, ''])),
    ...files,
  });
  for (const file of built) await utimes(path.join(root, file), 1, 1);
  const { exec } = createFakeExec({ 'ls-files': 'src/Button.tsx\0' });
  const ios = prepared({ kind: 'ios', app: path.join(root, 'build/A.app') });
  const web = prepared({ kind: 'web', storybook: path.join(root, 'storybook-static') });
  return { root, exec, ios, web };
}

describe('staleBuilds', () => {
  it('says once for an app, and once for a Storybook, what is not in it', async () => {
    const { root, exec, ios, web } = await changedApp({ 'scripts/bundle-js.sh': '' });

    expect(await staleBuilds([ios, ios, web], root, exec)).toEqual([
      'warning: src/Button.tsx was changed after build/A.app was built, so this run does not show ' +
        'it: run `bash scripts/bundle-js.sh` and run targus again',
      'warning: src/Button.tsx was changed after storybook-static was built, so this run does not ' +
        'show it: build the Storybook again and run targus again',
    ]);
  });

  it('does not name a script the app does not have', async () => {
    const { root, exec, ios } = await changedApp();

    expect((await staleBuilds([ios], root, exec))[0]).toContain('bundle its JavaScript again');
  });

  it('has nothing to say of a Storybook on a server, or of images', async () => {
    const { root, exec } = await changedApp();
    const targets = [
      prepared({ kind: 'web', storybook: 'https://storybook.example' }),
      prepared({ kind: 'dir', dir: root }),
    ];

    expect(await staleBuilds(targets, root, exec)).toEqual([]);
  });
});
