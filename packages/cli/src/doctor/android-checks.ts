import path from 'node:path';

import { newerSource } from '../capture/newer-source.ts';
import { androidGuide, howToBuildApk } from '../capture/apk.ts';
import type { PrepareDeps } from '../run/prepare-target.ts';
import { optional } from '../run/target-flags.ts';
import { firstFile, sourceNames } from '../setup/app-files.ts';
import { channelOptions } from '../setup/capture-mode.ts';
import type { AppCheckInput } from './app-checks.ts';
import { ok, problem, reasonOf, warning, type Check, type Finding } from './check.ts';

/** `isTargus()` reads what iOS launches an app with, so on Android the channel would stay closed. */
export const checkAndroidSwitch =
  ({ app }: AppCheckInput): Check =>
  async () => {
    if (app.onDevice === null) return null;
    const entry = await firstFile(app.root, sourceNames(app.onDevice.configDir, 'index'));
    if (entry === null || channelOptions(entry.text)?.isIosOnly !== true) return null;
    const what = `${entry.path} opens the channel when isTargus() is true, which it never is on Android`;
    return problem(what, `use a variable of the build: ${androidGuide}#1-open-the-channel`);
  };

/** What `targus run` stops at, with the file and what to do as in the other findings. */
async function describeFailure(error: unknown, apk: string, root: string): Promise<Finding> {
  const howToBuild = await howToBuildApk(root);
  const what = reasonOf(error).replace(`--app ${apk}`, path.relative(root, apk));
  if (!what.endsWith(`: ${howToBuild}`)) throw error;
  return problem(what.slice(0, -howToBuild.length - 2), howToBuild);
}

/** The emulator that runs, and the APK for it: what `targus run` checks before a capture. */
export const checkAndroidApp =
  ({ app, config, exec }: AppCheckInput, checkAndroid: PrepareDeps['checkAndroid']): Check =>
  async () => {
    const { app: apk, bundleId, device } = config?.platforms?.android ?? {};
    if (apk === undefined) {
      const what = 'the targus config does not say where the Android app is';
      return problem(what, "add app: 'build/app-release.apk' to platforms.android");
    }
    const { root } = app;
    const target = { app: apk, ...optional('bundleId', bundleId), ...optional('device', device) };
    const checked = await checkAndroid(target, exec).catch((error: unknown) =>
      describeFailure(error, apk, root),
    );
    if ('level' in checked) return checked;
    const shown = path.relative(root, apk);
    const howToBuild = await howToBuildApk(root);
    if (checked.isDebugBuild) {
      const what = `${shown} is a debug build, which loads its JavaScript from Metro`;
      return warning(what, howToBuild);
    }
    const changed = await newerSource({ dir: root, built: apk, platform: 'android' }, exec);
    if (changed === null) return ok(`the emulator ${checked.name} runs, and ${shown} is built`);
    return warning(`${shown} is older than ${changed}`, howToBuild);
  };

/** Nobody has captured on Android with this yet, and doctor is not to say `Ready` without it. */
export const checkAndroidBeta: Check = () =>
  Promise.resolve(
    warning('Android support is beta', `read ${androidGuide}#what-is-not-verified first`),
  );
