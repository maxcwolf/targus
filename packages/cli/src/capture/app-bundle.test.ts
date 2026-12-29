import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ExecError, type Exec } from '../adapters/exec.adapter.ts';
import { writeFakeApp } from './app-bundle.fake.ts';
import { appDeviceFamilies, checkAppBundle, firstIosRefusing } from './app-bundle.ts';

let dir: string;
let app: string;

/** An `Exec` that answers plutil with `stdout`, or fails with `error`. */
function plutil(answer: string | Error): Exec {
  return () =>
    answer instanceof Error
      ? Promise.reject(answer)
      : Promise.resolve({ stdout: Buffer.from(answer), stderr: '' });
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-app-bundle-'));
  app = await writeFakeApp(path.join(dir, 'ExampleApp.app'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('checkAppBundle', () => {
  it("answers the plist's bundle id, or --bundle-id without reading the plist", async () => {
    expect(await checkAppBundle(app, { exec: plutil('co.example\n') })).toBe('co.example');
    const never = plutil(new Error('plutil should not run'));
    expect(await checkAppBundle(app, { exec: never, bundleId: 'co.given' })).toBe('co.given');
  });

  it('says so when plutil prints no bundle id', async () => {
    await expect(checkAppBundle(app, { exec: plutil('\n') })).rejects.toThrow(
      'its Info.plist has no CFBundleIdentifier',
    );
  });

  it('leaves a plutil that is not installed, and a path it cannot stat, to their own errors', async () => {
    const missing = new ExecError('plutil failed: spawn plutil ENOENT', '');
    await expect(checkAppBundle(app, { exec: plutil(missing) })).rejects.toBe(missing);

    const file = path.join(dir, 'file');
    await writeFile(file, '');
    await expect(
      checkAppBundle(path.join(file, 'X.app'), { exec: plutil('co.example') }),
    ).rejects.toMatchObject({ code: 'ENOTDIR' });
  });
});

describe('what an app says of where it runs', () => {
  const broken = new ExecError('plutil failed', 'no such key');

  it('names the device families, if it does', async () => {
    expect(await appDeviceFamilies(app, plutil('[1,2]'))).toEqual([1, 2]);
    expect(await appDeviceFamilies(app, plutil('[]'))).toBeNull();
    expect(await appDeviceFamilies(app, plutil(broken))).toBeNull();
  });

  it('is not launched by iOS 27 when built with its SDK and without scenes', async () => {
    const plist = (sdk: string, scenes = '') =>
      `<dict>\n\t<key>DTPlatformVersion</key>\n\t<string>${sdk}</string>\n${scenes}</dict>`;
    const scenes = '<key>UIApplicationSceneManifest</key><dict/>';

    expect(await firstIosRefusing(app, plutil(plist('27.2')))).toBe(27);
    expect(await firstIosRefusing(app, plutil(plist('27.2', scenes)))).toBeNull();
    expect(await firstIosRefusing(app, plutil(plist('26.2')))).toBeNull();
    expect(await firstIosRefusing(app, plutil(broken))).toBeNull();
  });
});
