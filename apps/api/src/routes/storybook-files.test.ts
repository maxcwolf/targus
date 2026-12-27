import { describe, expect, it } from 'vitest';

import { appWithFeatures, call } from '../../test/support/api.ts';
import { sha } from '../../test/support/fixtures.ts';
import { createRecordingGitHub } from '../../test/support/github-recorder.ts';
import { createCapturingLogger, fakeObservability } from '../../test/support/logs.ts';
import { signIn } from '../../test/support/session.ts';
import {
  installedProject,
  publish,
  shownStorybook,
  smallStorybook,
  storybookApp,
} from '../../test/support/storybook.ts';

// Every row of the threat model of ADR 0052 that the server is responsible for has a test here
// or in storybook-response.test.ts, storybook-link.test.ts and storybooks.test.ts.

/** As the preview asks for a file of its own, unless told otherwise. */
const get = (path: string, headers: Record<string, string> = {}) =>
  call(
    path,
    { headers: { 'sec-fetch-dest': 'empty', 'sec-fetch-site': 'cross-site', ...headers } },
    storybookApp,
  );

/** A project with `files` published, seen by a member of its org. */
async function published(files: Readonly<Record<string, string>> = smallStorybook) {
  const { project, token } = await installedProject();
  const { cookie } = await signIn('octocat');
  await publish(token, files);
  const { baseUrl } = await shownStorybook(project.id, cookie);
  const linkToken = baseUrl.split('/').at(-2) ?? '';
  return { project, token, cookie, baseUrl, linkToken };
}

/** Every header of a file response except the ones each API response has. */
function headersOf(response: Response): Record<string, string> {
  const headers = Object.fromEntries(response.headers);
  delete headers['x-request-id'];
  return headers;
}

const sandboxed = {
  'content-security-policy': 'sandbox allow-scripts allow-forms allow-modals',
  'x-content-type-options': 'nosniff',
  'access-control-allow-origin': '*',
  'cross-origin-resource-policy': 'cross-origin',
  'referrer-policy': 'no-referrer',
  'cache-control': 'private, max-age=14400, immutable',
  vary: 'Sec-Fetch-Dest, Sec-Fetch-Site',
};

describe('GET /api/storybook-files/:token/*', () => {
  it('serves a file to whoever has the link, with exactly these headers', async () => {
    const { baseUrl } = await published();

    const script = await get(`${baseUrl}assets/iframe.js?v=1`);

    expect(script.status).toBe(200);
    expect(await script.text()).toBe('export {};');
    expect(headersOf(script)).toEqual({
      ...sandboxed,
      'content-type': 'text/javascript; charset=utf-8',
    });
  });

  it('sandboxes a page too, and gives it storage that does not throw', async () => {
    const { baseUrl } = await published();

    const page = await get(`${baseUrl}iframe.html?id=button--primary`);

    expect(headersOf(page)).toEqual({ ...sandboxed, 'content-type': 'text/html; charset=utf-8' });
    expect(await page.text()).toMatch(/^<!doctype html><html><head><script>.*memoryStorage/s);
  });

  it('decides the type from the path, whatever type the file was uploaded with', async () => {
    const { baseUrl } = await published({
      ...smallStorybook,
      'photo.png': '<script>alert(1)</script>',
      LICENSE: '<script>alert(2)</script>',
    });

    const image = await get(`${baseUrl}photo.png`);
    const unknown = await get(`${baseUrl}LICENSE`);

    expect(image.headers.get('content-type')).toBe('image/png');
    expect(headersOf(unknown)).toEqual({
      ...sandboxed,
      'content-type': 'application/octet-stream',
    });
  });
});

describe('who asks for a Storybook file', () => {
  const asked = (dest: string, site: string) => ({
    'sec-fetch-dest': dest,
    'sec-fetch-site': site,
  });

  it('sends a tab to the review UI, where a page could put any address of ours in the bar', async () => {
    const { project, baseUrl } = await published();

    for (const site of ['none', 'same-origin', 'cross-site']) {
      const response = await get(`${baseUrl}iframe.html?id=a--b`, asked('document', site));
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(
        `http://localhost:8787/projects/${project.id}/library?view=interactive&branch=main&sha=${sha('a')}`,
      );
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe('');
    }
  });

  it('tells a tab nothing about a link that is not valid', async () => {
    const { linkToken } = await published();

    const forged = `/api/storybook-files/${linkToken.slice(0, -1)}/iframe.html`;
    const response = await get(forged, asked('document', 'none'));

    expect(response.status).toBe(404);
  });

  it.each(['script', 'style', 'worker', 'serviceworker', 'object', 'embed', 'image'])(
    'gives the review UI page itself no %s, which its content policy would let run',
    async (dest) => {
      const { baseUrl } = await published();

      const response = await get(`${baseUrl}assets/iframe.js`, asked(dest, 'same-origin'));

      expect(response.status).toBe(404);
      expect(response.headers.get('content-type')).toContain('application/json');
    },
  );

  it.each([
    ['iframe', 'same-origin'],
    ['empty', 'same-origin'],
    ['iframe', 'cross-site'],
    ['script', 'cross-site'],
    ['style', 'cross-site'],
    ['font', 'cross-site'],
  ])('serves the frame and what is loaded in it (%s, %s)', async (dest, site) => {
    const { baseUrl } = await published();

    expect((await get(`${baseUrl}iframe.html`, asked(dest, site))).status).toBe(200);
  });
});

