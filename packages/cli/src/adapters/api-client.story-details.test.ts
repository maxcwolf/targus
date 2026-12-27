import type { BuildStories } from '@targus/core';
import { describe, expect, it } from 'vitest';

import { TargusApiClient } from './api-client.adapter.ts';

const stories: BuildStories = {
  version: 1,
  components: { Button: { description: null, props: [] } },
  stories: {
    'button--primary': {
      ...{ title: 'Button', sourcePath: null, description: null, args: [], play: 'none' },
    },
  },
  thumbnails: {},
};

function clientOf(body: unknown) {
  const requests: { readonly url: string; readonly init: RequestInit }[] = [];
  const client = new TargusApiClient({
    ...{ baseUrl: 'https://targus.test', token: 'tok' },
    fetch: (url, init) => {
      requests.push({ url, init });
      return Promise.resolve(Response.json(body));
    },
  });
  return { client, requests };
}

describe('TargusApiClient and the details of the stories', () => {
  it('stores them with the build', async () => {
    const { client, requests } = clientOf({ hash: 'b'.repeat(64), stored: true });

    await client.putBuildStories('build/1', stories);

    expect(requests[0]?.url).toBe('https://targus.test/api/builds/build%2F1/stories');
    expect(requests[0]?.init).toMatchObject({ method: 'PUT', body: JSON.stringify(stories) });
  });

  it('reads those of another build', async () => {
    const { client, requests } = clientOf(stories);

    await expect(client.getBuildStories('build-0')).resolves.toEqual(stories);

    expect(requests[0]?.init.method).toBe('GET');
  });
});
