import type { BuildRecord } from './build-repository.ts';

type CapturedOn = Pick<BuildRecord, 'device' | 'appearance'>;

/**
 * Whether two builds of a commit are runs of the same capture, so that the later one replaces the
 * earlier. The appearance tells a light from a dark run of a CLI that sends no target for either.
 */
export function isSameCapture(a: CapturedOn, b: CapturedOn): boolean {
  return a.device === b.device && a.appearance === b.appearance;
}

/**
 * Whether `newer` stands for a build of the same capture too. A partial build does only when that one
 * had its results first: what waits there was carried over to it (still-waiting.ts). A build that is
 * still capturing does not yet.
 */
export function replaces(newer: BuildRecord, older: BuildRecord): boolean {
  if (!isSameCapture(newer, older) || newer.status === 'in_progress') return false;
  if (!newer.partial) return true;
  const [at, before] = [newer.completedAt, older.completedAt];
  return at !== null && before !== null && Date.parse(at) >= Date.parse(before);
}

/**
 * The builds of a commit that say how it stands, out of all of them, newest first: the newest of each
 * device and appearance, and any that this one does not replace.
 */
export function newestPerDevice(builds: readonly BuildRecord[]): BuildRecord[] {
  return builds.filter((build, i) => !builds.slice(0, i).some((newer) => replaces(newer, build)));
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