describe('a browser that does not say what a Storybook file is for', () => {
  it('gets nothing, as it may be for a tab', async () => {
    const { baseUrl } = await published();

    for (const file of ['iframe.html', 'assets/iframe.js']) {
      const response = await call(`${baseUrl}${file}`, {}, storybookApp);
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({
        error: { message: expect.stringContaining('Safari 16.4') as string },
      });
    }
  });
});

describe('the path of a Storybook file', () => {
  it('finds names that need encoding', async () => {
    const names = ['assets/a b.js', 'assets/[id]-Ω.js', 'assets/50%.js', 'assets/%2e%2e.js'];
    const files = Object.fromEntries(names.map((name) => [name, `// ${name}`]));
    const { baseUrl } = await published({ ...smallStorybook, ...files });

    for (const name of names) {
      const path = name.split('/').map(encodeURIComponent).join('/');
      expect(await (await get(`${baseUrl}${path}`)).text()).toBe(`// ${name}`);
    }
  });

  it.each([
    'missing.js',
    'IFRAME.HTML',
    'iframe.html/',
    'assets',
    'assets/',
    './/iframe.html',
    '..%2f..%2fimages%2fa.png',
    '%2e%2e%2f%2e%2e%2ffiles',
    'assets/..%2fiframe.html',
    'assets%5c..%5ciframe.html',
    '%E0%A4%A',
    '%',
    'iframe.html%00',
    '__proto__',
    'constructor',
  ])('answers 404 for %s, which the Storybook does not list', async (path) => {
    const { baseUrl } = await published();

    const response = await get(`${baseUrl}${path}`);

    expect(response.status).toBe(404);
    expect(response.headers.get('content-type')).toContain('application/json');
  });

  it('cannot leave the link by its dots: the URL is another route by then', async () => {
    const { baseUrl } = await published();

    expect((await get(`${baseUrl}../../me`)).status).toBe(401);
  });
});

describe('a Storybook link', () => {
  it('opens no Storybook but its own', async () => {
    const mine = await published();
    const other = await published({ ...smallStorybook, 'other.js': '// other' });
    const [id, expiry] = mine.linkToken.split('.');
    const [otherId = '', otherExpiry, otherSignature = ''] = other.linkToken.split('.');

    expect((await get(`${mine.baseUrl}other.js`)).status).toBe(404);
    for (const forged of [
      `${otherId}.${String(expiry)}.${mine.linkToken.split('.')[2] ?? ''}`,
      `${String(id)}.${String(otherExpiry)}.${otherSignature}`,
      `${otherId}.${String(Number(otherExpiry) + 14400)}.${otherSignature}`,
    ]) {
      const response = await get(`/api/storybook-files/${forged}/iframe.html`);
      expect(response.status).toBe(404);
    }
  });

  it('is needed even by a member with a session, which is not read', async () => {
    const { cookie, linkToken } = await published();
    const [id = ''] = linkToken.split('.');

    for (const token of [id, `${linkToken}0`, 'x']) {
      const response = await get(`/api/storybook-files/${token}/iframe.html`, { cookie });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({
        error: { message: 'this Storybook link is not valid' },
      });
    }
  });

  it('is written to no log line', async () => {
    const { baseUrl, linkToken } = await published();
    const logger = createCapturingLogger();
    const github = createRecordingGitHub(['octocat']);
    const features = { publishedStorybook: true };
    const app = appWithFeatures(features, { github }, fakeObservability(logger));

    await call(`${baseUrl}iframe.html`, {}, app);
    await call(`${baseUrl}missing.js`, {}, app);
    await call(baseUrl, {}, app);

    expect(logger.entries.map((entry) => entry.route)).toEqual([
      '/api/storybook-files/:token/:path{.+}',
      '/api/storybook-files/:token/:path{.+}',
      null,
    ]);
    for (const part of linkToken.split('.')) expect(logger.lines.join('\n')).not.toContain(part);
  });
});

describe('a request a published Storybook makes to the API', () => {
  // Chromium sends no cookie from the sandbox, and Safari does, so the server must not honour it.
  const signedIn = async (cookie: string) =>
    (await call('/api/me', { headers: { cookie } }, storybookApp)).status === 200;

  it.each([{ origin: 'null' }, { origin: 'null', 'sec-fetch-site': 'cross-site' }])(
    'cannot write with the session of the reviewer (%j)',
    async (headers) => {
      const { cookie } = await published();

      const response = await call(
        '/api/auth/logout',
        { method: 'POST', headers: { cookie, ...headers } },
        storybookApp,
      );

      expect(response.status).toBe(403);
      expect(await signedIn(cookie)).toBe(true);
    },
  );

  it.each(['empty', 'iframe', 'image'])('is no read of the reviewer either (%s)', async (dest) => {
    const { project, cookie } = await published();

    for (const path of ['/api/me', `/api/projects/${project.id}/storybook?branch=main`]) {
      const response = await get(path, { cookie, origin: 'null', 'sec-fetch-dest': dest });
      expect(response.status).toBe(403);
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    }
  });
});
