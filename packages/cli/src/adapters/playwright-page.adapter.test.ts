import { describe, expect, it } from 'vitest';

import { wrapPage } from './playwright-page.adapter.ts';

type Page = Parameters<typeof wrapPage>[0];

/** Records every call a Playwright page receives and answers with canned values. */
function fakePage() {
  const calls: unknown[][] = [];
  const listeners = new Map<string, (subject: unknown) => void>();
  const record =
    <T>(name: string, answer: T) =>
    (...args: unknown[]): Promise<T> => {
      calls.push([name, ...args]);
      return Promise.resolve(answer);
    };
  const page = {
    on: (event: string, listener: (subject: unknown) => void) => listeners.set(event, listener),
    addInitScript: record('addInitScript', undefined),
    goto: record('goto', null),
    evaluate: record('evaluate', 42),
    screenshot: record('screenshot', Buffer.from([1, 2])),
    context: () => ({ close: record('close context', undefined) }),
  };
  return { page: page as unknown as Page, calls, listeners };
}

describe('wrapPage', () => {
  it('passes each call to the Playwright page and closes its context', async () => {
    const { page, calls } = fakePage();
    const wrapped = wrapPage(page);
    await wrapped.addInitScript('init()');
    await wrapped.goto('http://x/a', { timeout: 500 });
    await expect(wrapped.evaluate('1 + 1')).resolves.toBe(42);
    const options = { animations: 'disabled', caret: 'hide', fullPage: false, timeout: 9 } as const;
    await expect(wrapped.screenshot(options)).resolves.toEqual(new Uint8Array([1, 2]));
    await wrapped.whenNetworkQuiet(1, 5000);
    await wrapped.close();
    expect(calls).toEqual([
      ['addInitScript', 'init()'],
      ['goto', 'http://x/a', { timeout: 500, waitUntil: 'commit' }],
      ['evaluate', '1 + 1'],
      ['screenshot', options],
      ['close context'],
    ]);
  });

  it('gives an error in the page as one line, without its stack', async () => {
    const { page } = fakePage();
    const text =
      "page.evaluate: SyntaxError: '.a[[' is not a valid selector.\n    at measure (:1:2)";
    page.evaluate = () => Promise.reject(new Error(text));
    await expect(wrapPage(page).evaluate('x')).rejects.toThrow(
      /^SyntaxError: '\.a\[\[' is not a valid selector\.$/,
    );
  });

  it('collects the errors nothing in the page caught', () => {
    const { page, listeners } = fakePage();
    const wrapped = wrapPage(page);
    listeners.get('pageerror')?.(new Error('missing env'));
    expect(wrapped.errors).toEqual(['missing env']);
  });
});
