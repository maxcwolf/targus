// @ts-check
// The messages a user can meet, as the source has them, to tell whether one that the docs quote still
// exists (scripts/docs.test.mjs). A template becomes a pattern with a gap for each `${...}`.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** @param {string} text */
const wordsOf = (text) => text.match(/[\p{L}\d]{2,}/gu) ?? [];

/**
 * The source files under `dir`, without tests and their doubles.
 * @param {string} dir
 * @returns {string[]}
 */
function sources(dir) {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/\.(?:test|fake)\.tsx?$/.test(file))
    .map((file) => path.join(dir, file));
}

/**
 * The fixed parts of a string or template, with a gap between two; null for any other node.
 * @param {ts.Node} node
 * @returns {string[] | null}
 */
function fixedParts(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node)) {
    return [node.text];
  }
  if (!ts.isTemplateExpression(node)) return null;
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
}

/** Stands for a `${...}` in the text of a template. */
const gap = '\u0000';

/** @param {string} text */
const clauses = (text) => text.split(/[.:;,]\s/).map((clause) => clause.replace(/[.:;,]$/, ''));

/** @param {string} text */
const escaped = (text) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`).replace(/\s+/g, String.raw`\s+`);

/**
 * A pattern for each string in the source under `dirs`, and for each sentence and clause of it that has
 * at least three words, since the docs quote a long message in part. A value may be anything.
 * @param {readonly string[]} dirs
 * @returns {RegExp[]}
 */
export function messagePatterns(dirs) {
  /** @type {Set<string>} */
  const patterns = new Set();
  /** @param {ts.Node} node */
  const visit = (node) => {
    const parts = fixedParts(node) ?? [];
    for (const text of [parts.join(gap), ...parts, ...parts.flatMap(clauses)]) {
      if (wordsOf(text).length >= 3) patterns.add(escaped(text.trim()).replaceAll(gap, '.*?'));
    }
    ts.forEachChild(node, visit);
  };
  for (const file of dirs.flatMap(sources)) {
    visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest));
  }
  return [...patterns].map((pattern) => new RegExp(pattern, 'gu'));
}

/** The start of a line, and what stands for a value in a quoted message: `<udid>`, "x", a URL, 3. */
const sampleValues = /^(?:error|warning|ERROR):|^ERROR|<[^>]+>|"[^"]*"|https?:\/\/\S+|\S*\d\S*/gu;

/**
 * The words of a quoted message that no string in the source has at that place.
 * @param {string} message
 * @param {readonly RegExp[]} patterns
 * @returns {string[]}
 */
export function unknownWords(message, patterns) {
  let rest = message;
  for (const pattern of [sampleValues, ...patterns]) {
    for (const { index, 0: known } of message.matchAll(pattern)) {
      const end = index + known.length;
      rest = rest.slice(0, index) + ' '.repeat(known.length) + rest.slice(end);
    }
  }
  return wordsOf(rest);
}
