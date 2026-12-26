import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeCaptureOutput } from '../capture/manifest.ts';
import { loadConfig } from '../config.ts';
import { fixtureCaptureReport } from '../fixtures/fixture-capture.ts';
import type { CiEnv } from '../run/ci-jobs.ts';
import { createFakeTargusApi, type FakeTargusApi } from '../run/targus-api.fake.ts';
import { cliVersion } from '../version.ts';
import { fakeGit, fakeRunDeps, headSha, runOptions } from './run.fake.ts';
import { runRun, type RunCommandDeps, type RunCommandOptions } from './run.ts';

// What a run tells the server about itself, and how it ends.

let dir: string;
let api: FakeTargusApi;
let lines: string[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'targus-run-outcome-'));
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

const opened = () => api.callsOf('createBuild')[0]?.request;
const submitted = () => api.callsOf('submitResults')[0]?.request;

/** A capture of the fixture on a described simulator, of which one story failed to render. */
const captureWithError: RunCommandDeps['capture'] = ({ out, appearance }) => {
  const report = fixtureCaptureReport();
  const [first, ...rest] = report.stories;
  if (first === undefined) throw new Error('the fixture has no stories');
  const broken = { ...first, png: null, hash: null, width: 0, height: 0, error: 'boom' };
  return writeCaptureOutput(
    out,
    { ...report, stories: [broken, ...rest] },
    {
      ...{ platform: 'ios', udid: 'SIM', name: 'iPhone 16', runtime: 'iOS 26.0', appearance },
      ...{ bundleId: 'co.example', appPath: null, settleMs: 0, stabilityGapMs: 0 },
    },
  );
};

describe('runRun and the base branch', () => {
  it("is on the project's default branch unless --base-branch names another", async () => {
    api = createFakeTargusApi({ defaultBranch: 'develop' });
    const onDevelop = { CIRCLE_BRANCH: 'develop' };

    await run({}, onDevelop, { createGit: () => fakeGit('develop') });
    expect(opened()).toMatchObject({ branch: 'develop', trigger: 'main' });

    api = createFakeTargusApi({ defaultBranch: 'develop' });
    await run({ baseBranch: 'main' }, onDevelop);
    expect(opened()).toMatchObject({ branch: 'develop', trigger: 'pr' });
  });

  it('warns when the build is compared with another commit than the merge base', async () => {
    const { png } = fixtureCaptureReport().stories[0] ?? {};
    if (png == null) throw new Error('the fixture lost its image');
    api = createFakeTargusApi({
      baselines: { 'fixture-solid--red': png },
      baselineSha: 'c'.repeat(40),
    });

    await run();

    expect(lines.join('\n')).toContain('compared with build #12 (ccccccc), 1 commit before it');
  });
});

describe('runRun and the commit', () => {
  const merged = 'e'.repeat(40);
  const env: CiEnv = {
    GITHUB_REF: 'refs/pull/7/merge',
    GITHUB_HEAD_REF: 'feat',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'example-org/example-app',
    GITHUB_RUN_ID: '9',
    githubPullRequest: { number: 7, headSha: merged },
  };

  it('is the one pushed to the pull request, not the merge that is checked out', async () => {
    await run({}, env, { createGit: () => fakeGit('main', merged), capture: captureWithError });

    expect(opened()).toMatchObject({
      sha: merged,
      prNumber: 7,
      branch: 'feat',
      runtime: 'iOS 26.0',
      ciUrl: 'https://github.com/example-org/example-app/actions/runs/9',
      cliVersion,
    });
  });

  it('stops when the checkout does not contain it, unless --sha says which one it is', async () => {
    await expect(run({}, env)).rejects.toThrow(`this checkout does not contain ${merged}`);
    expect(api.callsOf('createBuild')).toEqual([]);

    await run({ sha: headSha }, env);
    expect(opened()?.sha).toBe(headSha);
  });
});

describe('runRun and its exit code', () => {
  it('ends with 1 when a story failed, says why, and 0 with --exit-zero', async () => {
    const broken = { capture: captureWithError };

    expect((await run({}, {}, broken)).exitCode).toBe(1);
    expect(lines.at(-1)).toBe('exit code 1: 1 story failed to render (--exit-zero ignores that)');
    expect((await run({ exitZero: true }, {}, broken)).exitCode).toBe(0);
  });

  it('ends with 0 on changes, and with 1 when --exit-code-on-changes asks for it', async () => {
    expect((await run()).exitCode).toBe(0);
    expect((await run({ exitCodeOnChanges: true })).exitCode).toBe(1);
  });

  it('has the server accept the changes on the branch --auto-accept-changes names', async () => {
    const result = await run({ autoAcceptChanges: 'feature/*', exitCodeOnChanges: true });

    expect(submitted()?.autoAccept).toBe(true);
    expect(result.exitCode).toBe(0);
    api = createFakeTargusApi();
    await run({ autoAcceptChanges: 'main' });
    expect(submitted()).not.toHaveProperty('autoAccept');
  });
});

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

  it('writes nothing when nothing was published, or when no flag asks for it', async () => {
    const capture = () => Promise.reject(new Error('the app crashed'));

    await expect(run({ json: at(json) }, {}, { capture })).rejects.toThrow('the app crashed');
    await expect(stat(at(json))).rejects.toThrow('ENOENT');
    await run();
    expect(api.callsOf('listSnapshots')).toEqual([]);
  });
});
