import { isTargusError, type CreateBuildRequest } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { TargusApiClient, type Fetch } from './api-client.adapter.ts';
import { errorCodeForStatus } from './api-errors.ts';

const sha = 'a'.repeat(40);
const hash = 'b'.repeat(64);

interface Recorded {
  readonly url: string;
  readonly init: RequestInit;
}

function stubFetch(respond: (url: string, init: RequestInit) => Response) {
  const calls: Recorded[] = [];
  const fetch: Fetch = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve(respond(url, init));
  };
  return { fetch, calls };
}

function client(fetch: Fetch): TargusApiClient {
  return new TargusApiClient({
    baseUrl: 'https://targus.test',
    token: 'tok',
    fetch,
    sleep: () => Promise.resolve(),
  });
}

const buildRequest: CreateBuildRequest = {
  sha,
  branch: 'feature/x',
  prNumber: 4,
  mergeBaseSha: sha,
  ancestors: [],
  olderAncestors: [],
  trigger: 'pr',
  device: 'iPhone 16',
  appearance: 'light',
  platform: 'ios',
  target: '',
  runtime: null,
  ciUrl: null,
  cliVersion: null,
  pixelRatio: null,
  notMeasured: null,
  snapshots: [{ storyId: 's', variant: 'default', imageHash: hash, width: 1, height: 1 }],
};

const buildResponse = {
  build: { id: 'b1', number: 1 },
  baselineBuildId: null,
  baselineBuild: null,
  baselines: [],
  approvedImages: [],
  missingImageHashes: [hash],
  missingThumbnails: [hash],
  maxDiffPixels: 20,
};

const submitResponse = {
  build: { id: 'b1', number: 1 },
  summary: {
    status: 'passed',
    conclusion: 'success',
    pendingCount: 0,
    deniedCount: 0,
    errorCount: 0,
  },
  reviewUrl: 'https://targus.test/builds/b1',
  checkRun: { id: 7 },
  checkRunMissing: null,
};

async function rejection(promise: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await promise;
  } catch (error) {
    if (isTargusError(error)) return { code: error.code, message: error.message };
    throw error;
  }
  throw new Error('expected a rejection');
}

describe('TargusApiClient.createBuild', () => {
  it('POSTs JSON with the bearer token and parses the response', async () => {
    const stub = stubFetch(() => Response.json(buildResponse));

    expect(await client(stub.fetch).createBuild(buildRequest)).toEqual(buildResponse);
    const [call] = stub.calls;
    expect(call?.url).toBe('https://targus.test/api/builds');
    expect(call?.init.method).toBe('POST');
    expect(call?.init.headers).toEqual({
      authorization: 'Bearer tok',
      'content-type': 'application/json',
    });
    const body = call?.init.body;
    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual(buildRequest);
  });

  it('rejects a malformed response with the schema error', async () => {
    const stub = stubFetch(() => Response.json({ build: { id: 'b1' }, baselines: [] }));

    const error = await rejection(client(stub.fetch).createBuild(buildRequest));
    expect(error.code).toBe('internal');
    expect(error.message).toMatch(
      /^this CLI and the targus server do not match: upgrade the older one\nPOST \/api\/builds /,
    );
    expect(error.message).toContain('unexpected body');
    expect(error.message).toContain('missingImageHashes');
  });

  it('rejects a body that is not JSON', async () => {
    const stub = stubFetch(() => new Response('<html>', { status: 200 }));

    expect((await rejection(client(stub.fetch).createBuild(buildRequest))).message).toContain(
      'invalid JSON',
    );
  });

  it('maps 401 to unauthorized with the server message', async () => {
    const stub = stubFetch(() =>
      Response.json({ error: { code: 'unauthorized', message: 'bad token' } }, { status: 401 }),
    );

    expect(await rejection(client(stub.fetch).createBuild(buildRequest))).toEqual({
      code: 'unauthorized',
      message: 'POST /api/builds failed with 401: bad token',
    });
  });

  it('wraps a network failure as internal', async () => {
    const fetch: Fetch = () => Promise.reject(new TypeError('fetch failed'));

    const error = await rejection(client(fetch).createBuild(buildRequest));
    expect(error).toEqual({
      code: 'internal',
      message: 'POST /api/builds: cannot reach https://targus.test',
    });
  });
});

