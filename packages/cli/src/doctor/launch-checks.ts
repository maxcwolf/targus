import path from 'node:path';

import { defaultPort as usualPort } from '../adapters/simulators.adapter.ts';
import { firstFile, readText, sourceNames, type AppFile } from '../setup/app-files.ts';
import { addCaptureMode, channelOptions } from '../setup/capture-mode.ts';
import { describeOpening } from '../setup/describe-setup.ts';
import type { DetectedApp } from '../setup/detect-app.ts';
import { guides } from '../setup/guides.ts';
import { buildScriptPath, bundleScriptPath, setsChannelAddress } from '../setup/ios-scripts.ts';
import type { AppCheckInput } from './app-checks.ts';
import { ok, problem, warning, type Check, type Finding } from './check.ts';

// Whether the app will be in Storybook, connected to targus, once it is launched. What goes wrong
// here shows only as a timeout, after the build and the start of a simulator.

const entryOf = ({ root, onDevice }: DetectedApp): Promise<AppFile | null> =>
  onDevice === null
    ? Promise.resolve(null)
    : firstFile(root, sourceNames(onDevice.configDir, 'index'));

interface Unset {
  readonly script: string;
  readonly name: string;
}

/** A script that makes the bundle and does not set one of `names`; null when there is none. */
async function findUnset(
  root: string,
  names: readonly string[],
  scripts: readonly string[] = [buildScriptPath, bundleScriptPath],
): Promise<Unset | null> {
  for (const script of scripts) {
    const text = await readText(path.join(root, script));
    const name = text === null ? undefined : names.find((one) => !text.includes(one));
    if (name !== undefined) return { script, name };
  }
  return null;
}

const notSet = ({ script, name }: Unset, so: string, value = 'true'): Finding =>
  problem(`${script} does not set ${name}, ${so}`, `add to it: export ${name}=${value}`);

/**
 * Something opens Storybook when the app starts, and the scripts, those for iOS when they are left
 * out, bundle the app for it.
 */
export const checkOpening =
  ({ app }: AppCheckInput, scripts?: readonly string[]): Check =>
  async () => {
    const { onDevice, opening, root } = app;
    if (onDevice === null) return null;
    if (opening.openedBy === null) {
      const what = `found ${describeOpening(opening)}: without that a capture ends in a timeout`;
      const fix = `make it do so: ${guides}/prepare-your-app.md#open-storybook-when-the-app-starts`;
      return warning(what, fix);
    }
    const unset = await findUnset(root, Object.keys(opening.switches), scripts);
    if (unset === null) return ok(`the app ${describeOpening(opening)}`);
    return notSet(unset, 'which the app reads', opening.switches[unset.name]);
  };

const captureOptions =
  'pass enableWebsockets: isTargus(), onDeviceUI: !isTargus() and ' +
  'shouldPersistSelection: !isTargus() to getStorybookUI';

/** The app's own switch for the channel, which only a variable of the build can be checked for. */
async function checkOwnSwitch(root: string, entry: AppFile): Promise<Finding | null> {
  const own = channelOptions(entry.text)?.ownSwitch ?? null;
  if (own === null) return null;
  if (own.variable === null) {
    const what = `${entry.path} opens the channel when \`${own.source}\` is true, which doctor cannot tell`;
    return warning(what, 'use enableWebsockets: isTargus() from @targus/react-native');
  }
  const unset = await findUnset(root, [own.variable]);
  return unset === null ? null : notSet(unset, 'which opens the channel to targus');
}

/** Without its websocket channel the app never connects, and every capture ends in a timeout. */
export const checkCaptureMode =
  ({ app }: AppCheckInput): Check =>
  async () => {
    if (app.onDevice === null) return null;
    const entry = await entryOf(app);
    const fixed = entry === null ? null : addCaptureMode(entry.text);
    if (entry === null || fixed === null) {
      const what = `cannot tell whether ${app.onDevice.configDir}/index turns on websockets`;
      return warning(what, captureOptions);
    }
    if (fixed !== entry.text) {
      const what = `${entry.path} does not show the story alone, over Storybook's websocket channel, during a capture`;
      return problem(what, `${app.targus} init`);
    }
    return (
      (await checkOwnSwitch(app.root, entry)) ?? ok(`${entry.path} opens the channel targus uses`)
    );
  };

/** An address of the entry file's own, which wins over all that targus and the scripts can set. */
function checkOwnAddress({ path: file, text }: AppFile, allowed?: RegExp): Finding | null {
  const { host = null, port = null } = channelOptions(text) ?? {};
  if (host !== null && allowed?.test(host) !== true) {
    const what = `${file} connects to ${host}, and targus listens on localhost only`;
    return problem(what, `remove host from ${file}`);
  }
  if (port === null || port === usualPort) return null;
  const what = `${file} connects to port ${port}, and targus listens on ${usualPort}`;
  return warning(what, `remove port from ${file}, or pass --port ${port} to targus`);
}

/** The app calls the address targus listens on: this Mac, and the usual port. */
export const checkChannelAddress =
  ({ app }: AppCheckInput): Check =>
  async () => {
    const entry = await entryOf(app);
    const own = entry === null ? null : checkOwnAddress(entry);
    if (own !== null || !setsChannelAddress(app)) return own;
    const unset = await findUnset(app.root, ['STORYBOOK_WS_HOST']);
    const so = 'so the app can call the address that metro.config sets instead of targus';
    return unset === null ? null : notSet(unset, so, 'localhost');
  };

/** What an emulator calls the machine it runs on, and Storybook's default on Android. */
const hostOfEmulator = /^(['"`])10\.0\.2\.2\1$/;

/** `checkChannelAddress` on Android, whose build has no script of targus's own. */
export const checkAndroidAddress =
  ({ app }: AppCheckInput): Check =>
  async () => {
    const entry = await entryOf(app);
    return entry === null ? null : checkOwnAddress(entry, hostOfEmulator);
  };

/** The port the app connects to. */
export async function appPort(app: DetectedApp): Promise<number | null> {
  const entry = await entryOf(app);
  return entry === null ? null : (channelOptions(entry.text)?.port ?? null);
}
