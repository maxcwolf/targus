import { z } from 'zod';

// What a bundler put into a Storybook (ADR 0064): `withTargusMetro` and the `@targus/cli` Storybook
// preset write it into the bundle, and `targus run` uploads it with the build, so that a later run
// can tell which stories a change can have affected.

/** The most modules one list may have. */
export const maxSourceModules = 50_000;
/** The largest list the server takes, gzipped, and the largest the CLI unpacks. */
export const maxModulesBytes = 2 * 1024 * 1024;
export const maxUnpackedModulesBytes = 50 * 1024 * 1024;

const Index = z.number().int().nonnegative();

/**
 * One module: its path relative to the folder the bundler ran in, a hash of its compiled code, and
 * the modules it imports as positions in the list, in order; null for an import that did not resolve.
 */
export const SourceModule = z.tuple([
  z.string().min(1).max(1024),
  z.string().min(1).max(64),
  z.array(Index.nullable()),
]);
export type SourceModule = z.infer<typeof SourceModule>;

/**
 * A file the bundler wrote: its name, a hash of what went into it, a hash of what it holds, and the
 * positions of the modules in it. A plugin may still change a file after the last module is compiled,
 * which shows in no module: then the same went in and something else came out.
 */
export const BundledFile = z.tuple([
  z.string().min(1).max(1024),
  z.string().min(1).max(64),
  z.string().min(1).max(64),
  z.array(Index),
]);
export type BundledFile = z.infer<typeof BundledFile>;

interface Positions {
  readonly entry: number;
  readonly storyIndex: readonly number[];
  readonly modules: readonly SourceModule[];
  readonly files: readonly BundledFile[];
}

function pointsIntoTheList({ entry, storyIndex, modules, files }: Positions): boolean {
  const isKnown = (index: number | null) => index === null || index < modules.length;
  return (
    [entry, ...storyIndex].every(isKnown) &&
    modules.every(([, , imports]) => imports.every(isKnown)) &&
    files.every(([, , , positions]) => positions.every(isKnown))
  );
}

/**
 * `PUT` and `GET /api/builds/:id/modules`, gzipped JSON. `entry` is the module the bundle starts
 * with, and `storyIndex` the generated ones that import every story file. `parts` are named facts
 * that affect every story, such as a file of the native app or the version of the browser.
 */
export const SourceModules = z
  .object({
    version: z.literal(1),
    entry: Index,
    storyIndex: z.array(Index).min(1),
    modules: z.array(SourceModule).min(1).max(maxSourceModules),
    files: z.array(BundledFile).default([]),
    parts: z.record(z.string(), z.string()),
    /** The stories their own `skip` parameter left out, which have no snapshot to say so. */
    skippedStories: z.array(z.string().min(1)).default([]),
  })
  .refine(pointsIntoTheList, { message: 'a position is outside the list of modules' });
export type SourceModules = z.infer<typeof SourceModules>;
