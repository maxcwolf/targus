import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { findAapt2, findAdb, listAvds, sdkFolders } from './android-sdk.adapter.ts';
import { ExecError, type Exec } from './exec.adapter.ts';

/** A machine that has only these programs. */
const having =
  (...programs: readonly string[]): Exec =>
  (file) =>
    programs.includes(file)
      ? Promise.resolve({ stdout: Buffer.from('Pixel_7\n'), stderr: '' })
      : Promise.reject(new ExecError(`${file} ENOENT`, ''));

let sdk: string;

beforeEach(async () => {
  sdk = await mkdtemp(path.join(tmpdir(), 'targus-sdk-'));
});

afterEach(async () => {
  await rm(sdk, { recursive: true, force: true });
});

describe('sdkFolders', () => {
  it('are ANDROID_HOME, then where Android Studio puts it', () => {
    expect(sdkFolders({ sdk: '/sdk' }, 'linux', '/home/me')).toEqual([
      '/sdk',
      '/home/me/Android/Sdk',
    ]);
    expect(sdkFolders({ sdk: undefined }, 'darwin', '/Users/me')).toEqual([
      '/Users/me/Library/Android/sdk',
    ]);
  });
});

describe('the programs of the Android SDK', () => {
  it('finds adb on the PATH, else in the SDK', async () => {
    const inSdk = path.join(sdk, 'platform-tools', 'adb');
    expect(await findAdb(having('adb', inSdk), [sdk])).toBe('adb');
    expect(await findAdb(having(inSdk), ['/none', sdk])).toBe(inSdk);
    await expect(findAdb(having(), [sdk])).rejects.toThrow(
      'adb not found: install Android Studio (SDK Platform-Tools), or set ANDROID_HOME',
    );
  });

  it('finds aapt2 of the newest build tools', async () => {
    for (const version of ['9.0.0', '36.0.0', '35.0.1']) {
      await mkdir(path.join(sdk, 'build-tools', version), { recursive: true });
    }
    const of = (version: string): string => path.join(sdk, 'build-tools', version, 'aapt2');
    expect(await findAapt2(having(of('9.0.0'), of('36.0.0')), [sdk])).toBe(of('36.0.0'));
    expect(await findAapt2(having(), ['/none', sdk])).toBeNull();
  });

  it('lists the emulators there are, if it can', async () => {
    expect(await listAvds(having('emulator'), [])).toEqual(['Pixel_7']);
    expect(await listAvds(having(), [sdk])).toEqual([]);
  });
});
