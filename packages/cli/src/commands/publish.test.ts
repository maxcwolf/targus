import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { GitMetadata } from '../adapters/git.adapter.ts';
import { loadConfig } from '../config.ts';
import type { ProjectConfig } from '../project-config.ts';
import { writeBuiltStorybook } from '../publish/storybook-dir.fake.ts';
import type { CiEnv } from '../run/ci-jobs.ts';
import { createFakeTargusApi } from '../run/targus-api.fake.ts';
import { defaultPublishDeps, runPublish, type PublishCommandOptions } from './publish.ts';
import { fakeGit, headSha } from './run.fake.ts';

let parent: string;

beforeEach(async () => {
  parent = await mkdtemp(path.join(tmpdir(), 'targus-publish-'));
});

afterEach(async () => {
  await rm(parent, { recursive: true, force: true });
});

const pushed = 'd'.repeat(40);

interface World {
  readonly ci?: CiEnv;
  readonly git?: Partial<GitMetadata>;
  readonly project?: ProjectConfig;
  readonly loadProjectConfig?: () => Promise<ProjectConfig | null>;
  readonly cwd?: string;
}

async function publish(options: Partial<PublishCommandOptions>, world: World = {}) {
  const api = createFakeTargusApi();
  const lines: string[] = [];
  const outcome = await runPublish(
    { apiUrl: 'https://targus.test', ...options },
    { ...loadConfig({ TARGUS_TOKEN: 't' }), ci: world.ci ?? {} },
    {
      log: (line) => lines.push(line),
      git: { ...fakeGit(), ...world.git },
      createApi: () => api,
      cwd: world.cwd ?? parent,
      loadProjectConfig: world.loadProjectConfig ?? (() => Promise.resolve(world.project ?? null)),
    },
  ).then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
  return { outcome, lines, api, request: api.callsOf('publishStorybook')[0]?.request };
}

describe('runPublish', () => {
  it('publishes the directory for the commit and branch that are checked out', async () => {
    const storybook = await writeBuiltStorybook(parent);

    const { outcome, lines, request } = await publish({ storybook });

    expect(outcome).toBeNull();
    expect(request).toMatchObject({ sha: headSha, branch: 'feature/x', prNumber: null });
    expect(lines[0]).toBe('project: example-app (example-org/example-app)');
    expect(lines.at(-1)).toBe(
      'storybook: https://targus.test/projects/project-1/library?view=interactive',
    );
  });

  it('takes the directory from the config, and warns of a link out of it', async () => {
    const storybook = await writeBuiltStorybook(parent);
    await symlink(path.dirname(storybook), path.join(storybook, 'up'));
    const project = { platforms: { ios: {} }, publish: { storybook } };

    const { outcome, lines } = await publish({}, { project });

    expect(outcome).toBeNull();
    expect(lines).toContain(
      'warning: up is a link to something that is not published, and is left out',
    );
  });

  it('needs no path for the directory that is captured, or that Storybook writes', async () => {
    const storybook = await writeBuiltStorybook(parent);
    const cwd = path.dirname(storybook);
    const captured = { platforms: { web: { storybook } } };
    const running = { platforms: { web: { storybook: 'http://localhost:6006' } } };

    const published = [
      await publish({}, { project: captured }),
      await publish({}, { cwd }),
      await publish({}, { cwd, project: running }),
    ];

    expect(published.map(({ outcome }) => outcome)).toEqual([null, null, null]);
    expect(published.map(({ lines }) => lines[1])).toEqual(
      published.map(() => `publishing the Storybook in ${storybook}: 3 files, 3 new`),
    );
  });

  it('needs a config beside --storybook only when --config names one', async () => {
    const storybook = await writeBuiltStorybook(parent);
    const broken = { loadProjectConfig: () => Promise.reject(new Error('cannot read nope.json')) };

    expect((await publish({ storybook }, broken)).outcome).toBeNull();
    expect((await publish({ storybook, config: 'nope.json' }, broken)).outcome).toBe(
      'cannot read nope.json',
    );
  });

  it('needs a token', async () => {
    const run = runPublish({ apiUrl: 'https://targus.test' }, loadConfig({}));

    await expect(run).rejects.toThrow(/^TARGUS_TOKEN is not set/);
  });
});

