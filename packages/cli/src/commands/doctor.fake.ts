import { rm, utimes } from 'node:fs/promises';
import path from 'node:path';

import { TargusError, type CurrentProjectResponse } from '@targus/core';

import type { BrowserSession } from '../adapters/chromium.adapter.ts';
import { loadConfig } from '../config.ts';
import { loadProjectConfig } from '../project-config.ts';
import { defaultPrepareDeps } from '../run/prepare-deps.ts';
import { createFakeTargusApi } from '../run/targus-api.fake.ts';
import { fakeSimulators } from '../run/this-mac.fake.ts';
import { createFakeExec, expoAppFiles, writeAppDir } from '../setup/app-dir.fake.ts';
import { runDoctor, type DoctorCommandDeps, type DoctorCommandOptions } from './doctor.ts';

const project: CurrentProjectResponse['project'] = {
  ...(await createFakeTargusApi().currentProject()).project,
  name: 'my-app',
  repo: 'my-org/my-app',
  defaultBranch: 'main',
};

/** Test-only: an app that a first build can be made of, as init and the two scripts leave it. */
export const readyApp = {
  ...expoAppFiles,
  '.rnstorybook/preview.tsx': 'const preview = { decorators: [withTargus] };\n',
  '.rnstorybook/index.tsx':
    'view.getStorybookUI({ onDeviceUI: false, enableWebsockets: true, shouldPersistSelection: false });\n',
  'targus.config.json': JSON.stringify({
    platforms: { ios: { app: 'build/Storybook.app', devices: ['iPhone 16'] } },
  }),
  'build/Storybook.app/Info.plist': '<plist/>',
  'build/Storybook.app/main.jsbundle': 'emit("targus/storyParameters")',
};

const readyMac: Record<string, string | Error> = {
  'xcodebuild -version': 'Xcode 26.2\nBuild version 17C52\n',
  'simctl list': JSON.stringify(fakeSimulators),
  plutil: 'co.example\n',
  'rev-parse HEAD': 'a'.repeat(40),
  '--is-shallow-repository': 'false',
  'remote get-url': 'git@github.com:my-org/my-app.git',
  '--verify --quiet origin/main': 'b'.repeat(40),
};

const env = { TARGUS_TOKEN: 'tgs_secret', TARGUS_API_URL: 'https://targus.example' };

const browser = { browser: 'chromium 141', close: () => Promise.resolve() } as BrowserSession;

/** What is wrong with the app, the Mac or the server of a test. */
export interface Broken {
  readonly files?: Record<string, string>;
  readonly without?: readonly string[];
  /** A file that was written long before the others. */
  readonly age?: string;
  readonly mac?: Record<string, string | Error>;
  readonly env?: Record<string, string>;
  readonly currentProject?: () => Promise<CurrentProjectResponse>;
  readonly options?: Partial<DoctorCommandOptions>;
  readonly deps?: Partial<DoctorCommandDeps>;
}

/** Run `targus doctor` on an app that is ready but for what is `broken`. */
export async function doctor(broken: Broken = {}) {
  const root = await writeAppDir({ ...readyApp, ...broken.files });
  for (const file of broken.without ?? []) await rm(path.join(root, file), { recursive: true });
  if (broken.age !== undefined) await utimes(path.join(root, broken.age), 1, 1);
  const lines: string[] = [];
  const api = createFakeTargusApi();
  const currentProject = broken.currentProject ?? (() => Promise.resolve({ project }));
  const exitCode = await runDoctor(
    {
      loadConfig: () => loadConfig(broken.env ?? env),
      loadProjectConfig: () => loadProjectConfig({ cwd: root }),
      ...broken.options,
    },
    {
      cwd: root,
      exec: createFakeExec({ ...broken.mac, ...readyMac, ...broken.mac }).exec,
      platform: 'darwin',
      port: 0,
      readAppPlatforms: defaultPrepareDeps.readAppPlatforms,
      checkAndroid: () =>
        Promise.reject(new TargusError('bad_request', 'no Android emulator is running')),
      log: (line) => lines.push(line),
      createApi: () => ({ ...api, currentProject }),
      launchBrowser: () => Promise.resolve(browser),
      ...broken.deps,
    },
  );
  return { exitCode, output: lines.join('\n') };
}

/** The problems and warnings of a run, each as `what -> fix`. */
export async function findings(broken: Broken): Promise<string[]> {
  const { output } = await doctor(broken);
  return [...output.matchAll(/(?:PROBLEM|warning) {2}([^]*?)\n +fix: (.*)/g)].map(
    ([, what, fix]) => `${what} -> ${fix}`,
  );
}
