import type { SourceModules } from '../contracts/source-modules.ts';

/** `SourceModules` as a graph that is walked by position. */
export class ModuleGraph {
  readonly entry: number;
  readonly storyIndex: ReadonlySet<number>;
  readonly storyFiles: readonly number[];
  private readonly modules: SourceModules['modules'];

  constructor({ entry, storyIndex, modules }: SourceModules) {
    this.entry = entry;
    this.modules = modules;
    this.storyIndex = new Set(storyIndex);
    this.storyFiles = [...new Set(storyIndex.flatMap((index) => this.importsOf(index)))];
  }

  get positions(): readonly number[] {
    return [...this.modules.keys()];
  }

  pathOf(position: number): string {
    return this.modules[position]?.[0] ?? '';
  }

  importsOf(position: number): number[] {
    return (this.modules[position]?.[2] ?? []).filter((index) => index !== null);
  }

  /** What a module is: its code, and what its imports, in order, resolved to. */
  identityOf(position: number): string {
    const [, hash = '', imports = []] = this.modules[position] ?? [];
    return JSON.stringify([
      hash,
      ...imports.map((index) => (index === null ? null : this.pathOf(index))),
    ]);
  }

  /**
   * Every module `from` reaches, itself included, with the module each was first reached from. The
   * walk is breadth first, so following those back gives a shortest way. It never enters `closed`.
   */
  reach(
    from: readonly number[],
    closed: ReadonlySet<number> = new Set(),
  ): ReadonlyMap<number, number | null> {
    const cameFrom = new Map<number, number | null>(from.map((position) => [position, null]));
    // A map lists its entries in the order they were added, those added during the loop too.
    for (const position of cameFrom.keys()) {
      for (const next of this.importsOf(position)) {
        if (!cameFrom.has(next) && !closed.has(next)) cameFrom.set(next, position);
      }
    }
    return cameFrom;
  }

  /** The way back from `position` in what `reach` found, turned around: `position` is last. */
  wayTo(position: number, cameFrom: ReadonlyMap<number, number | null>): string[] {
    const way: string[] = [];
    for (let at: number | null = position; at !== null; at = cameFrom.get(at) ?? null) {
      way.unshift(this.pathOf(at));
    }
    return way;
  }

  /** The folders of the modules that import the story index: the Storybook config folder. */
  configFolders(): string[] {
    const importers = this.positions.filter((position) =>
      this.importsOf(position).some((index) => this.storyIndex.has(index)),
    );
    return importers.map((position) => this.pathOf(position).replace(/[^/]*$/, ''));
  }
}

/**
 * The modules every story depends on: the ones the entry loads without the story index, and the
 * ones nothing imports, which the bundler runs before the entry. They are listed in the order they
 * are reached, so the nearest to the entry comes first.
 */
export function sharedModules(graph: ModuleGraph): ReadonlyMap<number, number | null> {
  const shared = new Map(graph.reach([graph.entry], graph.storyIndex));
  const ofStories = graph.reach(graph.storyFiles);
  for (const position of graph.positions) {
    const isReached = shared.has(position) || ofStories.has(position);
    if (!isReached && !graph.storyIndex.has(position)) shared.set(position, null);
  }
  return shared;
}
