import { createFakeClock } from '@targus/core';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  createGitHubStub,
  generatePrivateKeyPem,
  stubMember,
} from '../../test/support/github-stub.ts';
import { OctokitGitHubClient } from './github-client.adapter.ts';
import { InstallationTokenCache } from './installation-token-cache.ts';

// GitHub that does not answer, and GitHub that was asked too often.

let privateKey = '';

beforeAll(async () => {
  privateKey = await generatePrivateKeyPem();
});

afterEach(() => vi.restoreAllMocks());

/** A client of the stubbed GitHub, where `answers` decides first, and what was asked of it. */
function clientWhere(answers: (path: string, init?: RequestInit) => Promise<Response> | undefined) {
  const stub = createGitHubStub();
  const paths: string[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const { pathname } = new URL(new Request(input, init).url);
    paths.push(pathname);
    return answers(pathname, init) ?? stub.fetch(input, init);
  };
  const tokens = new InstallationTokenCache(createFakeClock());
  const client = new OctokitGitHubClient({ appId: '123', privateKey }, fetchImpl, tokens);
  return { client, paths };
}

/** No answer, until whoever asked has waited long enough. */
const silence = (init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => {
    const giveUp = () => {
      reject(new Error('gave up'));
    };
    if (init?.signal?.aborted === true) giveUp();
    init?.signal?.addEventListener('abort', giveUp);
  });

const isMint = (path: string) => path.endsWith('/access_tokens');

describe('OctokitGitHubClient, when GitHub does not answer', () => {
  it('gives up on a token, and asks for another the next time', async () => {
    let isSilent = true;
    const { client, paths } = clientWhere((path, init) =>
      isMint(path) && isSilent ? silence(init) : undefined,
    );
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());

    await expect(client.isOrgMember(42, 'example-org', stubMember)).rejects.toThrow('gave up');
    expect(timeout).toHaveBeenCalledWith(5_000);

    timeout.mockRestore();
    isSilent = false;
    expect(await client.isOrgMember(42, 'example-org', stubMember)).toBe(true);
    expect(paths.filter(isMint)).toHaveLength(2);
  });

  it('gives up on every question about access', async () => {
    const { client } = clientWhere((path, init) => (isMint(path) ? undefined : silence(init)));
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(20));

    const asked = [
      client.isOrgMember(42, 'example-org', stubMember),
      client.installationAccount(42),
      client.listInstallationRepos(42),
      client.repoPermissions(42, stubMember, ['example-org/example-app']),
      client.commentAccess('example-org/example-app'),
    ];

    for (const answer of await Promise.allSettled(asked)) expect(answer.status).toBe('rejected');
  });
});

describe('OctokitGitHubClient, when it asks too often', () => {
  const refusal = (headers: Record<string, string>) =>
    Promise.resolve(Response.json({ message: 'slow down' }, { status: 403, headers }));

  it.each([
    ['a token', isMint, { 'x-ratelimit-remaining': '0' }],
    ['a permission', (path: string) => path.endsWith('/permission'), { 'retry-after': '60' }],
  ])('does not take it for a refusal: %s', async (_what, isRefused, headers) => {
    const { client } = clientWhere((path) => (isRefused(path) ? refusal(headers) : undefined));

    await expect(
      client.repoPermissions(42, stubMember, ['example-org/example-app']),
    ).rejects.toMatchObject({ status: 429 });
  });
});
