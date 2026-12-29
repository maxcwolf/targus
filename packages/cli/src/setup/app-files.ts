import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

/** A file, or null when there is none. */
export async function readBytes(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    const { code } = error as { code?: unknown };
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
}

/** The text of a file, or null when there is none. */
export async function readText(file: string): Promise<string | null> {
  return (await readBytes(file))?.toString('utf8') ?? null;
}

/** A file of the app, by its path in the app. */
export interface AppFile {
  readonly path: string;
  readonly text: string;
}

/** The first of `names` that exists in `root`. */
export async function firstFile(root: string, names: readonly string[]): Promise<AppFile | null> {
  for (const name of names) {
    const text = await readText(path.join(root, name));
    if (text !== null) return { path: name, text };
  }
  return null;
}

/** `dir/name` with each extension a JavaScript project may use. */
export function sourceNames(dir: string, name: string): string[] {
  return ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.cjs', '.mts'].map((extension) =>
    path.join(dir, name + extension),
  );
}

const Dependencies = z.record(z.string(), z.string()).catch({});
const PackageJson = z.object({
  main: z.string().optional().catch(undefined),
  scripts: Dependencies,
  dependencies: Dependencies,
  devDependencies: Dependencies,
  packageManager: z.string().optional().catch(undefined),
  version: z.string().optional().catch(undefined),
});
export type PackageJson = z.infer<typeof PackageJson>;

/** A package.json, or null when there is none or it cannot be read as one. */
export async function readPackageJson(dir: string): Promise<PackageJson | null> {
  const text = await readText(path.join(dir, 'package.json'));
  if (text === null) return null;
  try {
    return PackageJson.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

/** `dir` and the folders above it, up to `top`. */
export function foldersUpTo(dir: string, top: string): string[] {
  const parent = path.dirname(dir);
  return dir === top || parent === dir ? [dir] : [dir, ...foldersUpTo(parent, top)];
}

/** The version of an installed package, looked for as Node does; null when it is not installed. */
export async function installedVersion(root: string, name: string): Promise<string | null> {
  for (const dir of foldersUpTo(root, path.parse(root).root)) {
    const installed = await readPackageJson(path.join(dir, 'node_modules', name));
    if (installed !== null) return installed.version ?? null;
  }
  return null;
}
