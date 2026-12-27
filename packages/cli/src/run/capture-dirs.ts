import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { TargusError } from '@targus/core';

import {
  clearCapture,
  hasCaptureManifest,
  readCaptureManifest,
  type CaptureManifest,
} from '../capture/manifest.ts';
import type { CapturePlatformName } from '../project-config.ts';
import type { AndroidTarget } from './android-targets.ts';
import type { IosTarget } from './ios-targets.ts';
import type { DirTarget, WebTarget } from './run-targets.ts';
import { optional, refuse } from './target-flags.ts';

async function foldersIn(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map(({ name }) => name);
}

/** The capture directories `dir` stands for: itself, or the ones a run of several left in it. */
async function captureDirs(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const name of (await foldersIn(dir)).sort()) {
    const child = path.join(dir, name);
    if (await hasCaptureManifest(child)) found.push(child);
  }
  // When there is none, reading `dir` says what is wrong with it.
  if (found.length === 0) return [dir];
  if (!(await hasCaptureManifest(dir))) return found;
  // One of them is older, and nothing says which.
  throw new TargusError(
    'bad_request',
    `${dir} is a capture, and holds others (${found.map((child) => path.basename(child)).join(', ')}): ` +
      'pass one of them, or remove what an earlier run left',
  );
}

/** What a capture of several is called: `ios`, `ios-ipad` or `web`, also its directory in `--out`. */
export function captureName({ kind, buildTarget }: IosTarget | AndroidTarget | WebTarget): string {
  return kind === 'ios' && buildTarget !== undefined ? `${kind}-${buildTarget}` : kind;
}

/**
 * Forget what earlier captures of several devices left in `out`, before another of the platforms `kinds`:
 * also that of a device that is no longer captured, which `--from-capture` would publish for a commit
 * it is not of. A capture of another platform stays: it may be the other half of the same build.
 */
export async function forgetCaptures(
  out: string,
  kinds: readonly CapturePlatformName[],
): Promise<void> {
  await clearCapture(out);
  const isOfKind = (name: string): boolean =>
    kinds.some((kind) => name === kind || name.startsWith(`${kind}-`));
  for (const name of await foldersIn(out)) {
    if (isOfKind(name)) await clearCapture(path.join(out, name));
  }
}

/** What a capture is published under when no flag says it. */
export function capturedTarget({ target, device }: CaptureManifest['summary']): string {
  return target ?? (device.appearance === 'dark' ? 'dark' : '');
}

function checkOneEach(dirs: readonly { dir: string; scope: string }[]): void {
  for (const [at, { dir, scope }] of dirs.entries()) {
    const other = dirs.slice(0, at).find((one) => one.scope === scope);
    if (other === undefined) continue;
    throw new TargusError(
      'bad_request',
      `${other.dir} and ${dir} are captures for the same platform and target: publish one of ` +
        'them alone',
    );
  }
}

/**
 * The captures of `--from-capture`, each to be published as a build of its own (ADR 0069): the
 * directory itself, or every one directly in it, as `--out` of a run of several devices leaves them.
 */
export async function expandCaptures(target: DirTarget): Promise<DirTarget[]> {
  const dirs = await captureDirs(target.dir);
  const [first, second] = dirs;
  if (first === undefined || second === undefined) return [{ ...target, dir: first ?? target.dir }];
  if (target.buildTarget !== undefined || target.deviceName !== undefined) {
    const flag = target.buildTarget === undefined ? '--device-name' : '--target';
    refuse(`${flag} is for one capture, and ${target.dir} holds ${dirs.length}: name one of them`);
  }
  const scoped: { dir: string; scope: string }[] = [];
  for (const dir of dirs) {
    const { summary } = await readCaptureManifest(path.resolve(dir));
    scoped.push({ dir, scope: `${summary.platform} ${capturedTarget(summary)}` });
  }
  checkOneEach(scoped);
  return dirs.map((dir) => ({ kind: 'dir', dir, ...optional('platform', target.platform) }));
}
