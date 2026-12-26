import { withStorageShim } from './storage-shim.ts';

// How a file of a published Storybook is answered (ADR 0052). Whoever can publish to a project can
// run script in a reviewer's browser, so what a file may do there is decided here, on every
// response, and nothing the publisher sent takes part in it but the path.

const utf8 = (type: string): string => `${type}; charset=utf-8`;

/** The types of the files a built Storybook has; any other is a download with no type. */
const typeByExtension = new Map([
  ['html', utf8('text/html')],
  ['js', utf8('text/javascript')],
  ['mjs', utf8('text/javascript')],
  ['css', utf8('text/css')],
  ['json', utf8('application/json')],
  ['txt', utf8('text/plain')],
  ['svg', 'image/svg+xml'],
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp'],
  ['avif', 'image/avif'],
  ['ico', 'image/x-icon'],
  ['woff', 'font/woff'],
  ['woff2', 'font/woff2'],
  ['ttf', 'font/ttf'],
  ['otf', 'font/otf'],
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
  ['mp3', 'audio/mpeg'],
  ['wav', 'audio/wav'],
  ['wasm', 'application/wasm'],
]);

function extensionOf(path: string): string {
  return /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
}

const fixedHeaders = {
  // The page gets an origin of its own, in the iframe and in a tab alike: no cookies, no access to
  // the review UI. Never add `allow-same-origin`: the files are on the review UI's own host.
  'content-security-policy': 'sandbox allow-scripts allow-forms allow-modals',
  'x-content-type-options': 'nosniff',
  // To that origin its own scripts, styles and fonts are cross-origin.
  'access-control-allow-origin': '*',
  'cross-origin-resource-policy': 'cross-origin',
  // The address holds the token.
  'referrer-policy': 'no-referrer',
  // A link names one Storybook, whose files never change.
  'cache-control': 'private, max-age=14400, immutable',
  // Who asks decides whether the file is served, so a copy kept for the frame is not for a tab.
  vary: 'Sec-Fetch-Dest, Sec-Fetch-Site',
};

/** The answer for the file at `path` of a Storybook, whose content is `bytes`. */
export async function storybookFileResponse(
  path: string,
  bytes: ReadableStream<Uint8Array>,
): Promise<Response> {
  const extension = extensionOf(path);
  const body = extension === 'html' ? withStorageShim(await new Response(bytes).text()) : bytes;
  const type = typeByExtension.get(extension) ?? 'application/octet-stream';
  return new Response(body, { headers: { ...fixedHeaders, 'content-type': type } });
}
