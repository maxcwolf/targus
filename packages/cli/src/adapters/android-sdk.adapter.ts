import { readdir } from 'node:fs/promises';
import { homedir, platform } from 'node:os';
import path from 'node:path';

import { TargusError } from '@targus/core';

import { androidEnv, type AndroidEnv } from '../config.ts';
import type { Exec } from './exec.adapter.ts';

/** Where Android Studio puts the SDK when nobody says otherwise, by operating system. */
const defaultSdks: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: ['Library', 'Android', 'sdk'],
  win32: ['AppData', 'Local', 'Android', 'Sdk'],
};

/** The folders the Android SDK may be in, the first first. */
export function sdkFolders(
  { sdk }: Pick<AndroidEnv, 'sdk'> = androidEnv(),
  system = platform(),
  home = homedir(),
): string[] {
  const usual = path.join(home, ...(defaultSdks[system] ?? ['Android', 'Sdk']));
  return [...new Set([sdk ?? usual, usual])];
}

/** The first of `programs` that runs with `args`; null when none does. */
async function firstThatRuns(
  programs: readonly string[],
  args: readonly string[],
  exec: Exec,
): Promise<{ readonly program: string; readonly output: string } | null> {
  for (const program of programs) {
    const ran = await exec(program, args).catch(() => null);
    if (ran !== null) return { program, output: ran.stdout.toString('utf8') };
  }
  return null;
}

/** `adb`: the one on the PATH, else the SDK's. */
export async function findAdb(exec: Exec, folders = sdkFolders()): Promise<string> {
  const programs = ['adb', ...folders.map((sdk) => path.join(sdk, 'platform-tools', 'adb'))];
  const found = await firstThatRuns(programs, ['version'], exec);
  if (found !== null) return found.program;
  throw new TargusError(
    'bad_request',
    'adb not found: install Android Studio (SDK Platform-Tools), or set ANDROID_HOME',
  );
}

const newestFirst = (a: string, b: string): number =>
  b.localeCompare(a, undefined, { numeric: true });

/** `aapt2` of the newest build tools in the SDK, which reads an APK; null when there is none. */
export async function findAapt2(exec: Exec, folders = sdkFolders()): Promise<string | null> {
  const programs: string[] = [];
  for (const sdk of folders) {
    const tools = path.join(sdk, 'build-tools');
    const versions = await readdir(tools).catch(() => []);
    programs.push(...versions.sort(newestFirst).map((one) => path.join(tools, one, 'aapt2')));
  }
  return (await firstThatRuns(programs, ['version'], exec))?.program ?? null;
}

/** The names of the emulators that could be started; none when the `emulator` tool is not found. */
export async function listAvds(exec: Exec, folders = sdkFolders()): Promise<string[]> {
  const programs = ['emulator', ...folders.map((sdk) => path.join(sdk, 'emulator', 'emulator'))];
  const listed = await firstThatRuns(programs, ['-list-avds'], exec);
  // It may print a line about itself first: a name has only these characters.
  return (listed?.output ?? '').split(/\r?\n/).filter((line) => /^[\w.()-]+$/.test(line));
}
