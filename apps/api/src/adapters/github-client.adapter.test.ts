import { createFakeClock, type GitHubClient } from '@targus/core';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  createGitHubStub,
  generatePrivateKeyPem,
  stubMember,
} from '../../test/support/github-stub.ts';
import { NoopGitHubClient, OctokitGitHubClient } from './github-client.adapter.ts';
import { InstallationTokenCache } from './installation-token-cache.ts';

const target = { installationId: 42, repo: 'example-org/example-app', headSha: 'a'.repeat(40) };
let privateKey = '';

/** A token cache of its own, so each test sees its own token mint. */
const freshTokens = () => new InstallationTokenCache(createFakeClock());

beforeAll(async () => {
  privateKey = await generatePrivateKeyPem();
});

describe('OctokitGitHubClient (stubbed fetch)', () => {
  it('reports a commit status under the name it is given, with an installation token', async () => {
    const stub = createGitHubStub();
    const client = new OctokitGitHubClient({ appId: '123', privateKey }, stub.fetch, freshTokens());

    const result = await client.createCheckRun(
      target,
      'targus/web',
      { status: 'in_progress', summary: '2 changes awaiting review' },
      'https://targus.example/builds/b1',
    );

    expect(result).toEqual({ id: 901 });
    const [mint, create] = stub.requests;
    expect(mint?.path).toBe('/app/installations/42/access_tokens');
    expect(mint?.authorization).toMatch(/^bearer /i);
    expect(create).toEqual({
      method: 'POST',
      path: `/repos/example-org/example-app/statuses/${target.headSha}`,
      authorization: 'token installation-token',
      body: {
        context: 'targus/web',
        target_url: 'https://targus.example/builds/b1',
        state: 'pending',
        description: '2 changes awaiting review',
      },
    });
  });

  it('updates a status by posting it again, with its conclusion, name and link', async () => {
    const stub = createGitHubStub();
    const client = new OctokitGitHubClient({ appId: '123', privateKey }, stub.fetch, freshTokens());

    await client.updateCheckRun(
      target,
      'targus/ios',
      { status: 'completed', conclusion: 'failure', summary: '1 change denied' },
      'https://targus.example/builds/b1',
    );

    expect(stub.requests.at(-1)).toMatchObject({
      method: 'POST',
      path: `/repos/example-org/example-app/statuses/${target.headSha}`,
      body: {
        context: 'targus/ios',
        target_url: 'https://targus.example/builds/b1',
        state: 'failure',
        description: '1 change denied',
      },
    });
  });
});

describe('OctokitGitHubClient when GitHub fails to take a status', () => {
  const send = (failures: readonly (number | 'no answer')[]) => {
    const stub = createGitHubStub();
    const left = [...failures];
    let attempts = 0;
    const flaky: typeof fetch = (input, init) => {
      if (!new URL(new Request(input, init).url).pathname.includes('/statuses/')) {
        return stub.fetch(input, init);
      }
      attempts += 1;
      const failure = left.shift();
      if (failure === undefined) return stub.fetch(input, init);
      if (failure === 'no answer') return Promise.reject(new TypeError('Network connection lost'));
      return Promise.resolve(Response.json({ message: 'no' }, { status: failure }));
    };
    const client = new OctokitGitHubClient({ appId: '123', privateKey }, flaky, freshTokens());
    const state = { status: 'in_progress', summary: '1 change awaiting review' } as const;
    return client
      .createCheckRun(target, 'targus/ios', state, 'https://targus.example/builds/b1')
      .then(({ id }) => ({ id, attempts }))
      .catch((error: unknown) => ({ error, attempts }));
  };

  it.each([502, 429, 'no answer'] as const)('sends it once more after %s', async (failure) => {
    expect(await send([failure])).toEqual({ id: 901, attempts: 2 });
  });

  it('gives up after the second time, and at once when it is refused', async () => {
    expect(await send([500, 503])).toMatchObject({ error: { status: 503 }, attempts: 2 });
    expect(await send([422])).toMatchObject({ error: { status: 422 }, attempts: 1 });
  });
});

describe('OctokitGitHubClient status descriptions (stubbed fetch)', () => {
  it('cuts a description to the 140 characters GitHub accepts', async () => {
    const stub = createGitHubStub();
    const client = new OctokitGitHubClient({ appId: '123', privateKey }, stub.fetch, freshTokens());

    await client.updateCheckRun(
      target,
      'targus/ios',
      { status: 'completed', conclusion: 'success', summary: 'x'.repeat(200) },
      'https://targus.example/builds/b1',
    );

    expect(stub.requests.at(-1)?.body).toMatchObject({ description: 'x'.repeat(140) });
  });
});

describe('OctokitGitHubClient baseUrl', () => {
  it('sends every request, token minting included, to the configured API origin', async () => {
    const stub = createGitHubStub();
    const hosts: string[] = [];
    const recording: typeof fetch = (input, init) => {
      hosts.push(new URL(new Request(input, init).url).origin);
      return stub.fetch(input, init);
    };
    const client = new OctokitGitHubClient(
      { appId: '123', privateKey, baseUrl: 'http://github-stub.test:9000' },
      recording,
      freshTokens(),
    );

    await client.isOrgMember(42, 'example-org', stubMember);

    expect(hosts).toEqual(Array(3).fill('http://github-stub.test:9000'));
  });
});

describe('NoopGitHubClient', () => {
  it('does nothing and reports check run id 0', async () => {
    const client: GitHubClient = new NoopGitHubClient();
    const state = { status: 'completed', conclusion: 'success', summary: 'ok' } as const;

    expect(await client.createCheckRun(target, 'targus/ios', state, 'https://x.test')).toEqual({
      id: 0,
    });
    await expect(
      client.updateCheckRun(target, 'targus/ios', state, 'https://x.test'),
    ).resolves.toBeUndefined();
    expect(await client.isOrgMember(42, 'example-org', stubMember)).toBe(false);
  });
});
