import { describe, expect, it } from 'vitest';

import { storybookFileResponse } from './storybook-response.ts';

function answer(path: string, text = 'content'): Promise<Response> {
  const bytes = new Blob([text]).stream() as ReadableStream<Uint8Array>;
  return storybookFileResponse(path, bytes);
}

describe('storybookFileResponse', () => {
  it.each([
    ['iframe.html', 'text/html; charset=utf-8'],
    ['sb-manager/runtime.js', 'text/javascript; charset=utf-8'],
    ['sb-common-assets/favicon.svg', 'image/svg+xml'],
    ['nunito-sans.woff2', 'font/woff2'],
    ['UPPER.CSS', 'text/css; charset=utf-8'],
    ['page.html.exe', 'application/octet-stream'],
    ['page.xhtml', 'application/octet-stream'],
    ['v1.2/file', 'application/octet-stream'],
    ['a.constructor', 'application/octet-stream'],
  ])('serves %s as %s, sandboxed', async (path, type) => {
    const { headers } = await answer(path);

    expect(headers.get('content-type')).toBe(type);
    expect(headers.get('content-security-policy')).toMatch(/^sandbox /);
    expect(headers.get('content-security-policy')).not.toContain('allow-same-origin');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('changes nothing but pages', async () => {
    const markup = '<html><head></head></html>';

    for (const path of ['a.js', 'a.json', 'a.svg', 'a']) {
      expect(await (await answer(path, markup)).text()).toBe(markup);
    }
    expect(await (await answer('a.html', markup)).text()).not.toBe(markup);
  });

  it.each([
    ['<!doctype html><html><head><script>1</script>', '<!doctype html><html><head>'],
    ['<HEAD lang="en">\n<script>1</script>', '<HEAD lang="en">'],
    ['<!DOCTYPE html><script>1</script>', '<!DOCTYPE html>'],
    ['<header></header><script>1</script>', ''],
  ])('puts the storage before the first script of %j', async (page, before) => {
    const text = await (await answer('a.html', page)).text();

    expect(text.startsWith(`${before}<script>(function`)).toBe(true);
    expect(text.endsWith(page.slice(before.length))).toBe(true);
  });
});
