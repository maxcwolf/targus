import type { ChangedModule, ChangedPart, SharedChange } from '@targus/core';

import { shortSha } from '../run/baseline-note.ts';
import { plural } from '../run/run-exit.ts';
import { onlyChangedGuide } from './module-list.ts';
import type { CapturePlan, LeftOut } from './plan.ts';

/** How many files, names and lines a message lists before it only counts the rest. */
const maxNames = 3;
const maxRows = 6;

const files = (count: number): string => plural(count, 'story file', 'story files');

function names(all: readonly string[]): string {
  const rest = all.length - maxNames;
  return [...all.slice(0, maxNames), ...(rest > 0 ? [`and ${rest} more`] : [])].join(', ');
}

/** What the parts of one kind say when they differ; `build` is `build #41`. */
type Describe = (parts: readonly ChangedPart[], build: string) => string;

const listed =
  (text: (build: string) => string): Describe =>
  (parts, build) =>
    `${text(build)} (${names(parts.map(({ name }) => name))})`;

/** By kind, the text before the `:` of a part's name, the most telling kind first. */
const kinds: readonly (readonly [kind: string, describe: Describe])[] = [
  [
    'run',
    (parts) =>
      parts
        .slice(0, 1)
        .map(
          (part) => `the ${part.name} changed: ${part.before ?? 'none'} > ${part.after ?? 'none'}`,
        )
        .join(''),
  ],
  ['native', listed((build) => `the native app is not the one of ${build}`)],
  ['static', listed((build) => `static files are not those of ${build}`)],
  ['env', listed(() => 'environment variables that the code reads changed')],
  ['define', listed(() => "values of Vite's `define` changed")],
];

/** Why facts that hold for every story make a run capture all of them. */
function describeParts(parts: readonly ChangedPart[], build: string): string {
  for (const [kind, describe] of kinds) {
    const own = parts.filter(({ name }) => name.startsWith(`${kind}:`));
    const unprefixed = own.map((part) => ({ ...part, name: part.name.slice(kind.length + 1) }));
    if (own.length > 0) return describe(unprefixed, build);
  }
  return `the bundler's own part of the bundle changed (${names(parts.map(({ name }) => name))})`;
}

function describeShared(shared: SharedChange, build: string): string {
  const { importPath, throughApp, rewritten } = shared;
  const file = importPath.at(-1) ?? '';
  if (rewritten) {
    return `${file} is not that of ${build}, though the code in it is: something changes it after it is bundled`;
  }
  const [first = '', ...rest] = importPath;
  const steps = importPath.length > 5 ? [first, '...', ...rest.slice(-3)] : importPath;
  const way = importPath.length > 1 ? ` (${steps.join(' > ')})` : '';
  const app =
    '. The app itself is bundled with Storybook, so any change in it counts. See ' +
    onlyChangedGuide;
  return `${file} is loaded by every story${way}${throughApp ? app : ''}`;
}

/** The changed files, with the files of one installed package as one. */
function rowsOf(changed: readonly ChangedModule[]): { name: string; count: number }[] {
  const groups = new Map<string, { modules: number; storyFiles: Set<string> }>();
  for (const { path, storyFiles } of changed) {
    const name = /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path)?.[0] ?? path;
    const group = groups.get(name) ?? { modules: 0, storyFiles: new Set() };
    group.modules += 1;
    for (const file of storyFiles) group.storyFiles.add(file);
    groups.set(name, group);
  }
  return [...groups]
    .map(([name, { modules, storyFiles }]) => ({
      name: modules > 1 ? `${name} (${modules})` : name,
      count: storyFiles.size,
    }))
    .sort((a, b) => b.count - a.count);
}

function changedLines(changed: readonly ChangedModule[]): string[] {
  const rows = rowsOf(changed);
  const shown = rows.length > maxRows ? rows.slice(0, maxRows - 1) : rows;
  const width = Math.max(...shown.map(({ name }) => name.length));
  const more = rows.length - shown.length;
  return [
    `  ${plural(changed.length, 'module differs', 'modules differ')}:`,
    ...shown.map(({ name, count }) => `    ${name.padEnd(width)}  ${files(count)}`),
    ...(more > 0 ? [`    and ${more} more`] : []),
  ];
}

export const everythingLine = (reason: string): string =>
  `only-changed: capturing everything: ${reason}`;

/** Why the plan captures every story, or null when it leaves some out. */
export function reasonForEverything({ baseline, comparison }: CapturePlan): string | null {
  const { parts, shared } = comparison;
  const build = `build #${baseline.number}`;
  if (parts.length > 0) return describeParts(parts, build);
  return shared === null ? null : describeShared(shared, build);
}

/** Why a run needs the story index although no code differs. */
function whyNotAll({ baseline, comparison }: CapturePlan): string {
  if (!comparison.sameStoryFiles) return 'but a story file is gone';
  if (baseline.partial) return 'but that build is of some stories only';
  return 'but it has no accepted image of some stories';
}

/** What a run says before its first story: what differs from the baseline, and what that means. */
export function describePlan(plan: CapturePlan): string[] {
  const { baseline, comparison, allLeftOut } = plan;
  const reason = reasonForEverything(plan);
  if (reason !== null) return [everythingLine(reason)];
  const build = `build #${baseline.number}`;
  if (allLeftOut !== null) {
    return [`only-changed: nothing that a story uses changed since ${build}`];
  }
  const { changed, affected, storyFiles } = comparison;
  if (affected.size === 0) {
    return [`only-changed: nothing that a story uses changed since ${build}, ${whyNotAll(plan)}`];
  }
  return [
    `only-changed: compared with ${build} (${shortSha(baseline.sha)})`,
    ...changedLines(changed),
    `  they are used by ${affected.size} of ${files(storyFiles.length)}`,
  ];
}

/** What a run says once it knows which stories there are. */
export function describeLeftOut(leftOut: LeftOut, storyCount: number, build: string): string[] {
  const { stories, withoutImage } = leftOut;
  const unaffected = stories.filter(({ reason }) => reason === 'unaffected').length;
  const own = stories.length - unaffected;
  const all = plural(storyCount, 'story', 'stories');
  return [
    `only-changed: capturing ${storyCount - stories.length} of ${all}, ${unaffected} not affected` +
      (own === 0 ? '' : `, ${own} skipped by their parameters`),
    ...(withoutImage.length === 0
      ? []
      : [
          `  ${withoutImage.length} of them only because ${build} has no accepted image of them: ` +
            names(withoutImage),
        ]),
  ];
}
