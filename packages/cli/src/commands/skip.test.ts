import { describe, expect, it } from 'vitest';

import { loadConfig } from '../config.ts';
import type { CiEnv } from '../run/ci-jobs.ts';
import { createFakeTargusApi, type FakeTargusApiOptions } from '../run/targus-api.fake.ts';
import { defaultSkipDeps, runSkip, type SkipCommandOptions } from './skip.ts';

const head = 'a'.repeat(40);
const pushed = 'b'.repeat(40);

async function skip(
  options: Partial<SkipCommandOptions> = {},
  { ci = {}, server = {} }: { ci?: CiEnv; server?: FakeTargusApiOptions } = {},
) {
  const api = createFakeTargusApi(server);
  const lines: string[] = [];
  const outcome = await runSkip(
    { apiUrl: 'https://targus.test', ...options },
    { ...loadConfig({ TARGUS_TOKEN: 't' }), ci },
    {
      log: (line) => lines.push(line),
      git: { headSha: () => Promise.resolve(head) },
      createApi: () => api,
      loadProjectConfig: (file) =>
        Promise.resolve(
          file === undefined
            ? null
            : { platforms: { ios: { appearance: 'dark' }, web: { storybook: '/sb' } } },
        ),
    },
  ).then(
    () => null,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
  return { outcome, lines, requests: api.callsOf('skipReview').map(({ request }) => request) };
}

const skipped = { outcome: 'skipped', ciUrl: null };

describe('runSkip', () => {
  it('passes the check of the commit that is checked out', async () => {
    const { outcome, lines, requests } = await skip();

    expect(outcome).toBeNull();
    expect(requests).toEqual([{ sha: head, platform: 'ios', target: '', ...skipped }]);
    expect(lines).toEqual([
      'project: example-app (example-org/example-app)',
      'targus/ios on aaaaaaa passes without a capture',
    ]);
  });

  it('passes every check the config has, on the commit of the pull request', async () => {
    const ci = {
      GITHUB_REF: 'refs/pull/7/merge',
      githubPullRequest: { number: 7, headSha: pushed },
    };

    const { requests } = await skip({ config: 'targus.config.ts' }, { ci });

    expect(requests).toEqual([
      { sha: pushed, platform: 'ios', target: 'dark', ...skipped },
      { sha: pushed, platform: 'web', target: '', ...skipped },
    ]);
    expect((await skip({ sha: head, target: 'ipad' }, { ci })).requests).toEqual([
      { sha: head, platform: 'ios', target: 'ipad', ...skipped },
    ]);
  });

  it('says why a check was left alone, which is no failure', async () => {
    const built = await skip({}, { server: { notPosted: 'has_build' } });
    const apart = await skip({}, { server: { notPosted: 'no_installation' } });

    expect([built.outcome, apart.outcome]).toEqual([null, null]);
    expect(built.lines.at(-1)).toBe(
      'targus/ios on aaaaaaa stays as it is: the commit already has a build',
    );
    expect(apart.lines.at(-1)).toContain('no GitHub App installation');
  });

  it('fails when GitHub did not take the status, since a required check would hang', async () => {
    const { outcome } = await skip({}, { server: { notPosted: 'failed' } });

    expect(outcome).toBe('GitHub did not take the status of targus/ios: run `targus skip` again');
  });

  it('needs a token', async () => {
    const run = runSkip({ apiUrl: 'https://targus.test' }, loadConfig({}));

    await expect(run).rejects.toThrow(/^TARGUS_TOKEN is not set/);
  });
});

describe('defaultSkipDeps', () => {
  it('reads no config where there is none', async () => {
    expect(await defaultSkipDeps.loadProjectConfig(undefined)).toBeNull();
    expect(defaultSkipDeps.createApi('https://targus.test', 't', () => undefined)).toBeDefined();
  });
});
