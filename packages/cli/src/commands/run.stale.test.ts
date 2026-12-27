import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../config.ts';
import type { PrepareDeps } from '../run/prepare-target.ts';
import { createFakeTargusApi } from '../run/targus-api.fake.ts';
import { fakeRuntime, fakeSimulators } from '../run/this-mac.fake.ts';
import { createFakeExec } from '../setup/app-dir.fake.ts';
import { fakeRunDeps, runOptions } from './run.fake.ts';
import { runRun } from './run.ts';

// What `targus run` says of an app that will not show what somebody expects.

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-stale-'));
  await mkdir(path.join(dir, 'A.app'));
  await writeFile(path.join(dir, 'A.app/main.jsbundle'), '');
  await utimes(path.join(dir, 'A.app/main.jsbundle'), 1, 1);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Run with an app that was built long before the source of this very package was written. */
async function run(env: Record<string, string>, overrides: Partial<PrepareDeps> = {}) {
  const lines: string[] = [];
  const { exec } = createFakeExec({ 'ls-files': 'src/bin.ts' });
  await runRun(
    runOptions({ app: path.join(dir, 'A.app'), branch: 'x' }),
    loadConfig({ TARGUS_TOKEN: 't', ...env }),
    fakeRunDeps(dir, createFakeTargusApi(), (line) => lines.push(line), { exec, ...overrides }),
  );
  return lines.filter((line) => line.startsWith('warning: ')).join('\n');
}

describe('targus run with an app that is older than its source', () => {
  it('says so on a computer, and not in CI', async () => {
    expect(await run({})).toContain('warning: src/bin.ts was changed after');
    expect(await run({ CIRCLECI: 'true', CIRCLE_BUILD_URL: 'https://ci.example/1' })).not.toContain(
      'was changed after',
    );
  });
});

describe("targus run on a simulator of the user's that does not launch the app", () => {
  it('says so before it captures', async () => {
    const ios27 = fakeRuntime('27.2', 'iPhone 16');
    const mine = { name: 'my phone', udid: 'SIM', isAvailable: true, state: '' };
    const simulators = {
      ...fakeSimulators,
      runtimes: [ios27],
      devices: { [ios27.identifier]: [{ ...mine, deviceTypeIdentifier: '' }] },
    };
    const refusing = (refusedFrom: number): Partial<PrepareDeps> => ({
      readSimulators: () => Promise.resolve(simulators),
      readAppPlatforms: () => Promise.resolve({ families: null, refusedFrom }),
    });

    expect(await run({}, refusing(27))).toContain('my phone (iOS 27.2) does not launch this app');
    expect(await run({}, refusing(28))).not.toContain('does not launch');
  });
});
