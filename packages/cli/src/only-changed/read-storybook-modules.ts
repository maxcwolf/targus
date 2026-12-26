import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { SourceModules } from '@targus/core';
import { z } from 'zod';

import { isStorybookUrl } from '../capture/storybook-dir.ts';
import { modulesFileName, shortHash } from '../storybook/list-vite-modules.ts';
import { listFiles } from './list-files.ts';
import { onlyChangedGuide, withParts, type FoundModules } from './module-list.ts';

const Position = z.number().int().nonnegative();

/** What the `@targus/cli` addon writes into a built Storybook. */
const ModulesFile = z.union([
  z.object({
    list: SourceModules,
    written: z.array(z.tuple([z.string(), z.string(), z.array(Position)])),
  }),
  z.object({ error: z.string() }),
]);

/**
 * What no story shows: Storybook's own window around the preview, the story index, which the story
 * files decide, a file with the time of the build, and what tools read about the build.
 */
const leftOut =
  /^(?:project\.json|index\.html|index\.json|(?:preview|manager)-stats\.json|\.vite\/.*|sb-manager\/.*|sb-addons\/.*)$/;

/** A name in quotes, in brackets or at the end of a path. */
const fileName = /[^"'`()/\s]+\.\w+/g;
/** Vite's list of the files each story needs, which differs when any story imports something else. */
const neededFiles = /m\.f=\[[^\]]*\]|__vite__mapDeps\(\[[\d,]*\]\)/g;
const sourceMapLink = /\n(?:\/\/|\/\*)# sourceMappingURL=.*/;

/**
 * A script or a stylesheet without the names of the files Vite wrote, which hold a hash of the content
 * of each, so that a file differs only when it does itself.
 */
const withoutNames = (text: string, names: ReadonlySet<string>): string =>
  text
    .replace(sourceMapLink, '')
    .replace(neededFiles, '')
    .replace(fileName, (name) => (names.has(name) ? '' : name));

/** The page the preview runs in, also without the links that only load some of the files early. */
function pageContent(html: string, names: ReadonlySet<string>): string {
  const hasName = (link: string) => (link.match(fileName) ?? []).some((name) => names.has(name));
  return withoutNames(
    html.replace(/<link\b[^>]*>/g, (link) => (hasName(link) ? '' : link)),
    names,
  );
}

/** The list and the files of a Storybook, and a hash of each file that says nothing of a module. */
async function readFiles(
  dir: string,
  written: readonly (readonly [string, string, number[]])[],
): Promise<{ files: SourceModules['files']; others: Record<string, string> }> {
  const names = new Set(written.map(([name]) => path.posix.basename(name)));
  const covered = new Set(written.flatMap(([name]) => [name, `${name}.map`]));
  const contentOf = async (name: string): Promise<string> => {
    const bytes = await readFile(path.join(dir, name));
    if (name === 'iframe.html') return shortHash(pageContent(bytes.toString('utf8'), names));
    return /\.(?:[cm]?js|css)$/.test(name) && covered.has(name)
      ? shortHash(withoutNames(bytes.toString('utf8'), names))
      : shortHash(bytes);
  };
  const files: SourceModules['files'] = [];
  for (const [name, source, modules] of written) {
    files.push([name, source, await contentOf(name), modules]);
  }
  const others: Record<string, string> = {};
  for (const name of await listFiles(dir)) {
    if (covered.has(name) || name === modulesFileName || leftOut.test(name)) continue;
    others[name] = await contentOf(name);
  }
  return { files, others };
}

/** What the Storybook in the directory `storybook` was bundled from, with its static files. */
export async function readStorybookModules(storybook: string): Promise<FoundModules> {
  if (isStorybookUrl(storybook)) {
    return { missing: '--storybook is an address. Pass the directory `storybook build` wrote' };
  }
  const dir = path.resolve(storybook);
  const text = await readFile(path.join(dir, modulesFileName), 'utf8').catch(() => null);
  if (text === null) {
    return {
      missing:
        'this Storybook was built without the @targus/cli addon, which works with Vite. Add it to ' +
        '.storybook/main. If it is there, `storybook build` could not find the package: install ' +
        `it as a dev dependency. See ${onlyChangedGuide}`,
    };
  }
  const file = ModulesFile.safeParse(JSON.parse(text)).data;
  if (file === undefined) {
    return { missing: `${modulesFileName} is not one this version of the CLI can read` };
  }
  if ('error' in file) return { missing: `the @targus/cli addon has no list: ${file.error}` };
  const { files, others } = await readFiles(dir, file.written);
  return withParts({ modules: { ...file.list, files } }, 'static', others);
}
