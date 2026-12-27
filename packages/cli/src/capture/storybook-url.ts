import { TargusError, type GlobalValue } from '@targus/core';

/**
 * Where a Storybook is, from an address that may have been copied out of the browser: without the
 * story it shows, its `index.html` or `iframe.html`, and the slash at the end.
 */
export function storybookBaseUrl(address: string): string {
  if (!URL.canParse(address)) {
    throw new TargusError('bad_request', `--storybook ${address} is not a valid address`);
  }
  const { origin, username, password, pathname } = new URL(address);
  const login = username === '' ? '' : `${username}:${password}@`;
  const dir = pathname.replace(/\/(?:index|iframe)\.html$/, '').replace(/\/+$/, '');
  return `${origin.replace('//', `//${login}`)}${dir}`;
}

/**
 * What Storybook's URL parser accepts (`parseArgsParam`): it drops any other key or value, and
 * reads text that looks like a number as a number.
 */
const safeText = /^[a-zA-Z0-9 _-]*$/;
const numeric = /^-?[0-9]+(\.[0-9]+)?$/;
const hexColor = /^#([a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/i;

/** A plain value as Storybook reads it from the URL, or `null` when it would misread it. */
function plainValue(value: string | number | boolean | null): string | null {
  if (typeof value === 'string') {
    if (hexColor.test(value)) return `!hex(${value.slice(1)})`;
    return safeText.test(value) && !numeric.test(value) ? encodeURIComponent(value) : null;
  }
  if (typeof value === 'number') return numeric.test(String(value)) ? String(value) : null;
  return `!${String(value)}`;
}

/**
 * One global as `key:value` pairs, an object's keys joined with dots, or `null` when the URL
 * cannot carry it exactly.
 */
function globalPairs(key: string, value: GlobalValue): string[] | null {
  if (!safeText.test(key.replaceAll('.', ''))) return null;
  if (value === null || typeof value !== 'object') {
    const text = plainValue(value);
    return text === null ? null : [`${encodeURIComponent(key)}:${text}`];
  }
  if (Array.isArray(value)) return null;
  const pairs: string[] = [];
  for (const [name, inner] of Object.entries(value)) {
    const nested = name.includes('.') ? null : globalPairs(`${key}.${name}`, inner);
    if (nested === null) return null;
    pairs.push(...nested);
  }
  return pairs;
}

/**
 * The URL of one story on its own, with a mode's globals in Storybook's `key:value;…` form.
 * `chromatic=true` makes `isChromatic()` true, so a story that freezes itself for a capture does
 * so. A global the URL cannot carry is left out; `applyGlobals` sets it once the story is open.
 */
export function storyUrl(
  baseUrl: string,
  storyId: string,
  globals: Readonly<Record<string, GlobalValue>> = {},
): string {
  const id = encodeURIComponent(storyId);
  const url = `${baseUrl}/iframe.html?id=${id}&viewMode=story&chromatic=true`;
  const pairs = Object.entries(globals).flatMap(([key, value]) =>
    key.includes('.') ? [] : (globalPairs(key, value) ?? []),
  );
  return pairs.length === 0 ? url : `${url}&globals=${pairs.join(';')}`;
}
