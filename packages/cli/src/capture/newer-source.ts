import { stat } from 'node:fs/promises';
import path from 'node:path';

import type { Exec } from '../adapters/exec.adapter.ts';

/** Source files that a story can be made of: not tests, types, or what the tools around it read. */
const isSource = (file: string): boolean =>
  /\.[cm]?[jt]sx?$/.test(file) &&
  !/\.d\.[cm]?ts$|\.(?:test|spec)\.|\.config\.|storybook\.requires\./.test(file) &&
  !/(?:^|\/)(?:__tests__|e2e|scripts)\//.test(file);

/** The folder of the other Storybook, which is not in what this platform captures. */
const otherStorybook = {
  ios: '.storybook/',
  android: '.storybook/',
  web: '.rnstorybook/',
} as const;

const modifiedAt = (file: string): Promise<number | null> =>
  stat(file).then(
    ({ mtimeMs }) => mtimeMs,
    () => null,
  );

export interface BuiltFrom {
  /** The app's folder. */
  readonly dir: string;
  /** The file of the build that is written last. */
  readonly built: string;
  readonly platform: keyof typeof otherStorybook;
}

/**
 * The source file of the app in `dir` that was changed last, if that was after `built` was written:
 * then the change is not in what a capture shows. Null when there is none, or when git cannot list
 * the files. Not for CI, where a checkout gives every file the time of the job.
 */
export async function newerSource(
  { dir, built, platform }: BuiltFrom,
  exec: Exec,
): Promise<string | null> {
  const builtAt = await modifiedAt(built);
  if (builtAt === null) return null;
  const args = ['-C', dir, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'];
  const listed = await exec('git', args).then(
    ({ stdout }) => stdout.toString('utf8').split('\0'),
    () => [],
  );
  let newest = { file: null as string | null, at: builtAt };
  const isOther = (file: string): boolean => file.startsWith(otherStorybook[platform]);
  for (const file of listed.filter((name) => isSource(name) && !isOther(name))) {
    const at = await modifiedAt(path.join(dir, file));
    if (at !== null && at > newest.at) newest = { file, at };
  }
  return newest.file;
}
