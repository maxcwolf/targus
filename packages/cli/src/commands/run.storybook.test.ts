import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { TargusError } from '@targus/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from '../config.ts';
import { writeBuiltStorybook } from '../publish/storybook-dir.fake.ts';
import type { CiEnv } from '../run/ci-jobs.ts';
import { createFakeTargusApi, type FakeTargusApi } from '../run/targus-api.fake.ts';
import { eachDevice, fakeGit, fakeRunDeps, headSha, runOptions } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

// The Storybook a run publishes after its builds.

let dir: string;
let api: FakeTargusApi;
let lines: string[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-storybook-'));
  api = createFakeTargusApi();
  lines = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function run(
  options: Partial<RunCommandOptions>,
  deps: Partial<RunCommandDeps> = {},
  ci: CiEnv = {},
) {
  const log = (line: string) => lines.push(line);
  const config = { ...loadConfig({ TARGUS_TOKEN: 't' }), ci };
  return runRun(runOptions(options), config, fakeRunDeps(dir, api, log, deps));
}

/** The config names `storybook` to publish. */
const configured = (storybook: string): Partial<RunCommandDeps> => ({
  loadProjectConfig: () => Promise.resolve({ platforms: { ios: {} }, publish: { storybook } }),
});

const methods = () => api.calls.map((call) => call.method);

describe('runRun --publish-storybook', () => {
  it('publishes it for the commit of the builds, once they are published', async () => {
    const storybook = await writeBuiltStorybook(dir);

    const { exitCode } = await run({ publishStorybook: storybook });

    expect(exitCode).toBe(0);
    expect(methods().indexOf('publishStorybook')).toBeGreaterThan(
      methods().indexOf('submitResults'),
    );
    expect(api.callsOf('publishStorybook')[0]?.request).toMatchObject({
      sha: headSha,
      branch: 'feature/x',
      prNumber: null,
    });
    expect(lines.at(-1)).toMatch(/^storybook: https:/);
  });

  it('publishes it for the pull request the builds are for, not the merge checked out', async () => {
    const pushed = 'e'.repeat(40);
    const ci: CiEnv = {
      GITHUB_REF: 'refs/pull/7/merge',
      GITHUB_HEAD_REF: 'feat',
      githubPullRequest: { number: 7, headSha: pushed },
    };
    const createGit = () => fakeGit('main', pushed);

    await run({ publishStorybook: await writeBuiltStorybook(dir) }, { createGit }, ci);

    const commit = { sha: pushed, branch: 'feat', prNumber: 7 };
    expect(api.callsOf('createBuild')[0]?.request).toMatchObject(commit);
    expect(api.callsOf('publishStorybook')[0]?.request).toMatchObject(commit);
  });

  it('is an error before the capture when there is no Storybook in it', async () => {
    const captureDevices = eachDevice(() => Promise.reject(new Error('captured')));

    await expect(run({ publishStorybook: dir }, { captureDevices })).rejects.toThrow(
      `--publish-storybook ${dir} has no index.json`,
    );
    expect(api.calls).toEqual([]);
  });
});

describe('runRun --publish-storybook and failures', () => {
  it('never fails the run, whether the server or an upload does', async () => {
    api = createFakeTargusApi({ uploadFileError: new TargusError('internal', 'the disk is full') });

    const upload = await run({ publishStorybook: await writeBuiltStorybook(dir) });

    expect(upload.exitCode).toBe(0);
    expect(lines.at(-1)).toBe('warning: the Storybook is not published: the disk is full');

    api = createFakeTargusApi({
      publishStorybookError: new TargusError('not_found', 'POST /api/storybooks failed with 404'),
    });

    const { exitCode, builds } = await run({ publishStorybook: await writeBuiltStorybook(dir) });

    expect(exitCode).toBe(0);
    expect(builds).toHaveLength(1);
    expect(lines.at(-1)).toMatch(
      /^warning: the Storybook is not published: the targus server at .* takes no Storybooks/,
    );
  });

  it('publishes it when a capture failed, which is still what the run ends with', async () => {
    const captureDevices = eachDevice(() => Promise.reject(new Error('the app crashed')));

    const failed = run({ publishStorybook: await writeBuiltStorybook(dir) }, { captureDevices });

    await expect(failed).rejects.toThrow('the app crashed');
    expect(api.callsOf('completeStorybook')).toHaveLength(1);
  });
});

describe('runRun and publish.storybook in the config', () => {
  it('publishes it, unless the flag names another', async () => {
    const [inConfig, inFlag] = [await writeBuiltStorybook(dir), await writeBuiltStorybook(dir)];

    await run({}, configured(inConfig));
    await run({ publishStorybook: inFlag }, configured(inConfig));

    const published = lines.filter((line) => line.startsWith('publishing the Storybook in'));
    expect(published).toEqual([expect.stringContaining(inConfig), expect.stringContaining(inFlag)]);
  });

  it('only says so when this machine does not have it', async () => {
    const missing = path.join(dir, 'storybook-static');

    const { exitCode } = await run({}, configured(missing));

    expect(exitCode).toBe(0);
    expect(lines).toContain(`storybook: not published by this run, since there is no ${missing}`);
    expect(lines.join('\n')).not.toContain('warning: the Storybook');
    expect(api.callsOf('publishStorybook')).toEqual([]);
  });

  it('warns before the capture when what is there is no Storybook', async () => {
    const { exitCode } = await run({}, configured(dir));

    expect(exitCode).toBe(0);
    expect(lines[0]).toContain(`not published: publish.storybook ${dir} has no index.json`);
    expect(lines.filter((line) => line.startsWith('warning: the Storybook'))).toHaveLength(1);
    expect(api.callsOf('publishStorybook')).toEqual([]);
  });
});
