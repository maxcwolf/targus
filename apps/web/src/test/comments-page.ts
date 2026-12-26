import { fireEvent, screen } from '@testing-library/react';
import { getResponse, http, HttpResponse } from 'msw';

import { apiError, handlers, server } from './msw.ts';
import { type RenderedApp, renderApp } from './render.tsx';

// What the tests of a snapshot's comments share.

export const page = '/builds/build-12/snapshots/snap-changed?filter=all';

export const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
export const box = (name = 'New comment'): HTMLElement => screen.getByRole('textbox', { name });
export const type = (text: string, name?: string): void => {
  fireEvent.change(box(name), { target: { value: text } });
};
/** The comments of a wide screen. */
export const panel = (): HTMLElement => screen.getByRole('complementary', { name: 'Comments' });
/** The texts of the comments on screen, in order. */
export const texts = (): (string | null)[] =>
  [...document.querySelectorAll('.comment-text')].map((text) => text.textContent);

/** Opens Button / Primary with its comments, or `path`. */
export async function open(path = `${page}&comments=open`): Promise<RenderedApp> {
  const app = renderApp(path);
  await screen.findByRole('group', { name: 'Viewer mode' });
  return app;
}

/** What `release` lets through, and the handler that waits for it before the API answers. */
function gate(): { release: () => void; wait: () => Promise<undefined> } {
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const wait = async (): Promise<undefined> => {
    await held;
    return undefined;
  };
  return { release, wait };
}

/** Holds back the answer to every decision until `release`. */
export function holdDecisions(): { release: () => void } {
  const { release, wait } = gate();
  server.use(http.post('*/api/snapshots/:id/review', wait));
  return { release };
}

/** The API does what the next `path` asks, but its answer never arrives. */
export function loseAnswer(path: string): void {
  const store = async ({ request }: { readonly request: Request }) => {
    await getResponse(handlers, request);
    return HttpResponse.error();
  };
  server.use(http.post(path, store, { once: true }));
}

/** Has the API refuse every change of a comment, but only after `release`. */
export function holdRefusals(): { release: () => void } {
  const { release, wait } = gate();
  const refuse = async () => {
    await wait();
    return apiError(500, 'internal', 'no database');
  };
  server.use(
    http.post('*/api/comments/:id/replies', refuse),
    http.patch('*/api/comments/:id', refuse),
  );
  return { release };
}

/** Holds back the answer to every change of a comment until `release`. */
export function holdAnswers(): { release: () => void } {
  const { release, wait } = gate();
  server.use(
    http.post('*/api/snapshots/:id/comments', wait),
    http.post('*/api/comments/:id/replies', wait),
    http.patch('*/api/comments/:id', wait),
    http.put('*/api/comments/:id/resolved', wait),
  );
  return { release };
}
