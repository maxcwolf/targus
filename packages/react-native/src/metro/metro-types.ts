// The parts of Metro's serializer API that `withTargusMetro` uses. Metro comes with the app, in
// whatever version that has, so its types are not imported.

export interface MetroOutput {
  readonly type: string;
  readonly data: unknown;
}

export interface MetroModule {
  readonly path: string;
  /** An optional import that did not resolve has no `absolutePath`. */
  readonly dependencies: ReadonlyMap<string, { readonly absolutePath?: string | undefined }>;
  readonly inverseDependencies: Iterable<string>;
  readonly output: readonly MetroOutput[];
  readonly getSource: () => Buffer;
}

export interface MetroGraph {
  readonly entryPoints: ReadonlySet<string>;
  readonly dependencies: ReadonlyMap<string, MetroModule>;
}

export interface SerializerOptions {
  readonly dev: boolean;
  readonly projectRoot: string;
  /** The root of the workspace, in a monorepo. */
  readonly serverRoot?: string | null | undefined;
}

export type Serializer = (
  entryPoint: string,
  preModules: MetroModule[],
  graph: MetroGraph,
  options: SerializerOptions,
) => unknown;
