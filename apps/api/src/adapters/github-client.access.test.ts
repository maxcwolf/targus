import { createFakeClock } from '@targus/core';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  createGitHubStub,
  generatePrivateKeyPem,
  stubMember,
  stubStranger,
} from '../../test/support/github-stub.ts';
import { OctokitGitHubClient } from './github-client.adapter.ts';
import { InstallationTokenCache } from './installation-token-cache.ts';

// What GitHub says a user may see and do: membership of an org, permission on a repository.

let privateKey = '';

beforeAll(async () => {
  privateKey = await generatePrivateKeyPem();
});

const clientOn = (fetchImpl: typeof fetch) =>
  new OctokitGitHubClient(
    { appId: '123', privateKey },
    fetchImpl,
    new InstallationTokenCache(createFakeClock()),
  );

/** The stub, except that a path containing `part` gets `answer`. */
function stubWith(part: string, answer: (url: URL, init: Request) => Response) {
  const stub = createGitHubStub();
  const fetchImpl: typeof fetch = (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    return url.pathname.includes(part)
      ? Promise.resolve(answer(url, request))
      : stub.fetch(input, init);
  };
  return { stub, client: clientOn(fetchImpl) };
}

describe('OctokitGitHubClient.isOrgMember (stubbed fetch)', () => {
  it('answers org membership from the members endpoint', async () => {
    const stub = createGitHubStub();
    const client = clientOn(stub.fetch);

    expect(await client.isOrgMember(42, 'example-org', stubMember)).toBe(true);
    expect(await client.isOrgMember(42, 'example-org', stubStranger)).toBe(false);
    expect(stub.requests.at(-1)?.path).toBe('/orgs/example-org/members/stranger');
  });

  it('asks about the login the user has now, not the one they signed in with', async () => {
    // Someone else, not a member, holds the member's old login; the member is `renamed` now.
    const stub = createGitHubStub({ 'example-org': ['renamed'] }, {}, { 11: 'renamed', 12: 'old' });
    const client = clientOn(stub.fetch);

    expect(await client.isOrgMember(42, 'example-org', { id: 11, login: 'old' })).toBe(true);
    expect(await client.isOrgMember(42, 'example-org', { id: 12, login: 'renamed' })).toBe(false);
    // An account that is gone belongs to nothing, whoever has its login.
    expect(await client.isOrgMember(42, 'example-org', { id: 13, login: 'renamed' })).toBe(false);
  });

  it('takes no redirect for a yes, and does not follow it to the public members', async () => {
    const seen: string[] = [];
    const { client } = stubWith('/members/', (_url, request) => {
      seen.push(request.redirect);
      const location = 'https://api.github.com/organizations/9919/public_members/member';
      return new Response(null, { status: 302, headers: { location } });
    });

    expect(await client.isOrgMember(42, 'example-org', stubMember)).toBe(false);
    expect(seen).toEqual(['manual']);
  });

  it('says no when the installation is gone, and propagates every other error', async () => {
    const gone = stubWith('/access_tokens', () => new Response('{}', { status: 404 }));
    expect(await gone.client.isOrgMember(42, 'example-org', stubMember)).toBe(false);

    const failing = stubWith('/members/', () => new Response('{}', { status: 500 }));
    await expect(failing.client.isOrgMember(42, 'example-org', stubMember)).rejects.toThrow();
  });
});

describe('OctokitGitHubClient.repoPermissions (stubbed fetch)', () => {
  it('answers per repository, in order, for the login the user has now', async () => {
    const answers: Record<string, unknown> = { web: 'admin', app: 'read', odd: 'something' };
    const paths: string[] = [];
    const { client } = stubWith('/collaborators/', (url) => {
      paths.push(url.pathname);
      const permission = answers[url.pathname.split('/')[3] ?? ''];
      if (permission === undefined) return new Response('{}', { status: 404 });
      return Response.json({ permission });
    });
    const repos = ['acme/app', 'acme/web', 'acme/hidden', 'acme/odd'];

    const user = { id: stubMember.id, login: 'old-login' };
    expect(await client.repoPermissions(42, user, repos)).toEqual([
      'read',
      'admin',
      'none',
      'none',
    ]);
    expect(paths[0]).toBe('/repos/acme/app/collaborators/member/permission');
  });

  it('answers none for a user who is gone, and throws when GitHub refuses', async () => {
    const { client } = stubWith('/collaborators/', () => new Response('{}', { status: 403 }));

    expect(await client.repoPermissions(42, { id: 99, login: 'gone' }, ['acme/app'])).toEqual([
      'none',
    ]);
    await expect(client.repoPermissions(42, stubMember, ['acme/app'])).rejects.toMatchObject({
      status: 403,
    });
  });
});
