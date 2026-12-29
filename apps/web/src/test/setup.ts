import '@testing-library/jest-dom/vitest';

import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { forgetDrafts } from '../components/drafts.ts';
import { mediaQuery } from './media.ts';
import { resetApiState, server } from './msw.ts';

// jsdom has no layout; the router restores scroll positions on navigation.
window.scrollTo = (): void => undefined;
Element.prototype.scrollIntoView = (): void => undefined;

// Nor media queries: the tests see a wide screen. One about a phone stubs its own.
window.matchMedia = (media) => mediaQuery(media, false);
// Nor sizes, so nothing is ever resized.
window.ResizeObserver = class {
  observe = (): void => undefined;
  unobserve = (): void => undefined;
  disconnect = (): void => undefined;
};
// Nor modal dialogs: these open and close one, and give focus back, as a browser does. What a
// browser does beyond that (keeping focus inside) is checked in e2e/.
const openers = new WeakMap<HTMLDialogElement, Element | null>();
HTMLDialogElement.prototype.showModal = function showModal(): void {
  openers.set(this, document.activeElement);
  this.open = true;
};
HTMLDialogElement.prototype.close = function close(): void {
  this.open = false;
  const opener = openers.get(this);
  if (opener instanceof HTMLElement) opener.focus();
};

// `findBy*` and `waitFor` give up after one second by default, which a machine running every suite at
// once can exceed. Waiting longer costs nothing when the element appears.
configure({ asyncUtilTimeout: 4_000 });

// No network in tests: any request without an MSW handler fails the test. MSW 3 renamed
// `onUnhandledRequest` to `onUnhandledFrame` (it also covers WebSocket frames).
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetApiState();
  forgetDrafts();
});
afterAll(() => {
  server.close();
});
