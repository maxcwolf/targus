// @ts-check
// Refuses to publish a commit that is not a release (ADR 0073): changesets that nobody turned into a
// version, or packages with different versions or none. Prints the version, which the release
// workflow tags the commit with.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { publishedPackages } from './lib/declaration-specifiers.mjs';
import { runCli } from './lib/scaffold.mjs';

/**
 * The version that `root` is ready to be published as.
 * @param {string} root
 * @returns {string}
 */
export function releaseVersion(root) {
  const waiting = readdirSync(path.join(root, '.changeset')).filter(
    (file) => file.endsWith('.md') && file !== 'README.md',
  );
  if (waiting.length > 0) {
    throw new Error(
      `${String(waiting.length)} changesets are not in a version yet: run yarn changeset version, ` +
        'and merge what it writes first',
    );
  }
  const versions = publishedPackages.map((dir) => {
    /** @type {unknown} */
    const manifest = JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
    return /** @type {{ version: string }} */ (manifest).version;
  });
  const [version = '0.0.0'] = versions;
  if (new Set(versions).size > 1) {
    throw new Error(`the packages have different versions: ${versions.join(', ')}`);
  }
  if (version === '0.0.0') throw new Error('the packages have no version yet');
  return version;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  void runCli((_args, root) => Promise.resolve(releaseVersion(root)));
}
