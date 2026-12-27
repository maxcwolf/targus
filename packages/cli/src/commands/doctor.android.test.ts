import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { Exec } from '../adapters/exec.adapter.ts';
import { checkApk } from '../capture/apk.ts';
import type { DoctorCommandDeps } from './doctor.ts';
import { doctor, findings, type Broken } from './doctor.fake.ts';

const checked = {
  ...{ serial: 'emulator-5554', name: 'Pixel 7', bundleId: 'co.example.app', notes: [] },
  isDebugBuild: false,
};
const checkAndroid: DoctorCommandDeps['checkAndroid'] = () => Promise.resolve(checked);

const noExec: Exec = () => Promise.reject(new Error('nothing is run here'));

const configured = (android: object): Record<string, string> => ({
  'targus.config.json': JSON.stringify({ platforms: { android } }),
});

const readyAndroid: Broken = {
  files: { ...configured({ app: 'build/app-release.apk' }), 'build/app-release.apk': 'PK' },
  deps: { checkAndroid },
};

const beta: unknown = expect.stringContaining('Android support is beta');

describe('targus doctor, for Android', () => {
  it('finds the emulator and the APK, and never calls a beta ready', async () => {
    const { exitCode, output } = await doctor(readyAndroid);

    expect(output).toContain('the emulator Pixel 7 runs, and build/app-release.apk is built');
    expect(output).toContain('warning  Android support is beta');
    expect(output).not.toMatch(/PROBLEM|Ready|iOS capture/);
    expect(exitCode).toBe(0);
  });

  it('reports what the run would stop at', async () => {
    const { exitCode, output } = await doctor({ files: readyAndroid.files ?? {} });

    expect(output).toContain('PROBLEM  no Android emulator is running');
    expect(exitCode).toBe(1);
  });

  it('says that isTargus() does not open the channel there', async () => {
    const entry = 'view.getStorybookUI({ enableWebsockets: isTargus(), onDeviceUI: false });\n';
    const files = { ...readyAndroid.files, '.rnstorybook/index.tsx': entry };

    expect(await findings({ ...readyAndroid, files })).toEqual([
      expect.stringMatching(/when isTargus\(\) is true, which it never is on Android -> use a var/),
      beta,
    ]);
  });

  it('asks for the app when the config does not name it', async () => {
    expect(await findings({ ...readyAndroid, files: configured({}) })).toEqual([
      expect.stringContaining('does not say where the Android app is'),
      beta,
    ]);
  });

  it('warns of an APK that is older than the source', async () => {
    const mac = { 'ls-files': 'App.tsx\0' };
    const old = { ...readyAndroid, mac, age: 'build/app-release.apk' };

    expect(await findings(old)).toEqual([
      expect.stringMatching(/^build\/app-release\.apk is older than App\.tsx -> build it as http/),
      beta,
    ]);
  });
});

/** `readyAndroid` with other files. */
const withFiles = (files: Record<string, string>): Broken => ({
  ...readyAndroid,
  files: { ...readyAndroid.files, ...files },
});

describe('targus doctor, for an Android app that would never connect', () => {
  const entry = (options: string) =>
    withFiles({
      '.rnstorybook/index.tsx': `view.getStorybookUI({ enableWebsockets: true, ${options} });\n`,
    });

  it('finds an app that opens on its own first screen', async () => {
    expect(await findings(withFiles({ 'App.tsx': 'export default App;\n' }))).toEqual([
      expect.stringContaining('found nothing that opens Storybook when the app starts'),
      beta,
    ]);
  });

  it('finds a build script that does not say what opens Storybook', async () => {
    const script = { 'scripts/build-android.sh': './gradlew :app:assembleRelease\n' };
    expect(await findings(withFiles(script))).toEqual([
      expect.stringMatching(/^scripts\/build-android\.sh does not set EXPO_PUBLIC_STORYBOOK_ENAB/),
      beta,
    ]);
  });

  it('finds another address, and takes that of the emulator for this machine', async () => {
    expect(await findings(entry("host: '192.168.1.5'"))).toEqual([
      expect.stringContaining("connects to '192.168.1.5', and targus listens on localhost only"),
      beta,
    ]);
    expect(await findings(entry("host: '10.0.2.2'"))).toEqual([beta]);
  });

  it('finds a port that something else listens on', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    const found = await findings({ ...readyAndroid, deps: { checkAndroid, port } });
    server.close();

    expect(found).toEqual([expect.stringContaining(`port ${port}, where the app conn`), beta]);
  });
});

describe('targus doctor and an APK that will not do', () => {
  it('warns of a debug build', async () => {
    const deps = { checkAndroid: () => Promise.resolve({ ...checked, isDebugBuild: true }) };
    expect(await findings({ ...readyAndroid, deps })).toEqual([
      expect.stringMatching(/^build\/app-release\.apk is a debug build, .* -> build it as http/),
      beta,
    ]);
  });

  it('names the file as the config does, and the script that builds it', async () => {
    const script = 'export EXPO_PUBLIC_STORYBOOK_ENABLED=true\n';
    const missing: Broken = {
      ...withFiles({ 'scripts/build-android.sh': script }),
      deps: {
        checkAndroid: async ({ app }) => ({
          ...checked,
          ...(await checkApk(app, { exec: noExec, sdk: null, dir: path.resolve(app, '../..') })),
        }),
      },
      without: ['build/app-release.apk'],
    };

    expect(await findings(missing)).toEqual([
      'build/app-release.apk does not exist -> run `bash scripts/build-android.sh`',
      beta,
    ]);
  });
});
