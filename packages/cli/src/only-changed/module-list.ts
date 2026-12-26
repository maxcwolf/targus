import { gunzipSync, gzipSync } from 'node:zlib';

import { maxModulesBytes, maxUnpackedModulesBytes, SourceModules } from '@targus/core';

/** The list of what an app or a Storybook was bundled from, or why there is none, in words. */
export type FoundModules = { readonly modules: SourceModules } | { readonly missing: string };

/** Where the user guide says how to set the bundlers up. */
export const onlyChangedGuide =
  'https://github.com/maxcwolf/targus/blob/main/docs/guide/only-changed.md';

/** The list as it is uploaded and kept beside a capture. */
export function packModules(modules: SourceModules): Uint8Array {
  return gzipSync(JSON.stringify(modules));
}

/** Whether the server takes a packed list. */
export const fitsUpload = (packed: Uint8Array): boolean => packed.length <= maxModulesBytes;

/** A packed list, or null for anything else, such as the list of a later version of the CLI. */
export function unpackModules(packed: Uint8Array): SourceModules | null {
  try {
    const text = gunzipSync(packed, { maxOutputLength: maxUnpackedModulesBytes }).toString('utf8');
    const list: unknown = JSON.parse(text);
    return SourceModules.safeParse(list).data ?? null;
  } catch {
    return null;
  }
}

/** `read`, where a list that cannot be read is only missing: it must not stop a capture. */
export async function findOrExplain(read: () => Promise<FoundModules>): Promise<FoundModules> {
  try {
    return await read();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { missing: `the module list could not be read: ${reason}` };
  }
}

/** The list with more facts that affect every story, each under a name such as `run:browser`. */
export function withParts(
  found: FoundModules,
  kind: string,
  parts: Readonly<Record<string, string>>,
): FoundModules {
  if (!('modules' in found)) return found;
  const all = { ...found.modules.parts };
  for (const [name, value] of Object.entries(parts)) all[`${kind}:${name}`] = value;
  return { modules: { ...found.modules, parts: all } };
}
