import { act, screen } from '@testing-library/react';
import { vi } from 'vitest';

// A test in the place of the preview of a published Storybook: jsdom loads no page in an iframe.

/** The iframe of the live story. */
export const liveFrame = (): Promise<HTMLIFrameElement> =>
  screen.findByTitle<HTMLIFrameElement>(/, live$/);

/** The preview says something; or somebody else does, with another `source` or `origin`. */
export function say(
  iframe: HTMLIFrameElement,
  type: string,
  payload: unknown,
  from: { source?: Window | null; origin?: string } = {},
): void {
  const data = JSON.stringify({ key: 'storybook-channel', event: { type, args: [payload] } });
  const { source = iframe.contentWindow, origin = 'null' } = from;
  act(() => {
    window.dispatchEvent(new MessageEvent('message', { data, source, origin }));
  });
}

/** What the page asks of the preview from here on: the type and the payload of each request. */
export function requestsTo(iframe: HTMLIFrameElement): [string, unknown][] {
  const requests: [string, unknown][] = [];
  const preview = iframe.contentWindow;
  if (preview === null) throw new Error('the iframe has no window');
  vi.spyOn(preview, 'postMessage').mockImplementation((data: unknown) => {
    const { event } = JSON.parse(String(data)) as { event: { type: string; args: unknown[] } };
    requests.push([event.type, event.args[0]]);
  });
  return requests;
}
