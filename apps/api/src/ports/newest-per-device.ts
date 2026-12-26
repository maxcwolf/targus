import type { BuildRecord } from './build-repository.ts';

type CapturedOn = Pick<BuildRecord, 'device' | 'appearance'>;

/**
 * Whether two builds of a commit are runs of the same capture, so that the later one replaces the
 * earlier. The appearance tells a light from a dark run of a CLI that sends no target for either.
 */
export function isSameCapture(a: CapturedOn, b: CapturedOn): boolean {
  return a.device === b.device && a.appearance === b.appearance;
}

/** The first build of each device and appearance in `builds`, which are newest first. */
export function newestPerDevice(builds: readonly BuildRecord[]): BuildRecord[] {
  return builds.filter(
    (build, index) => builds.findIndex((other) => isSameCapture(other, build)) === index,
  );
}

/** As `newestPerDevice`, of builds of several platforms and targets. */
export function newestPerCapture(builds: readonly BuildRecord[]): BuildRecord[] {
  return builds.filter(
    (build, index) =>
      builds.findIndex(
        (other) =>
          other.platform === build.platform &&
          other.target === build.target &&
          isSameCapture(other, build),
      ) === index,
  );
}
