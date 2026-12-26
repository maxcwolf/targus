import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import { z } from 'zod';

import { listFiles } from './only-changed/list-files.ts';

// src/version.ts and dist/version.js both sit one level below the package root.
const packageJson = z
  .object({ version: z.string().min(1) })
  .parse(createRequire(import.meta.url)('../package.json'));

export const cliVersion = packageJson.version;

/** The version with a hash of the code: a CLI built from a checkout changes without a new version. */
export async function cliBuild(dir = import.meta.dirname): Promise<string> {
  const hash = createHash('sha256');
  for (const file of await listFiles(dir)) {
    if (/\.js$|(?<!\.d)\.ts$/.test(file)) hash.update(await readFile(path.join(dir, file)));
  }
  return `${cliVersion} (${hash.digest('hex').slice(0, 8)})`;
}
