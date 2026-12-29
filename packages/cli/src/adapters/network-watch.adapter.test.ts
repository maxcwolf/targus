import type { Page, Request } from 'playwright-core';
import { describe, expect, it } from 'vitest';

import { NetworkWatch } from './network-watch.adapter.ts';

function watchedPage() {
  const listeners = new Map<string, (request: Request) => void>();
  const page = {
    on: (event: string, listener: (request: Request) => void) => listeners.set(event, listener),
  } as unknown as Pick<Page, 'on'>;
  const watch = new NetworkWatch(page);
  const request = (type = 'fetch') => ({ resourceType: () => type }) as Request;
  const emit = (event: string, subject: Request): void => listeners.get(event)?.(subject);
  return { watch, request, emit };
}

const outcome = (done: Promise<void>, ms: number): Promise<string> =>
  Promise.race([
    done.then(() => 'quiet'),
    new Promise<string>((resolve) => {
      setTimeout(() => {
        resolve('waiting');
      }, ms);
    }),
  ]);

describe('NetworkWatch', () => {
  it('waits until every request finished or failed, and stayed so', async () => {
    const { watch, request, emit } = watchedPage();
    const [data, picture] = [request(), request('image')];
    emit('request', data);
    const quiet = watch.whenQuiet(5, 5000);
    await expect(outcome(quiet, 20)).resolves.toBe('waiting');
    emit('request', picture);
    emit('requestfinished', data);
    await expect(outcome(quiet, 20)).resolves.toBe('waiting');
    emit('requestfailed', picture);
    await expect(outcome(quiet, 1000)).resolves.toBe('quiet');
  });

  it('does not wait for connections that stay open by design', async () => {
    const { watch, request, emit } = watchedPage();
    emit('request', request('eventsource'));
    emit('request', request('websocket'));
    await expect(outcome(watch.whenQuiet(1, 5000), 1000)).resolves.toBe('quiet');
  });

  it('gives up on a request that never ends', async () => {
    const { watch, request, emit } = watchedPage();
    emit('request', request());
    await expect(outcome(watch.whenQuiet(1, 10), 1000)).resolves.toBe('quiet');
  });
});
