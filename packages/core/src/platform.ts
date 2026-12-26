import type { Build } from './contracts/build.ts';

/**
 * The name of the check a build reports under: `targus/<platform>` (ADR 0036), so an iOS build
 * keeps the `targus/ios` that branch protection may already require, with the build's target after
 * it when it has one, as in `targus/ios (dark)` (ADR 0056).
 */
export function checkRunName({ platform, target }: Pick<Build, 'platform' | 'target'>): string {
  return target === '' ? `targus/${platform}` : `targus/${platform} (${target})`;
}

/**
 * The pixel ratio that shows a build's captures at actual size (ADR 0036): the one the build
 * recorded, else 1 for web (one image pixel per CSS pixel) and 3 for a device (the iPhone scale
 * of every build made before the ratio was recorded).
 */
export function displayPixelRatio(build: Pick<Build, 'platform' | 'pixelRatio'>): number {
  return build.pixelRatio ?? (build.platform === 'web' ? 1 : 3);
}
