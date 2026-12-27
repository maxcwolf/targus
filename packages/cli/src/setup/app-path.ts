import path from 'node:path';

import { projectConfigFileNames } from '../project-config.ts';
import { firstFile, type AppFile } from './app-files.ts';
import { buildScriptPath, builtApp } from './ios-scripts.ts';
import { maskComments } from './source-text.ts';

/** Where the built app is, in the app's folder: the config and the two scripts have to agree. */
export interface AppPath {
  readonly path: string;
  /** The file that is there already and decides it, but not in a way that can be read. */
  readonly unreadIn: string | null;
  /** What the build script writes when that is not what the config names. */
  readonly otherInScript: string | null;
}

/** A path that a shell script can hold as it is. */
const plainApp = /^(?!\/)[\w.@+/-]+\.app$/;

/** `platforms.ios.app` of a config, in either of its two languages. */
function inConfig(file: AppFile | null): string | null {
  const named = maskComments(file?.text ?? '').matchAll(
    /\bapp['"]?\s*:\s*(['"`])((?:(?!\1).)+)\1/g,
  );
  // The other `app` of a config is the APK of `platforms.android`.
  const [app, ...others] = [...named]
    .map(([, , value = '']) => value)
    .filter((value) => !value.toLowerCase().endsWith('.apk'));
  return app !== undefined && others.length === 0 && plainApp.test(app)
    ? path.normalize(app)
    : null;
}

/** The one `.app` a build script names that is not what Xcode itself writes. */
function inScript(file: AppFile | null): string | null {
  const code = (file?.text ?? '').replace(/^\s*#.*$/gm, '');
  const named = code.match(/(?<![\w.@+/${}-])[\w.@+-][\w.@+/-]*\/[\w.@+-]+\.app(?![\w.])/g) ?? [];
  const own = new Set(named.filter((app) => !/derived|\bProducts\b/i.test(app)));
  const [app] = own;
  return app !== undefined && own.size === 1 ? path.normalize(app) : null;
}

/** What the files of an app that is set up in part say, a config before a build script. */
export async function findAppPath(root: string): Promise<AppPath> {
  const config = await firstFile(root, projectConfigFileNames);
  const script = await firstFile(root, [buildScriptPath]);
  const configured = inConfig(config);
  const written = inScript(script);
  if (configured !== null) {
    const otherInScript = written === configured ? null : written;
    return { path: configured, unreadIn: null, otherInScript };
  }
  if (written !== null) return { path: written, unreadIn: null, otherInScript: null };
  return { path: builtApp, unreadIn: (config ?? script)?.path ?? null, otherInScript: null };
}
