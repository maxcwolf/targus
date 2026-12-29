import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { addFiles, createFakeExec, expoAppFiles, without, writeAppDir } from './app-dir.fake.ts';
import { detectApp } from './detect-app.ts';
import { githubWorkflow } from './github-workflow.ts';

/** The workflow of an Expo app in `apps/mobile`, with a lockfile there or at the top. */
async function monorepoWorkflow(lockfile: 'in the app' | 'at the top'): Promise<string> {
  const isInApp = lockfile === 'in the app';
  const top = await writeAppDir(isInApp ? {} : { 'package-lock.json': '{}' });
  const root = path.join(top, 'apps/mobile');
  await addFiles(root, isInApp ? expoAppFiles : without(expoAppFiles, 'package-lock.json'));
  const { exec } = createFakeExec({
    '--show-toplevel': `${top}\n`,
    '--show-prefix': 'apps/mobile/\n',
  });
  return githubWorkflow(await detectApp(root, exec), 'build/Storybook.app');
}

describe('githubWorkflow in a monorepo', () => {
  it('runs in the app, and installs where the lockfile is', async () => {
    const workflow = await monorepoWorkflow('at the top');

    expect(workflow).toContain('working-directory: apps/mobile\n');
    expect(workflow).toContain('path: apps/mobile/build/Storybook.app\n');
    expect(workflow).toContain('- run: npm ci\n        working-directory: .\n');
  });

  it('installs in the app when that has a lockfile of its own', async () => {
    expect(await monorepoWorkflow('in the app')).toContain('- run: npm ci\n\n');
  });
});

describe('githubWorkflow', () => {
  it('leaves out pull requests from forks only, so a merge queue gets its check', async () => {
    const { exec } = createFakeExec({});
    const app = await detectApp(await writeAppDir(expoAppFiles), exec);

    expect(githubWorkflow(app, 'build/Storybook.app')).toContain(
      "if: github.event_name != 'pull_request' || " +
        'github.event.pull_request.head.repo.full_name == github.repository\n',
    );
  });
});
