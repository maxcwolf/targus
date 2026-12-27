import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { chromaticEntry, createFakeExec, expoAppFiles, writeAppDir } from './app-dir.fake.ts';
import { addCaptureMode } from './capture-mode.ts';
import { detectApp } from './detect-app.ts';
import { githubWorkflow, nativeFiles } from './github-workflow.ts';
import { planSetup } from './plan-setup.ts';

const repo = path.resolve(import.meta.dirname, '../../../..');
const docs = path.join(repo, 'docs/guide');

/** The files the guides show whole, for whoever sets an Expo app up by hand. */
describe('the guides show what init writes', () => {
  it.each([
    ['ci-github-actions.md', '.github/workflows/targus.yml', 'yaml'],
    ['prepare-your-app.md', 'scripts/build-ios-sim.sh', 'sh'],
    ['prepare-your-app.md', 'scripts/bundle-js.sh', 'sh'],
  ])('%s has %s', async (page, name, language) => {
    const { exec } = createFakeExec({});
    const app = await detectApp(await writeAppDir(expoAppFiles), exec);
    const { changes } = await planSetup(app, exec, '1.2.3');
    const file = changes.find((change) => change.path === name)?.after ?? 'not written';

    const guide = await readFile(path.join(docs, page), 'utf8');

    expect(guide).toContain(`\`\`\`${language}\n${file}\`\`\`\n`);
  });

  it('coming-from-chromatic.md has the entry file that works for both', async () => {
    const guide = await readFile(path.join(docs, 'coming-from-chromatic.md'), 'utf8');

    expect(guide.replace(/^ *\/\/.*\n/gm, '')).toContain(addCaptureMode(chromaticEntry));
  });
});

/** What the steps are called, when they run and what they use, without what differs on purpose. */
const outlineOf = (yaml: string): string[] =>
  [...yaml.matchAll(/^ *(?:- )?((?:name|uses|run): .+|.*steps\.app\.outputs.*)$/gm)]
    .map(([, line = '']) => line.replace("if: inputs.platform == 'ios' && ", 'if: '))
    .filter((line) => !line.endsWith('|') && !/^uses: actions\/(?:checkout|setup-node)/.test(line));

/** action.yml and the CircleCI guide have the job a second time, for whoever does not take ours. */
describe('the other ways to run the job of init', () => {
  it('is the same steps in action.yml', async () => {
    const { exec } = createFakeExec({});
    const app = await detectApp(await writeAppDir(expoAppFiles), exec);
    const job = githubWorkflow(app, 'build/Storybook.app').split('- run: npm ci\n')[1] ?? '';
    const action = await readFile(path.join(repo, 'action.yml'), 'utf8');

    const steps = outlineOf(action.split('  steps:\n')[1] ?? '');

    // The action runs `targus run` in a block, and names the images after the app.
    const ours = outlineOf(job).filter(
      (line) => !/^run: npx targus run|^name: targus-ios$/.test(line),
    );
    expect(steps.filter((line) => !/^name: (?:Name the images|\$)/.test(line))).toEqual(ours);
    expect(steps).toContain('name: Name the images');
    expect(job).toContain('--connect-timeout 120000');
    expect(action).toContain('--connect-timeout 120000');
  });

  it.each(['scripts/native-key.sh', 'docs/guide/ci-circleci.md'])(
    '%s builds a bare app again for the same files',
    async (file) => {
      const text = await readFile(path.join(repo, file), 'utf8');

      expect(nativeFiles.filter((pattern) => !text.includes(`'${pattern}'`))).toEqual([]);
    },
  );
});
