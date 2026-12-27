import { stat } from 'node:fs/promises';
import path from 'node:path';

import { TargusError } from '@targus/core';

import { findAapt2 } from '../adapters/android-sdk.adapter.ts';
import { ExecError, type Exec } from '../adapters/exec.adapter.ts';

/** What the guide says of building an app for a capture on Android. */
export const androidGuide = 'https://github.com/maxcwolf/targus/blob/main/docs/guide/android.md';

/** The script that the guide has the user save. */
export const androidBuildScript = 'scripts/build-android.sh';

/**
 * How the app in `dir` builds its APK, as an order: Gradle alone would leave out the variables that
 * open the channel. `otherwise` is said to an app without the script.
 */
export async function howToBuildApk(
  dir: string,
  otherwise = `build it as ${androidGuide}#3-build-the-apk shows`,
): Promise<string> {
  const script = await stat(path.join(dir, androidBuildScript)).catch(() => null);
  return script === null ? otherwise : `run \`bash ${androidBuildScript}\``;
}

function refuse(message: string): never {
  throw new TargusError('bad_request', message);
}

/** An Android package name. The id becomes part of a command for the device's shell. */
const applicationId = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;

/** What the manifest of an APK says that decides whether the channel can work. */
export interface ApkManifest {
  /** Android refuses the app an unencrypted connection, and nothing in it says otherwise. */
  readonly blocksCleartext: boolean;
  readonly isDebuggable: boolean;
}

/** The first Android whose apps may not open unencrypted connections unless they say so. */
const cleartextOffFrom = 28;
/** From here on an app may open one to its own device whatever its manifest says. */
const loopbackAllowedFrom = 37;

/**
 * Read what `aapt2 dump xmltree` prints of a manifest: `A: …:usesCleartextTraffic(0x…)=false`.
 * Anything in it that is not understood does not block the capture.
 */
export function parseManifestTree(tree: string): ApkManifest {
  const attribute = (name: string): string | undefined =>
    new RegExp(`:${name}\\([^)]*\\)=(\\S+)`).exec(tree)?.[1];
  const isManifest = /\bE: application\b/.test(tree);
  const cleartext = attribute('usesCleartextTraffic');
  const target = Number(attribute('targetSdkVersion') ?? cleartextOffFrom);
  const isOff = cleartext === 'false' || (cleartext === undefined && target >= cleartextOffFrom);
  return {
    // Android ignores the attribute of an app that has a network security config.
    blocksCleartext: isManifest && isOff && attribute('networkSecurityConfig') === undefined,
    isDebuggable: attribute('debuggable') === 'true',
  };
}

export interface CheckApkOptions {
  readonly exec: Exec;
  /** `--bundle-id`, in place of the one in the APK. */
  readonly bundleId?: string | undefined;
  /** The API level of the device; null when it does not say. */
  readonly sdk: number | null;
  /** The app's folder; this one when it is left out. */
  readonly dir?: string;
  readonly aapt2?: (exec: Exec) => Promise<string | null>;
}

export interface CheckedApk {
  readonly bundleId: string;
  /** It loads its JavaScript from Metro, so it may well not connect. */
  readonly isDebugBuild: boolean;
}

async function checkFile(app: string, buildHint: string): Promise<string> {
  const file = path.resolve(app);
  if (path.extname(file).toLowerCase() !== '.apk') {
    refuse(`--app ${app}: Android takes one .apk: ${buildHint}`);
  }
  const entry = await stat(file).catch(() => null);
  if (entry === null) refuse(`--app ${app} does not exist: ${buildHint}`);
  if (!entry.isFile()) refuse(`--app ${app} is not a file: ${buildHint}`);
  return file;
}

/** What aapt2 prints; null when it refuses the file, which then is no APK. */
async function dump(exec: Exec, aapt2: string, args: readonly string[]): Promise<string | null> {
  try {
    return (await exec(aapt2, ['dump', ...args])).stdout.toString('utf8').trim();
  } catch (error) {
    if (!(error instanceof ExecError)) throw error;
    return null;
  }
}

const cleartextOff =
  'this APK may not open the unencrypted channel targus uses: set usesCleartextTraffic for the ' +
  `capture build (${androidGuide}#2-allow-the-channel)`;

/** The application id in the APK. */
async function readId(file: string, exec: Exec, aapt2: string | null, buildHint: string) {
  if (aapt2 === null) {
    return refuse(
      'cannot read the application id of the APK: set platforms.android.bundleId, pass ' +
        '--bundle-id, or install the Android SDK Build-Tools',
    );
  }
  const id = await dump(exec, aapt2, ['packagename', file]);
  return id ?? refuse(`${path.basename(file)} cannot be read as an APK: ${buildHint}`);
}

/**
 * Check the APK of `--app` before anything slow, and answer its application id. An app that Android
 * would not let connect is refused here: later nothing says why it stays silent.
 */
export async function checkApk(app: string, options: CheckApkOptions): Promise<CheckedApk> {
  const { exec, sdk, dir = process.cwd(), aapt2: find = findAapt2 } = options;
  const buildHint = await howToBuildApk(dir);
  const file = await checkFile(app, buildHint);
  const aapt2 = await find(exec);
  const bundleId = options.bundleId ?? (await readId(file, exec, aapt2, buildHint));
  if (!applicationId.test(bundleId)) refuse(`"${bundleId}" is not an Android application id`);
  if (aapt2 === null) return { bundleId, isDebugBuild: false };
  // Only a help: what an APK is refused for has to have been read.
  const manifest = await dump(exec, aapt2, ['xmltree', '--file', 'AndroidManifest.xml', file]);
  const { blocksCleartext, isDebuggable } = parseManifestTree(manifest ?? '');
  if (blocksCleartext && sdk !== null && sdk < loopbackAllowedFrom) refuse(cleartextOff);
  return { bundleId, isDebugBuild: isDebuggable };
}
