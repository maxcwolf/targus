import { describe, expect, it } from 'vitest';

import { TargusApiClient } from './api-client.adapter.ts';

const hash = 'b'.repeat(64);
const url = 'https://targus.test/projects/p/library';

/** A client of a server that fails each request once, then answers `body`. */
function clientOf(body: unknown) {
  const requests: { readonly url: string; readonly init: RequestInit }[] = [];
  const client = new TargusApiClient({
    ...{ baseUrl: 'https://targus.test', token: 'tok', sleep: () => Promise.resolve() },
    fetch: (address, init) => {
      requests.push({ url: address, init });
      const failed = requests.length === 1;
      return Promise.resolve(failed ? new Response('', { status: 502 }) : Response.json(body));
    },
  });
  return { client, requests };
}

describe('TargusApiClient and a published Storybook', () => {
  it('opens it, again if need be', async () => {
    const answer = { storybook: { id: 's1', status: 'uploading' }, missingFileHashes: [hash] };
    const { client, requests } = clientOf(answer);
    const files = [{ path: 'index.json', hash, size: 1 }];
    const commit = { sha: 'a'.repeat(40), branch: 'main', prNumber: null, storybookVersion: null };

    await expect(client.publishStorybook({ ...commit, files })).resolves.toEqual(answer);

    expect(requests.map((request) => request.url)).toEqual([
      ...['https://targus.test/api/storybooks', 'https://targus.test/api/storybooks'],
    ]);
    expect(requests[1]?.init).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ ...commit, files }),
    });
  });

  it('sends a file under its hash', async () => {
    const { client, requests } = clientOf({ hash, stored: true });

    await client.uploadFile(hash, Buffer.from('abc'));

    expect(requests).toHaveLength(2);
    expect(requests[1]?.url).toBe(`https://targus.test/api/files/${hash}`);
    expect(requests[1]?.init).toMatchObject({
      method: 'PUT',
      body: new Uint8Array([97, 98, 99]),
      headers: { 'content-type': 'application/octet-stream' },
    });
  });

  it('completes it', async () => {
    const { client, requests } = clientOf({ storybook: { id: 's/1', status: 'ready' }, url });

    await expect(client.completeStorybook('s/1')).resolves.toMatchObject({ url });

    expect(requests[1]?.url).toBe('https://targus.test/api/storybooks/s%2F1/complete');
    expect(requests[1]?.init.method).toBe('POST');
  });
});
