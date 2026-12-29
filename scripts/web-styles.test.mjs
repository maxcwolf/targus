// The review UI's stylesheets (ADR 0051): every colour is a token, and the tokens are readable in
// both themes. A test of the text of the files, because jsdom computes no colours.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const src = path.join(import.meta.dirname, '..', 'apps', 'web', 'src');
const tokensFile = path.join('styles', 'tokens.css');
/** Every stylesheet of the app, without its comments, by its path in src/. */
const sheets = new Map(
  globSync('**/*.css', { cwd: src }).map((file) => [
    file,
    readFileSync(path.join(src, file), 'utf8').replace(/\/\*.*?\*\//gs, ''),
  ]),
);
const tokens = sheets.get(tokensFile) ?? '';

/** @typedef {'light' | 'dark'} Theme */

/**
 * A colour token's value in one theme: `light-dark(#a, #b)`, or one `#a` for both.
 * @param {string} name
 * @param {Theme} theme
 */
function color(name, theme) {
  const value = new RegExp(`--${name}: ([^;]+);`).exec(tokens)?.[1] ?? '';
  const pair = /^light-dark\((#\w+), (#\w+)\)$/.exec(value);
  const chosen = (pair ? pair[theme === 'light' ? 1 : 2] : value) ?? '';
  assert.match(chosen, /^#[0-9a-f]{6}$/, `--${name} is a hex colour`);
  return chosen;
}

/**
 * Relative luminance, WCAG 2.2.
 * @param {string} colour
 */
function luminance(colour) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((start) => {
    const c = Number.parseInt(colour.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * @param {string} a
 * @param {string} b
 */
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/**
 * Every foreground token on every background token.
 * @param {string} foregrounds
 * @param {string} backgrounds
 */
const on = (foregrounds, backgrounds) =>
  foregrounds
    .split(' ')
    .flatMap((front) => backgrounds.split(' ').map((back) => /** @type {const} */ ([front, back])));

const surfaces = 'bg surface subtle fill primary-tint';
const rules = [
  {
    what: 'words are readable (WCAG 1.4.3)',
    atLeast: 4.5,
    pairs: [
      ...on('text muted lighter primary-text', surfaces),
      ...on('text', 'segment'),
      ...on('positive-text negative-text gold-text', 'bg surface fill'),
      ...on('positive-text', 'positive-tint'),
      ...on('negative-text', 'negative-tint'),
      ...on('gold-text', 'gold-tint'),
      ...on('on-solid', 'primary primary-hover positive-solid'),
      ...on('on-inverse', 'inverse'),
    ],
  },
  {
    what: 'focus rings, field edges and status colours can be made out (WCAG 1.4.11)',
    atLeast: 3,
    pairs: [
      ...on('focus border-strong', surfaces),
      ...on('positive negative gold grey', 'surface fill primary-tint'),
      ...on('primary', 'surface'),
    ],
  },
];

for (const theme of /** @type {const} */ (['light', 'dark'])) {
  describe(`the ${theme} theme`, () => {
    for (const { what, atLeast, pairs } of rules) {
      it(what, () => {
        const low = pairs
          .map(([front, back]) => ({
            pair: `--${front} on --${back}`,
            ratio: contrast(color(front, theme), color(back, theme)),
          }))
          .filter(({ ratio }) => ratio < atLeast);
        assert.deepEqual(low, []);
      });
    }

    it('raises the chosen segment from its row', () => {
      assert.ok(luminance(color('segment', theme)) > luminance(color('fill', theme)));
    });
  });
}

describe('the stylesheets', () => {
  it('take every colour from tokens.css', () => {
    const own = [...sheets]
      .filter(([file]) => file !== tokensFile)
      .filter(([, css]) => /#[0-9a-f]{3,8}\b[^{]*?;|\b(rgb|hsl|oklch)a?\(/i.test(css));
    assert.deepEqual(
      own.map(([file]) => file),
      [],
    );
  });

  it('size the shared controls for fingers wherever there are fingers, not only on a phone', () => {
    const phoneOnly = [...sheets]
      .filter(([file]) => file.startsWith('components'))
      .filter(([, css]) =>
        /@media \(width < 640px\) \{([^{}]*\{[^{}]*\})*?[^{}]*\{[^{}]*\bheight:/.test(css),
      );
    assert.deepEqual(
      phoneOnly.map(([file]) => file),
      [],
    );
  });

  it('use no custom property that nothing sets', () => {
    const all = [...sheets.values()].join('\n');
    // Set in a style attribute (Stage.tsx, SnapshotViewer.tsx).
    const inline = ['--w', '--h', '--pixel-ratio', '--zoom'];
    const set = new Set([...inline, ...(all.match(/--[\w-]+(?=:)/g) ?? [])]);
    const used = [...all.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name ?? '');
    assert.deepEqual(
      used.filter((name) => !set.has(name)),
      [],
    );
  });
});
