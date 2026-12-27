import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { InterruptedError } from '../capture/interrupt.ts';
import { loadConfig } from '../config.ts';
import { writeBuiltStorybook } from '../publish/storybook-dir.fake.ts';
import type { CiEnv } from '../run/ci-jobs.ts';
import { createFakeTargusApi, type FakeTargusApi } from '../run/targus-api.fake.ts';
import { eachDevice, fakeRunDeps, runOptions } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

// The files --json and --junit-report name.

let dir: string;
let api: FakeTargusApi;
let lines: string[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-reports-'));
  api = createFakeTargusApi();
  lines = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(
  options: Partial<RunCommandOptions> = {},
  ci: CiEnv = {},
  deps: Partial<RunCommandDeps> = {},
) {
  const log = (line: string) => lines.push(line);
  const config = { ...loadConfig({ TARGUS_TOKEN: 't' }), ci };
  return runRun(runOptions(options), config, fakeRunDeps(dir, api, log, deps));
}

describe('runRun reports', () => {
  const [json, junitReport] = ['out/targus.json', 'out/targus.xml'];
  const at = (file: string) => path.join(dir, file);

  it('writes the reports the flags name, from the build the server stored', async () => {
    await run({ json: at(json), junitReport: at(junitReport) });

    expect(JSON.parse(await readFile(at(json), 'utf8'))).toMatchObject({
      version: 1,
      exitCode: 0,
      builds: [{ id: 'build-1', platform: 'ios', stories: [] }],
    });
    expect(await readFile(at(junitReport), 'utf8')).toContain('<testsuite name="targus/ios"');
    expect(api.callsOf('listSnapshots')).toEqual([{ method: 'listSnapshots', buildId: 'build-1' }]);
  });

  it('writes one of a platform that was published when the other failed, and still fails', async () => {
    const both = { platforms: { ios: {}, web: { storybook: '/sb' } } };

    const failed = run({ json: at(json) }, {}, { loadProjectConfig: () => Promise.resolve(both) });

    await expect(failed).rejects.toThrow('no web capture in this test');
    expect(JSON.parse(await readFile(at(json), 'utf8'))).toMatchObject({
      exitCode: 1,
      error: 'no web capture in this test',
      builds: [{ platform: 'ios' }],
    });
  });

  it('warns when a report cannot be written, and ends as the published build says', async () => {
    await writeFile(at('file'), '');

    expect((await run({ json: at('file/targus.json') })).exitCode).toBe(0);
    expect(lines.join('\n')).toContain('warning: could not write the reports: ');
  });

  it('asks the server for nothing when no flag asks for a report', async () => {
    await run();
    expect(api.callsOf('listSnapshots')).toEqual([]);
  });
});

describe('runRun reports of a run that published nothing', () => {
  const reports = () => ({
    json: path.join(dir, 'targus.json'),
    junitReport: path.join(dir, 'targus.xml'),
  });
  const read = (file: string) => readFile(file, 'utf8');

  it('say why, whether the capture failed or the run got no further than its flags', async () => {
    const files = reports();
    const captureDevices = eachDevice(() => Promise.reject(new Error('the app crashed')));

    await expect(run(files, {}, { captureDevices })).rejects.toThrow('the app crashed');
    expect(JSON.parse(await read(files.json))).toMatchObject({
      ...{ version: 1, exitCode: 1, error: 'the app crashed', builds: [] },
    });
    expect(await read(files.junitReport)).toContain('<error message="the app crashed">');

    await expect(run({ ...files, platforms: ['web'] })).rejects.toThrow('--udid is for ios');
    expect(JSON.parse(await read(files.json))).toMatchObject({
      error: expect.stringContaining('--udid') as unknown,
    });
  });

  it('are written after Ctrl-C without a word to the server, which gets no Storybook', async () => {
    const files = reports();
    const both = { platforms: { ios: {}, web: { storybook: '/sb' } } };
    const storybook = await writeBuiltStorybook(dir);

    const stopped = run(
      { ...files, publishStorybook: storybook },
      {},
      {
        loadProjectConfig: () => Promise.resolve(both),
        captureWeb: () => Promise.reject(new InterruptedError('SIGINT')),
      },
    );

    await expect(stopped).rejects.toThrow('SIGINT');
    expect(JSON.parse(await read(files.json))).toMatchObject({ exitCode: 130, builds: [] });
    expect(api.callsOf('listSnapshots')).toEqual([]);
    expect(api.callsOf('publishStorybook')).toEqual([]);
  });

  it('leave nothing of an earlier run, even when they cannot be written', async () => {
    const files = reports();
    await mkdir(files.json);
    await writeFile(files.junitReport, 'an earlier one');

    await expect(run({ ...files, platforms: ['web'] })).rejects.toThrow('--udid is for ios');
    expect(await read(files.junitReport).catch(() => '')).not.toContain('an earlier one');
    expect(lines.join('\n')).toContain('warning: could not write the reports: ');
  });
});
