// @ts-check
// The docs quote the product: files and headings they link to, commands and flags, and the messages a
// user looks up. A change that leaves one of them behind fails here (ADR 0029).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';

import { builtCliHelp } from './docs-cli-help.mjs';
import { buildPackages } from './lib/build-packages.mjs';
import { anchors, codeBlocks, codeSpans, linkTargets } from './lib/markdown.mjs';
import { messagePatterns, unknownWords } from './lib/messages.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');
const onGitHub = /^https:\/\/github\.com\/maxcwolf\/targus\/(?:blob|tree)\/main\//;

/** @param {string} file */
const read = (file) => readFileSync(path.join(repoRoot, file), 'utf8');

/** @param {string[]} patterns */
function tracked(patterns) {
  const args = ['ls-files', '--cached', '--others', '--exclude-standard', '--', ...patterns];
  const { stdout } = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  return stdout.split('\n').filter((file) => file !== '' && existsSync(path.join(repoRoot, file)));
}

/** The pages for the people who use targus. */
const userDocs = tracked([
  'docs/README.md',
  'docs/guide',
  'docs/reference',
  'docs/prompts',
  'packages/*/README.md',
]);

/**
 * The file of this repository a link in `file` is to, with its anchor; null for one to elsewhere.
 * @param {string} file
 * @param {string} target
 * @returns {{ to: string, anchor: string | undefined } | null}
 */
function linkedFile(file, target) {
  const [page = '', anchor] = target.replace(onGitHub, '').split('#');
  if (onGitHub.test(target)) return { to: page, anchor };
  if (/^(?:https?|mailto):/.test(target)) return null;
  return { to: page === '' ? file : path.join(path.dirname(file), page), anchor };
}

/**
 * Why a link in `file` leads nowhere; nothing when it does not.
 * @param {string} file
 * @param {string} target
 * @returns {string[]}
 */
function brokenLink(file, target) {
  const link = linkedFile(file, target);
  if (link === null) return [];
  const { to, anchor } = link;
  if (!existsSync(path.join(repoRoot, to))) return [`${file}: ${target}: no such file`];
  // GitHub shows the README of a folder, and `#readme` leads to it.
  const markdown = to.endsWith('.md') ? to : path.join(to, 'README.md');
  if (anchor === undefined || anchor === 'readme') return [];
  return anchors(read(markdown)).has(anchor) ? [] : [`${file}: ${target}: no such heading`];
}

describe('the docs', () => {
  it('link only to files and headings that exist', () => {
    const files = tracked(['*.md']).filter((file) => !/^(?:spike|\.changeset)\//.test(file));

    const broken = files.flatMap((file) =>
      linkTargets(read(file)).flatMap((target) => brokenLink(file, target)),
    );

    assert.deepEqual(broken, []);
  });

  it('have the pages and headings that the CLI and the review UI name', () => {
    const source = tracked(['packages/cli/src', 'apps/web/src'])
      .filter((file) => !/\.(?:test|fake)\.tsx?$/.test(file))
      .map(read)
      .join('\n');
    // A page can be named apart from its folder, so every name of a page counts.
    const targets = [...source.matchAll(/[\w-]+\.md(?:#[\w-]+)?/g)].map(([target]) => target);
    assert.ok(targets.length > 5);

    const broken = targets
      .filter((target) => !/^(?:README|plan|capture-spike)\.md$/.test(target))
      .flatMap((target) => brokenLink('docs/guide/x.md', target));

    assert.deepEqual(broken, []);
  });
});

describe('the commands in the docs', () => {
  before(async () => {
    const build = await buildPackages(['packages/cli']);
    assert.equal(build.status, 0, build.output);
  });

  it('are commands and flags that targus has', () => {
    const help = builtCliHelp(repoRoot);
    const commands = [...help('').matchAll(/^ {2}([a-z][a-z-]*)\b/gm)].map(([, name = '']) => name);
    assert.ok(commands.includes('run'));
    const command = new RegExp(`\\btargus (${commands.join('|')})\\b([^\\n\`|;&)]*)`, 'g');
    // Where something is run, and not a comment that says what targus does.
    const run = /(?:^|(?:npx|yarn|pnpm|run:|&&) +)targus ([a-z][a-z-]*)/gm;
    /** @type {Map<string, Set<string>>} */
    const flags = new Map();
    /** @param {string} name */
    const flagsOf = (name) => {
      const known = flags.get(name) ?? new Set(help(name).match(/--[a-z][a-z-]*/g));
      flags.set(name, known);
      return known;
    };
    const wrong = userDocs.flatMap((file) => {
      const blocks = codeBlocks(read(file)).filter(({ language }) => language !== 'text');
      const code = [...blocks.map(({ text }) => text), ...codeSpans(read(file))].map((text) =>
        text.replace(/\\\n\s*/g, ' '),
      );
      const noCommand = code
        .flatMap((text) => [...text.matchAll(run)].map(([, name = '']) => name))
        .filter((name) => !commands.includes(name))
        .map((name) => `${file}: targus ${name}`);
      const noFlag = code.flatMap((text) =>
        [...text.matchAll(command)].flatMap(([, name = '', rest = '']) =>
          (rest.match(/(?<=\s)--[a-z][a-z-]*/g) ?? [])
            .filter((flag) => !flagsOf(name).has(flag))
            .map((flag) => `${file}: targus ${name} ${flag}`),
        ),
      );
      return [...noCommand, ...noFlag];
    });

    assert.deepEqual(wrong, []);
  });
});

/** What git, Xcode or a library writes, commands to run, and what the CLI puts together from parts. */
const notOurs =
  /^ {2}git: |^git config |^env: |^node_modules\/|Invalid (?:device|input|file)|Too big: |Unrecognized key: |Wrong bytecode|^error: pass --device and --app$/;

/** Example values, and what the CLI puts between two texts of three words or more. */
const pieces = new Set(
  (
    'ignored GET POST api builds cannot reach host load invalid failed with stories have their picture attempts at MB ' +
    'xcrun buildVersion light mode the dark theme storybook static targus cli imported from use or ' +
    'using iOS Installed each one end it window without path'
  ).split(' '),
);

describe('the messages in the troubleshooting guide', () => {
  it('are messages that targus writes', () => {
    const dirs = ['packages/cli', 'packages/core', 'packages/react-native', 'apps/api', 'apps/web'];
    const patterns = messagePatterns(dirs.map((dir) => path.join(repoRoot, dir, 'src')));
    const page = read('docs/guide/troubleshooting.md');
    const quoted = [
      ...codeBlocks(page)
        .filter(({ language }) => language === 'text')
        .flatMap(({ text }) => text.split('\n')),
      ...codeSpans(page).filter((text) => text.split(/\s+/).length >= 5),
    ].filter((line) => line.trim() !== '' && !notOurs.test(line));
    assert.ok(quoted.length > 60);

    const unknown = quoted.flatMap((line) => {
      const words = unknownWords(line, patterns).filter((word) => !pieces.has(word));
      return words.length === 0 ? [] : [`${line} (${words.join(', ')})`];
    });

    assert.deepEqual(unknown, []);
  });

  it('would miss a message that nothing writes', () => {
    const patterns = [/the app did not connect within .*? on port/gu];

    assert.deepEqual(
      unknownWords('error: the app did not connect within 60s on port 7007', patterns),
      [],
    );
    assert.deepEqual(unknownWords('error: the app did not connect at once', patterns), [
      ...['the', 'app', 'did', 'not', 'connect', 'at', 'once'],
    ]);
  });
});