describe('runPublish and the commit', () => {
  const ci: CiEnv = {
    GITHUB_REF: 'refs/pull/7/merge',
    GITHUB_HEAD_REF: 'feature/x',
    githubPullRequest: { number: 7, headSha: pushed },
  };

  it('is the one of the pull request, which a shallow clone of its merge does not hold', async () => {
    const storybook = await writeBuiltStorybook(parent);
    const headParents = () => Promise.resolve(['b'.repeat(40), pushed]);

    const { request } = await publish({ storybook }, { ci, git: { headParents } });

    expect(request).toMatchObject({ sha: pushed, prNumber: 7 });
  });

  it('is refused when something else is checked out, shallow or not', async () => {
    const storybook = await writeBuiltStorybook(parent);
    const git = { isShallow: () => Promise.resolve(true) };

    const { outcome, api } = await publish({ storybook }, { ci, git });

    expect(outcome).toContain(`this checkout does not contain ${pushed}`);
    expect(api.calls).toEqual([]);
  });

  it('is refused when a full clone does not contain it, unless --sha names it', async () => {
    const storybook = await writeBuiltStorybook(parent);

    const refused = await publish({ storybook }, { ci });
    const named = await publish({ storybook, sha: pushed, pr: 8, branch: 'other' }, { ci });

    expect(refused.outcome).toContain(`this checkout does not contain ${pushed}`);
    expect(refused.api.calls).toEqual([]);
    expect(named.request).toMatchObject({ sha: pushed, prNumber: 8, branch: 'other' });
  });

  it('needs no git checkout beside --sha and --branch, and says so', async () => {
    const storybook = await writeBuiltStorybook(parent);
    const none = () => Promise.reject(new Error('fatal: not a git repository'));
    const git = { headSha: none, currentBranch: none, isShallow: none, resolveCommit: none };

    const named = await publish({ storybook, sha: pushed, branch: 'main' }, { git });

    expect(named.request).toMatchObject({ sha: pushed, branch: 'main', prNumber: null });
    expect((await publish({ storybook }, { git })).outcome).toBe(
      'cannot read git HEAD: run targus in a git checkout, or pass --sha and --branch',
    );
    expect((await publish({ storybook, sha: pushed }, { git })).outcome).toBe(
      'cannot tell the branch: run targus in a git checkout, or pass --branch',
    );
  });

  it('needs a branch', async () => {
    const git = { currentBranch: () => Promise.resolve(null) };

    const { outcome } = await publish({ storybook: await writeBuiltStorybook(parent) }, { git });

    expect(outcome).toBe('cannot tell the branch (detached HEAD): pass --branch');
  });
});

describe('runPublish and the branch', () => {
  it('is the default one on CircleCI, whatever pull request is open from it', async () => {
    const storybook = await writeBuiltStorybook(parent);
    const pull = 'https://github.com/example-org/example-app/pull/5';

    const { request } = await publish(
      { storybook },
      { ci: { CIRCLE_BRANCH: 'main', CIRCLE_PULL_REQUEST: pull } },
    );

    expect(request).toMatchObject({ sha: headSha, branch: 'main', prNumber: null });
  });
});

describe('runPublish without a built Storybook', () => {
  const needed = 'publishing needs the directory `storybook build` wrote';

  it('says what is wrong with the directory, and where it was named', async () => {
    const dir = path.join(await writeBuiltStorybook(parent), 'assets');
    const project = { platforms: { ios: {} }, publish: { storybook: `${dir}/none` } };

    expect((await publish({ storybook: dir })).outcome).toBe(
      `--storybook ${dir} has no index.json: ${needed}`,
    );
    expect((await publish({}, { project })).outcome).toBe(
      `publish.storybook ${dir}/none does not exist: ${needed}`,
    );
    expect((await publish({ storybook: 'http://localhost:6006' })).outcome).toBe(
      `--storybook http://localhost:6006 is a URL: ${needed}`,
    );
  });

  it('says how to make or name one', async () => {
    const { outcome, api } = await publish({});

    expect(outcome).toBe(
      'there is no storybook-static here: run `storybook build` first, or pass --storybook <dir> ' +
        'with the directory it wrote',
    );
    expect(api.calls).toEqual([]);
  });
});

describe('defaultPublishDeps', () => {
  it('reads no config where there is none', async () => {
    expect(await defaultPublishDeps.loadProjectConfig(undefined)).toBeNull();
    expect(defaultPublishDeps.createApi('https://targus.test', 't', () => undefined)).toBeDefined();
  });
});
