import { TargusError } from '@targus/core';

import { installedVersion } from './app-files.ts';
import type { DetectedApp } from './detect-app.ts';
import { guides } from './guides.ts';

/** A version of this CLI that was never published, so neither were the packages beside it. */
export const unpublishedVersion = '0.0.0';

/** The packages a capture needs and the app does not have. */
async function missingPackages(app: DetectedApp): Promise<string[]> {
  const { dependencies, devDependencies, scripts } = app.packageJson;
  const isMissing = async (name: string): Promise<boolean> =>
    !(name in dependencies || name in devDependencies) &&
    (await installedVersion(app.root, name)) === null;
  const missing: string[] = [];
  if (scripts.targus === undefined && (await isMissing('@targus/cli'))) missing.push('@targus/cli');
  if (app.onDevice !== null && (await isMissing('@targus/react-native'))) {
    missing.push('@targus/react-native');
  }
  if (app.web !== null && (await isMissing('playwright-core'))) missing.push('playwright-core');
  return missing;
}

const majorOf = (version: string): number => Number(/^\d+/.exec(version)?.[0] ?? Number.NaN);

function requireStorybook10({ onDevice }: DetectedApp): void {
  if (onDevice === null || !(majorOf(onDevice.version) < 10)) return;
  throw new TargusError(
    'bad_request',
    `targus needs @storybook/react-native 10 or later, and this app has ${onDevice.version}: ` +
      'upgrade with `npx storybook@latest upgrade`, then run this again',
  );
}

/** A package at the version of this CLI, since the two are released together. */
function atVersion(name: string, version: string): string {
  return name.startsWith('@targus/') ? `${name}@${version}` : name;
}

function requirePublished(missing: readonly string[], version: string): void {
  const own = missing.filter((name) => name.startsWith('@targus/'));
  if (version !== unpublishedVersion || own.length === 0) return;
  throw new TargusError(
    'bad_request',
    `this app does not have ${own.join(' and ')}, which are not on npm yet: add them from a ` +
      `checkout as ${guides}/prepare-your-app.md#1-install-the-packages shows, then run this again`,
  );
}

/**
 * What to install, each at the version it needs. An error when the app's Storybook is too old, or
 * when the packages cannot come from npm yet.
 */
export async function packagesToInstall(app: DetectedApp, version: string): Promise<string[]> {
  requireStorybook10(app);
  const missing = await missingPackages(app);
  requirePublished(missing, version);
  return missing.map((name) => atVersion(name, version));
}
