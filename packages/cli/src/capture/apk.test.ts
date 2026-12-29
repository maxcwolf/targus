import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ExecError, type Exec } from '../adapters/exec.adapter.ts';
import { checkApk, parseManifestTree, type CheckApkOptions } from './apk.ts';

const android = 'http://schemas.android.com/apk/res/android';

/** What `aapt2 dump xmltree` is documented to print, with these attributes of the application. */
const tree = (attributes: readonly string[] = [], target = '36'): string =>
  [
    `N: android=${android} (line=2)`,
    '  E: manifest (line=2)',
    '    A: package="co.example.app" (Raw: "co.example.app")',
    '      E: uses-sdk (line=7)',
    `        A: ${android}:targetSdkVersion(0x01010270)=${target}`,
    '      E: application (line=20)',
    `        A: ${android}:label(0x01010001)=@0x7f0e001c`,
    ...attributes.map((attribute) => `        A: ${android}:${attribute}`),
  ].join('\n');

const cleartext = (value: string): string => `usesCleartextTraffic(0x010104ec)=${value}`;
const securityConfig = 'networkSecurityConfig(0x01010527)=@0x7f120003';
const debuggable = 'debuggable(0x0101000f)=true';

describe('parseManifestTree', () => {
  it.each<[string, string, boolean]>([
    ['it is allowed', tree([cleartext('true')]), false],
    ['it is refused', tree([cleartext('false')]), true],
    ['nothing is said', tree(), true],
    ['nothing is said by an app for Android 8', tree([], '27'), false],
    ['a security config decides', tree([cleartext('false'), securityConfig]), false],
    ['it is something unknown', tree([cleartext('(type 0x12)0xffffffff')]), false],
    ['it cannot be read', 'error: failed to open', false],
  ])('knows whether the channel is blocked when %s', (_what, text, blocksCleartext) => {
    expect(parseManifestTree(text)).toEqual({ blocksCleartext, isDebuggable: false });
  });
});

let dir: string;
let apk: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-apk-'));
  apk = path.join(dir, 'app-release.apk');
  await writeFile(apk, 'PK');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** An SDK whose aapt2 reads this id and manifest; null for one that fails. */
function sdkWith(id: string | null, manifest: string | null, sdk = 36): CheckApkOptions {
  const exec: Exec = (_file, args) => {
    const text = args[1] === 'packagename' ? id : manifest;
    return text === null
      ? Promise.reject(new ExecError('aapt2 failed: not a zip', 'not a zip'))
      : Promise.resolve({ stdout: Buffer.from(`${text}\n`), stderr: '' });
  };
  return { exec, sdk, dir, aapt2: () => Promise.resolve('aapt2') };
}
const allowed = tree([cleartext('true')]);

describe('checkApk', () => {
  it('answers the application id in the APK', async () => {
    expect(await checkApk(apk, sdkWith('co.example.app', allowed))).toEqual({
      bundleId: 'co.example.app',
      isDebugBuild: false,
    });
  });

  it('refuses an app that may not connect, on an Android that would not let it', async () => {
    await expect(checkApk(apk, sdkWith('co.example.app', tree()))).rejects.toThrow(
      /^this APK may not open the unencrypted channel targus uses: set usesCleartextTraffic/,
    );
    await expect(checkApk(apk, sdkWith('co.example.app', tree(), 37))).resolves.toBeDefined();
    await expect(checkApk(apk, sdkWith('co.example.app', null))).resolves.toBeDefined();
  });

  it('tells a debug build, which needs Metro', async () => {
    const manifest = tree([cleartext('true'), debuggable]);
    const { isDebugBuild } = await checkApk(apk, sdkWith('co.example.app', manifest));
    expect(isDebugBuild).toBe(true);
  });
});

describe('checkApk refusals', () => {
  it('needs an id from the user without the build tools', async () => {
    const without = { ...sdkWith(null, null), aapt2: () => Promise.resolve(null) };
    await expect(checkApk(apk, without)).rejects.toThrow('set platforms.android.bundleId');
    expect(await checkApk(apk, { ...without, bundleId: 'co.mine' })).toEqual({
      bundleId: 'co.mine',
      isDebugBuild: false,
    });
  });

  it('refuses an id that is none, before a shell sees it', async () => {
    const options = { ...sdkWith(null, allowed), bundleId: 'co.example; reboot' };
    await expect(checkApk(apk, options)).rejects.toThrow('is not an Android application id');
  });

  it('refuses whatever is not one readable APK', async () => {
    const options = sdkWith(null, null);
    await mkdir(path.join(dir, 'folder.apk'));
    for (const [app, message] of [
      ['app-release.aab', 'Android takes one .apk: build it as https://github.com/maxcwolf/targ'],
      ['MyApp.app', 'Android takes one .apk'],
      ['missing.apk', 'does not exist'],
      ['folder.apk', 'is not a file'],
      ['app-release.apk', 'app-release.apk cannot be read as an APK'],
    ] as const) {
      await expect(checkApk(path.join(dir, app), options)).rejects.toThrow(message);
    }
  });

  it('names the script that builds it when the app has that', async () => {
    await mkdir(path.join(dir, 'scripts'));
    await writeFile(path.join(dir, 'scripts/build-android.sh'), '');

    await expect(checkApk(path.join(dir, 'missing.apk'), sdkWith(null, null))).rejects.toThrow(
      /missing\.apk does not exist: run `bash scripts\/build-android\.sh`$/,
    );
  });
});
