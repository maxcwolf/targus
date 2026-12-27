import path from 'node:path';

import { storyParametersEvent } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import { checkAppBundle } from '../capture/app-bundle.ts';
import { newerSource } from '../capture/newer-source.ts';
import type { ProjectConfig } from '../project-config.ts';
import { findAppPath } from '../setup/app-path.ts';
import { firstFile, installedVersion, readBytes, sourceNames } from '../setup/app-files.ts';
import { hasDecorator } from '../setup/decorator.ts';
import type { DetectedApp } from '../setup/detect-app.ts';
import { buildScriptPath, bundleScriptPath } from '../setup/ios-scripts.ts';
import { listsMetroModules } from '../setup/only-changed.ts';
import { ok, problem, reasonOf, warning, type Check, type Finding } from './check.ts';

/** What the checks of the app's own files look at. */
export interface AppCheckInput {
  readonly app: DetectedApp;
  readonly config: ProjectConfig | null;
  readonly exec: Exec;
}

const major = (version: string): number => Number(/^\d+/.exec(version)?.[0] ?? Number.NaN);

/** Storybook 10 on the device, and the package with the decorator, both installed. */
export const checkPackages =
  ({ app }: AppCheckInput): Check =>
  async () => {
    const { onDevice, root, targus, packageManager } = app;
    if (onDevice === null) {
      const fix = 'add it with `npm create storybook@latest` (choose React Native)';
      return problem('this app has no Storybook on the device (@storybook/react-native)', fix);
    }
    if (major(onDevice.version) < 10) {
      const what = `Storybook ${onDevice.version} on the device: targus needs 10 or later`;
      return problem(what, 'npx storybook@latest upgrade');
    }
    if ((await installedVersion(root, '@storybook/react-native')) === null) {
      return problem('the dependencies are not installed', `${packageManager.name} install`);
    }
    if ((await installedVersion(root, '@targus/react-native')) === null) {
      return problem('@targus/react-native is not installed', `${targus} init`);
    }
    return ok(`Storybook ${onDevice.version} on the device, with @targus/react-native`);
  };

/** The decorator is what tells targus that a story is on screen, or threw. */
export const checkDecorator =
  ({ app }: AppCheckInput): Check =>
  async () => {
    if (app.onDevice === null) return null;
    const preview = await firstFile(app.root, sourceNames(app.onDevice.configDir, 'preview'));
    if (preview !== null && hasDecorator(preview.text)) {
      return ok(`${preview.path} has the withTargus decorator`);
    }
    const file = preview?.path ?? path.join(app.onDevice.configDir, 'preview.tsx');
    return problem(`${file} does not use the withTargus decorator`, `${app.targus} init`);
  };

/** `--only-changed` without the list of the bundler captures everything, on every run. */
export const checkMetroList =
  ({ app, config }: AppCheckInput): Check =>
  () => {
    const isOn = config?.onlyChanged !== undefined && config.onlyChanged !== false;
    if (!isOn || (app.metro !== null && listsMetroModules(app.metro.text))) {
      return Promise.resolve(null);
    }
    const what =
      'onlyChanged is on, and metro.config does not use withTargusMetro: every story is captured';
    return Promise.resolve(warning(what, `${app.targus} init`));
  };

/** An app that is not there: also when its build script puts it somewhere else. */
async function missingApp({ app }: AppCheckInput, what: string): Promise<Finding> {
  const { path: configured, otherInScript } = await findAppPath(app.root);
  if (otherInScript === null) return problem(what, `bash ${buildScriptPath}`);
  return problem(
    `the targus config names ${configured}, and ${buildScriptPath} writes ${otherInScript}`,
    'name the same path in both',
  );
}

/** The built app: there, a Release build with its JavaScript in it, and that with Storybook in. */
export const checkBuiltApp =
  (input: AppCheckInput): Check =>
  async () => {
    const { config, exec, app } = input;
    const settings = config?.platforms?.ios;
    if (settings?.app === undefined) return null;
    const shown = path.relative(app.root, settings.app);
    try {
      await checkAppBundle(settings.app, { exec, bundleId: settings.bundleId });
    } catch (error) {
      const what = reasonOf(error).replace(`--app ${settings.app}`, shown);
      return missingApp(input, what.replace(/: pass the \.app .*$/, ''));
    }
    const bundle = path.join(settings.app, 'main.jsbundle');
    const code = await readBytes(bundle);
    if (code === null) {
      const what = `${shown} has no JavaScript in it: it is not a Release build`;
      return problem(what, `bash ${buildScriptPath}`);
    }
    if (!code.includes(storyParametersEvent)) {
      const what = `${shown} was built without Storybook or without the withTargus decorator`;
      return problem(what, `bash ${bundleScriptPath}`);
    }
    const changed = await newerSource({ dir: app.root, built: bundle, platform: 'ios' }, exec);
    if (changed === null) return ok(`${shown} is built, with Storybook in its JavaScript`);
    return warning(`${shown} is older than ${changed}`, `bash ${bundleScriptPath}`);
  };
