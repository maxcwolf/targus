import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { ExecError } from '../adapters/exec.adapter.ts';
import {
  createFakeExec,
  expoAppFiles,
  packageJson,
  without,
  writeAppDir,
} from '../setup/app-dir.fake.ts';
import { unpublishedVersion } from '../setup/required-packages.ts';
import { runInit, type InitCommandOptions } from './init.ts';

interface InitRun {
  readonly answer?: boolean | null;
  readonly options?: InitCommandOptions;
  readonly answers?: Record<string, string | Error>;
  readonly version?: string;
}

async function init(
  files: Readonly<Record<string, string>>,
  { answer = true, options = {}, answers = {}, version = '1.2.3' }: InitRun = {},
) {
  const root = await writeAppDir(files);
  const { exec, calls } = createFakeExec(answers);
  const lines: string[] = [];
  let asked = 0;
  const error = await runInit(options, {
    cwd: root,
    exec,
    version,
    log: (line) => lines.push(line),
    confirm: () => {
      asked += 1;
      return Promise.resolve(answer);
    },
  }).then(
    () => null,
    (caught: unknown) => caught,
  );
  const hasConfig = (await readdir(root)).includes('targus.config.ts');
  return { root, error, asked, hasConfig, output: lines.join('\n'), calls };
}

describe('targus init', () => {
  it('shows what it found and every change, and makes them after a yes', async () => {
    const { root, output, asked, hasConfig } = await init(expoAppFiles);

    expect(asked).toBe(1);
    expect(hasConfig).toBe(true);
    expect(output).toContain('Expo app with Storybook 10.7.1 on the device (.rnstorybook)');
    expect(output).toContain(
      'opens Storybook when it starts (App.tsx, bundled with EXPO_PUBLIC_STORYBOOK_ENABLED=true)',
    );
    expect(output).toContain('default branch main, which is a guess');
    expect(output).toContain('create  targus.config.ts');
    expect(output).toContain('-   decorators: [withTheme],');
    expect(output).toContain('+   decorators: [withTheme, withTargus],');
    expect(await readFile(path.join(root, '.rnstorybook/preview.tsx'), 'utf8')).toContain(
      '[withTheme, withTargus]',
    );
  });

  it('ends with the commands to the first build', async () => {
    const { output } = await init(expoAppFiles);

    expect(output).toContain('Next:\n  1. bash scripts/build-ios-sim.sh\n');
    expect(output).toContain('2. npx targus run\n');
    expect(output).toMatch(/in the settings of your project on the\s+targus server, under Tokens/);
    expect(output).toContain('`npx targus doctor`');
    expect(output).toContain('the secret TARGUS_TOKEN and the variable TARGUS_API_URL');
    expect(output).not.toContain('Until the packages are on npm');
  });

  it('changes nothing after a no', async () => {
    const { error, output, hasConfig } = await init(expoAppFiles, { answer: false });

    expect(error).toBeNull();
    expect(output).toMatch(/Nothing was changed\.$/);
    expect(hasConfig).toBe(false);
  });

  it('fails without a terminal to ask on, unless --yes', async () => {
    const refused = await init(expoAppFiles, { answer: null });
    const agreed = await init(expoAppFiles, { answer: null, options: { yes: true } });

    expect(String(refused.error)).toContain('pass --yes');
    expect(refused.hasConfig).toBe(false);
    expect(agreed).toMatchObject({ error: null, asked: 0, hasConfig: true });
  });
});

describe('targus init for an app that needs more', () => {
  it('installs the packages, and the browser of a web capture, before it writes', async () => {
    const { calls, hasConfig } = await init(
      {
        'package.json': packageJson({ devDependencies: { storybook: '10' } }),
        '.storybook/main.ts': '',
        'yarn.lock': '__metadata:',
      },
      { answers: { 'yarn add': '', 'npx playwright-core': '' } },
    );

    expect(calls.slice(-2)).toEqual([
      'yarn add -D -E @targus/cli@1.2.3 playwright-core',
      'npx playwright-core install chromium',
    ]);
    expect(hasConfig).toBe(true);
  });

  it('writes nothing when an install fails', async () => {
    const files = without(expoAppFiles, 'node_modules/@targus/react-native/package.json');
    const { error, hasConfig } = await init(files, {
      answers: { 'npm install': new ExecError('E404', 'E404') },
    });

    expect(String(error)).toContain(
      '`npm install -D -E @targus/react-native@1.2.3` failed, and no file was written',
    );
    expect(hasConfig).toBe(false);
  });

  it('lists what it leaves to the user, and what CI needs until npm has the packages', async () => {
    const { output } = await init(
      { ...expoAppFiles, '.rnstorybook/preview.tsx': 'export default make();' },
      { version: unpublishedVersion },
    );

    expect(output).toContain(
      'You have to do this yourself:\n  - .rnstorybook/preview.tsx: add withTargus last',
    );
    expect(output).toContain('Next, after what is listed above');
    expect(output).toMatch(
      /Until the packages are on npm.* in https:\/\/\S+\/docs\/guide\/ci-github-actions\.md/s,
    );
  });
});

describe('targus init and Android', () => {
  it('says in the end where it is described', async () => {
    const { output } = await init(expoAppFiles);
    expect(output).toMatch(/Android can be captured too, in beta: http.*docs\/guide\/android\.md/);
  });

  it('names no iOS script for an app that is captured on Android alone', async () => {
    const config = packageJson({ platforms: { android: { app: 'build/app-release.apk' } } });
    const { output } = await init({ ...expoAppFiles, 'targus.config.json': config });

    expect(output).not.toMatch(/build-ios-sim|bundle-js|Storybook\.app/);
    expect(output).toContain('1. bash scripts/build-android.sh');
  });
});
