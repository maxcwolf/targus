import path from 'node:path';

import type { Exec } from '../adapters/exec.adapter.ts';
import { howToBuildApk } from '../capture/apk.ts';
import { newerSource, type BuiltFrom } from '../capture/newer-source.ts';
import { isStorybookUrl } from '../capture/storybook-dir.ts';
import { readText } from '../setup/app-files.ts';
import { bundleScriptPath } from '../setup/ios-scripts.ts';
import type { PreparedTarget } from './prepare-target.ts';

/** The file of a build that is written last, and how to write it again. */
interface Built {
  readonly shown: string;
  readonly built: string;
  readonly platform: BuiltFrom['platform'];
  readonly refresh: string;
}

async function builtOf({ target }: PreparedTarget, dir: string): Promise<Built | null> {
  if (target.kind === 'ios') {
    const hasScript = (await readText(path.join(dir, bundleScriptPath))) !== null;
    return {
      shown: path.relative(dir, path.resolve(dir, target.app)),
      platform: 'ios',
      built: path.join(target.app, 'main.jsbundle'),
      refresh: hasScript ? `run \`bash ${bundleScriptPath}\`` : 'bundle its JavaScript again',
    };
  }
  if (target.kind === 'android') {
    return {
      shown: path.relative(dir, path.resolve(dir, target.app)),
      platform: 'android',
      built: target.app,
      refresh: await howToBuildApk(dir, 'build the APK again'),
    };
  }
  if (target.kind === 'dir' || isStorybookUrl(target.storybook)) return null;
  return {
    shown: path.relative(dir, path.resolve(dir, target.storybook)),
    platform: 'web',
    built: path.join(target.storybook, 'index.json'),
    refresh: 'build the Storybook again',
  };
}

/**
 * A warning for each build that is older than the source beside it. targus captures what was built,
 * so somebody who changed a story and forgot to build it sees no change, and nothing says why.
 */
export async function staleBuilds(
  prepared: readonly PreparedTarget[],
  dir: string,
  exec: Exec,
): Promise<string[]> {
  const warnings = new Set<string>();
  for (const target of prepared) {
    const built = await builtOf(target, dir);
    const changed = built === null ? null : await newerSource({ dir, ...built }, exec);
    if (built === null || changed === null) continue;
    warnings.add(
      `warning: ${changed} was changed after ${built.shown} was built, so this run does not ` +
        `show it: ${built.refresh} and run targus again`,
    );
  }
  return [...warnings];
}
