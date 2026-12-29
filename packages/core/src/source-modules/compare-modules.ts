import type { SourceModules } from '../contracts/source-modules.ts';
import { ModuleGraph, sharedModules } from './module-graph.ts';
import { lostFile, rewrittenFiles, type RewrittenFile } from './rewritten-files.ts';

/**
 * A module that differs from the baseline's, and the story files that can reach it; or a file of the
 * bundle that differs though no module in it does.
 */
export interface ChangedModule {
  readonly path: string;
  readonly storyFiles: readonly string[];
}

/** A changed module or file that every story loads. */
export interface SharedChange {
  /** The shortest way from the entry to it; it is last. */
  readonly importPath: readonly string[];
  /** The way goes through the app's own code and not through the Storybook config folder. */
  readonly throughApp: boolean;
  /** It is a file of the bundle that differs though no module in it does. */
  readonly rewritten: boolean;
}

/** One of `parts` that differs; null on the side that does not have it. */
export interface ChangedPart {
  readonly name: string;
  readonly before: string | null;
  readonly after: string | null;
}

export interface ModulesComparison {
  /** Any of these affects every story. */
  readonly parts: readonly ChangedPart[];
  /** Set when a module or a file that every story loads differs. */
  readonly shared: SharedChange | null;
  readonly changed: readonly ChangedModule[];
  readonly storyFiles: readonly string[];
  /** The story files that can reach a changed module or file. */
  readonly affected: ReadonlySet<string>;
  /** Both lists have the same story files, so no story was added or removed. */
  readonly sameStoryFiles: boolean;
}

function changedParts(base: SourceModules, current: SourceModules): ChangedPart[] {
  const names = [...new Set([...Object.keys(base.parts), ...Object.keys(current.parts)])].sort();
  return names
    .map((name) => ({
      name,
      before: base.parts[name] ?? null,
      after: current.parts[name] ?? null,
    }))
    .filter(({ before, after }) => before !== after);
}

/** The modules that differ, by position, each with the story files that reach it. */
type ChangedPositions = ReadonlyMap<number, string[]>;

function changedModules(base: ModuleGraph, current: ModuleGraph): ChangedPositions {
  const known = new Map(base.positions.map((p) => [base.pathOf(p), base.identityOf(p)]));
  const differs = (p: number) => known.get(current.pathOf(p)) !== current.identityOf(p);
  const changed = current.positions.filter((p) => !current.storyIndex.has(p) && differs(p));
  return new Map(changed.map((position) => [position, []]));
}

/** Whether both bundles have the same modules, the story index included. */
function isSameCode(base: ModuleGraph, current: ModuleGraph, changed: ChangedPositions): boolean {
  const indexOf = (graph: ModuleGraph) =>
    JSON.stringify([...graph.storyIndex].map((p) => [graph.pathOf(p), graph.identityOf(p)]));
  const isSameSize = base.positions.length === current.positions.length;
  return changed.size === 0 && isSameSize && indexOf(base) === indexOf(current);
}

/** For what is gone, there is no way to it any more. */
const alone = (path: string, rewritten: boolean): SharedChange => ({
  importPath: [path],
  throughApp: false,
  rewritten,
});

/** The first changed module that every story loads, or one that the baseline had and is gone. */
function sharedModule(
  base: ModuleGraph,
  current: ModuleGraph,
  changed: ChangedPositions,
): SharedChange | null {
  const shared = sharedModules(current);
  const first = [...shared.keys()].find((position) => changed.has(position));
  if (first === undefined) {
    const paths = new Set(current.positions.map((position) => current.pathOf(position)));
    const gone = [...sharedModules(base).keys()].map((p) => base.pathOf(p));
    const lost = gone.find((path) => !paths.has(path));
    return lost === undefined ? null : alone(lost, false);
  }
  const importPath = current.wayTo(first, shared);
  const folders = current.configFolders();
  const isConfig = (path: string) => folders.some((folder) => path.startsWith(folder));
  const throughApp = importPath.length > 1 && !importPath.some(isConfig);
  return { importPath, throughApp, rewritten: false };
}

/** The first of `files` that every story loads. */
function sharedFile(
  graph: ModuleGraph,
  files: readonly RewrittenFile[],
  changed: ChangedPositions,
): SharedChange | null {
  const shared = sharedModules(graph);
  for (const { name, positions } of files) {
    const within = positions.find((position) => shared.has(position));
    if (within === undefined) continue;
    const importPath = [...graph.wayTo(within, shared), name];
    const rewritten = !positions.some((position) => changed.has(position));
    return { importPath, throughApp: false, rewritten };
  }
  return null;
}

/**
 * What changed between the bundle of a baseline build and the current one, and which story files
 * can tell (ADR 0064). A module differs when the baseline lacks it, or when its code or what its
 * imports resolve to differs; a deleted module shows as a changed importer. The story index is left
 * out: it differs with every story file added, which itself is a changed module. A story also
 * differs when a file of the bundle it loads does and no module accounts for that.
 */
export function compareModules(base: SourceModules, current: SourceModules): ModulesComparison {
  const before = new ModuleGraph(base);
  const after = new ModuleGraph(current);
  const changed = changedModules(before, after);
  const sameCode = isSameCode(before, after, changed);
  const files = rewrittenFiles(base, current, sameCode);
  const lost = sameCode ? lostFile(base, current) : null;
  const affected = new Set<string>();
  for (const file of changed.size + files.length === 0 ? [] : after.storyFiles) {
    const reached = after.reach([file]);
    const path = after.pathOf(file);
    const found = [
      ...[...changed].filter(([position]) => reached.has(position)).map(([, list]) => list),
      ...files.filter((f) => f.positions.some((p) => reached.has(p))).map((f) => f.storyFiles),
    ];
    for (const list of found) list.push(path);
    if (found.length > 0) affected.add(path);
  }
  const storyFiles = after.storyFiles.map((position) => after.pathOf(position));
  const earlier = new Set(before.storyFiles.map((position) => before.pathOf(position)));
  const unexplained = files.filter((f) => !f.positions.some((p) => changed.has(p)));
  return {
    parts: changedParts(base, current),
    shared:
      sharedModule(before, after, changed) ??
      sharedFile(after, files, changed) ??
      (lost === null ? null : alone(lost, true)),
    changed: [
      ...[...changed].map(([position, list]) => ({
        path: after.pathOf(position),
        storyFiles: list,
      })),
      ...unexplained.map((file) => ({ path: file.name, storyFiles: file.storyFiles })),
    ],
    storyFiles,
    affected,
    sameStoryFiles:
      earlier.size === storyFiles.length && storyFiles.every((file) => earlier.has(file)),
  };
}
