import path from 'node:path';

import { createFakeClock, createFakeIdGenerator } from '@targus/core';

import { InterruptedError } from '../capture/interrupt.ts';
import type { GitMetadata } from '../adapters/git.adapter.ts';
import { writeFixtureCapture } from '../fixtures/fixture-capture.ts';
import type { TargusApi } from '../run/targus-api.ts';
import { fakeMac } from '../run/this-mac.fake.ts';
import type { DeviceOptions } from './capture-device.ts';
import type { DeviceRequest } from './capture-devices.ts';
import type { RunCommandDeps, RunCommandOptions } from './run.ts';

/** Test-only: the commit that is checked out, and where it left the base branch. */
export const headSha = 'a'.repeat(40);
export const mergeBaseSha = 'b'.repeat(40);

/** Test-only: a checkout of `headSha`, which contains `merged` too, on the branch `feature/x`. */
export function fakeGit(base = 'main', merged?: string): GitMetadata {
  const refs = [`origin/${base}`, ...(merged === undefined ? [] : [merged])];
  return {
    headSha: () => Promise.resolve(headSha),
    currentBranch: () => Promise.resolve('feature/x'),
    folder: () => Promise.resolve(''),
    filesAt: () => Promise.resolve([]),
    isShallow: () => Promise.resolve(false),
    headParents: () => Promise.resolve([]),
    fetchBase: () => Promise.resolve(),
    resolveCommit: (ref) => Promise.resolve(refs.includes(ref) ? mergeBaseSha : null),
    mergeBase: (ref) => Promise.resolve(ref === merged ? merged : mergeBaseSha),
    firstParentAncestors: () => Promise.resolve(['c'.repeat(40)]),
  };
}

/** Test-only: a `captureDevices` that captures each device in turn with `capture`. */
export function eachDevice(capture: (options: DeviceOptions) => Promise<unknown>) {
  return async (requests: readonly DeviceRequest[]): Promise<void> => {
    for (const { options, ended } of requests) {
      const error = await capture(options).then(
        () => null,
        (caught: unknown) => (caught instanceof Error ? caught : new Error(String(caught))),
      );
      if (error instanceof InterruptedError) throw error;
      await ended(error);
    }
  };
}

/** Test-only: `targus run` against `api`, where a capture is the three-story fixture. */
export function fakeRunDeps(
  dir: string,
  api: TargusApi,
  log: (line: string) => void,
  overrides: Partial<RunCommandDeps> = {},
): RunCommandDeps {
  return {
    ...fakeMac,
    exec: () => Promise.reject(new Error('no exec in tests')),
    clock: createFakeClock(),
    ids: createFakeIdGenerator('run'),
    log,
    captureDevices: eachDevice(({ out, appearance }) =>
      writeFixtureCapture(out, 'base', appearance),
    ),
    captureWeb: () => Promise.reject(new Error('no web capture in this test')),
    makeTempDir: () => Promise.resolve(path.join(dir, 'capture')),
    createApi: () => api,
    createGit: () => fakeGit(),
    loadProjectConfig: () => Promise.resolve(null),
    ...overrides,
  };
}

/** Test-only: the options of `targus run --udid SIM --app A.app`. */
export function runOptions(overrides: Partial<RunCommandOptions> = {}): RunCommandOptions {
  return {
    ...{ udid: 'SIM', app: 'A.app', apiUrl: 'http://localhost:8787' },
    ...{ port: 7007, settle: 300, stabilityGap: 150, attempts: 3 },
    ...{ renderTimeout: 10000, connectTimeout: 60000 },
    ...overrides,
  };
}