describe('TargusApiClient.currentProject', () => {
  const current = {
    project: {
      id: 'p1',
      orgId: 'o1',
      githubOrg: 'example-org',
      repo: 'example-org/example-app',
      name: 'example-app',
      defaultBranch: 'main',
    },
  };

  it('GETs the project of the token and parses it', async () => {
    const stub = stubFetch(() => Response.json(current));

    expect(await client(stub.fetch).currentProject()).toEqual(current);
    expect(stub.calls[0]?.url).toBe('https://targus.test/api/projects/current');
    expect(stub.calls[0]?.init).toMatchObject({
      method: 'GET',
      headers: { authorization: 'Bearer tok' },
    });
  });
});

describe('TargusApiClient on an address that redirects', () => {
  it('names the address it redirects to, and never blames the token', async () => {
    const location = 'https://targus.test/api/projects/current';
    const stub = stubFetch(() => new Response(null, { status: 301, headers: { location } }));
    const http = new TargusApiClient({ baseUrl: 'http://targus.test', token: 't', ...stub });

    expect(await rejection(http.currentProject())).toEqual({
      code: 'bad_request',
      message:
        'GET /api/projects/current: http://targus.test redirects to https://targus.test: set ' +
        '--api-url or TARGUS_API_URL to the address it redirects to',
    });
    expect(stub.calls).toHaveLength(1);
  });

  it('gives the whole address when it is another page, such as a sign-in', async () => {
    const headers = { location: '/login?next=1' };
    const stub = stubFetch(() => new Response(null, { status: 302, headers }));

    expect((await rejection(client(stub.fetch).getImage(hash))).message).toContain(
      'redirects to https://targus.test/login?next=1:',
    );
  });
});

describe('TargusApiClient reading a build back and skipping one', () => {
  it('GETs the stories of a build and POSTs the commit to skip', async () => {
    const stub = stubFetch((url) =>
      Response.json(
        url.endsWith('/skip') ? { check: 'targus/ios', notPosted: null } : { snapshots: [] },
      ),
    );
    const api = client(stub.fetch);

    expect(await api.listSnapshots('b/1')).toEqual({ snapshots: [] });
    const skipped = { sha, platform: 'ios', target: '', outcome: 'skipped', ciUrl: null } as const;
    expect(await api.skipReview(skipped)).toEqual({
      check: 'targus/ios',
      notPosted: null,
    });

    expect(stub.calls.map(({ url, init }) => [init.method, url, init.body])).toEqual([
      ['GET', 'https://targus.test/api/builds/b%2F1/snapshots', undefined],
      ['POST', 'https://targus.test/api/builds/skip', JSON.stringify(skipped)],
    ]);
  });
});

describe('TargusApiClient module lists', () => {
  const place = {
    ...{ platform: 'ios' as const, target: '', branch: 'feature/x', prNumber: 4 },
    ...{ mergeBaseSha: sha, ancestors: [], olderAncestors: [] },
  };

  it('POSTs where a build would go and reads its baseline', async () => {
    const { fetch, calls } = stubFetch(() => Response.json({ baseline: null }));

    expect(await client(fetch).findBaseline(place)).toEqual({ baseline: null });
    expect(calls[0]?.url).toBe('https://targus.test/api/builds/baseline');
    expect(calls[0]?.init).toMatchObject({ method: 'POST', body: JSON.stringify(place) });
  });

  it('PUTs and GETs the list as the bytes it is', async () => {
    const packed = Uint8Array.of(31, 139, 8);
    const { fetch, calls } = stubFetch(() => new Response(packed));
    await client(fetch).putModules('b/1', packed);

    expect(await client(fetch).getModules('b/1')).toEqual(packed);
    expect(calls.map(({ url, init }) => [init.method, url])).toEqual([
      ['PUT', 'https://targus.test/api/builds/b%2F1/modules'],
      ['GET', 'https://targus.test/api/builds/b%2F1/modules'],
    ]);
    expect(calls[0]?.init).toMatchObject({
      headers: { 'content-type': 'application/gzip' },
      body: packed,
    });
  });
});

