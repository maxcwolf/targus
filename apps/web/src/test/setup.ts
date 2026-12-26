import '@testing-library/jest-dom/vitest';

import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { resetApiState, server } from './msw.ts';

// jsdom has no layout; the router restores scroll positions on navigation.
window.scrollTo = (): void => undefined;
Element.prototype.scrollIntoView = (): void => undefined;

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
});
afterAll(() => {
  server.close();
});