describe('TargusApiClient images', () => {
  it('PUTs a PNG with content type image/png', async () => {
    const png = new Uint8Array([1, 2, 3]);
    const stub = stubFetch(() => Response.json({ hash, stored: true }));

    expect(await client(stub.fetch).uploadImage(hash, png)).toEqual({ hash, stored: true });
    const [call] = stub.calls;
    expect(call?.url).toBe(`https://targus.test/api/images/${hash}`);
    expect(call?.init.method).toBe('PUT');
    expect(call?.init.headers).toEqual({
      authorization: 'Bearer tok',
      'content-type': 'image/png',
    });
    expect(call?.init.body).toEqual(png);
  });

  it('PUTs a thumbnail under the image it is of', async () => {
    const png = new Uint8Array([4, 5]);
    const stored = { hash: 'c'.repeat(64), stored: true };
    const stub = stubFetch(() => Response.json(stored));

    expect(await client(stub.fetch).uploadThumbnail(hash, png)).toEqual(stored);
    const [call] = stub.calls;
    expect(call?.url).toBe(`https://targus.test/api/images/${hash}/thumbnail`);
    expect(call?.init).toMatchObject({ method: 'PUT', body: png });
  });

  it('GETs an image as bytes with the bearer token', async () => {
    const stub = stubFetch(() => new Response(new Uint8Array([9, 8])));

    expect(await client(stub.fetch).getImage(hash)).toEqual(new Uint8Array([9, 8]));
    expect(stub.calls[0]?.init).toEqual({
      method: 'GET',
      headers: { authorization: 'Bearer tok' },
      signal: expect.any(AbortSignal) as unknown,
      redirect: 'manual',
    });
  });

  it('maps a missing image to not_found using a plain-text body', async () => {
    const stub = stubFetch(() => new Response('no such image', { status: 404 }));

    expect(await rejection(client(stub.fetch).getImage(hash))).toEqual({
      code: 'not_found',
      message: `GET /api/images/${hash} failed with 404: no such image`,
    });
  });
});

describe('TargusApiClient.submitResults', () => {
  it('POSTs to the build results route and parses the summary', async () => {
    const stub = stubFetch(() => Response.json(submitResponse));

    const response = await client(stub.fetch).submitResults('b 1', {
      results: [],
      skipped: [],
      durationMs: 5,
      maxDiffPixels: 20,
    });
    expect(response.checkRun).toEqual({ id: 7 });
    expect(stub.calls[0]?.url).toBe('https://targus.test/api/builds/b%201/results');
  });

  it('uses a string error or message field from the body', async () => {
    const asString = stubFetch(() => Response.json({ error: 'nope' }, { status: 403 }));
    const asMessage = stubFetch(() => Response.json({ message: 'clash' }, { status: 409 }));
    const empty = stubFetch(() => new Response('', { status: 500, statusText: 'Server Error' }));
    const lastTry = /500: Server Error \(gave up after 4 attempts\)$/;
    const request = { results: [], skipped: [], durationMs: 0, maxDiffPixels: 20 };

    expect((await rejection(client(asString.fetch).submitResults('b', request))).code).toBe(
      'forbidden',
    );
    expect((await rejection(client(asMessage.fetch).submitResults('b', request))).message).toMatch(
      /409: clash$/,
    );
    expect((await rejection(client(empty.fetch).submitResults('b', request))).message).toMatch(
      lastTry,
    );
  });
});

describe('errorCodeForStatus', () => {
  it.each([
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict'],
    [422, 'bad_request'],
    [501, 'not_implemented'],
    [502, 'internal'],
  ])('%i -> %s', (status, code) => {
    expect(errorCodeForStatus(status)).toBe(code);
  });
});
