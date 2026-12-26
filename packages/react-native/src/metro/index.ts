import { createRequire } from 'node:module';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import { listModules, shortHash, type ModuleList } from './list-modules.ts';
import type { MetroModule, Serializer } from './metro-types.ts';

/** The parts of a Metro config that `withTargusMetro` reads. */
export interface MetroConfig {
  readonly projectRoot?: string | undefined;
  readonly serializer?:
    { readonly customSerializer?: Serializer | null | undefined } | null | undefined;
}

function warn(problem: string, error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  console.warn(`targus: ${problem}, so --only-changed will capture everything: ${reason}`);
}

/** A module of Metro itself, which older versions export under another path. */
function loadFromMetro(require: NodeJS.Require, name: string): (...args: unknown[]) => unknown {
  const load = (file: string) => {
    const loaded = require(file) as { default?: unknown };
    return (loaded.default ?? loaded) as (...args: unknown[]) => unknown;
  };
  try {
    return load(`metro/private/${name}`);
  } catch {
    return load(`metro/src/${name}`);
  }
}

/** What Metro does with a bundle when the config names no serializer. */
function defaultSerializer(projectRoot: string): Serializer {
  const require = createRequire(path.join(projectRoot, 'package.json'));
  const baseJSBundle = loadFromMetro(require, 'DeltaBundler/Serializers/baseJSBundle');
  const bundleToString = loadFromMetro(require, 'lib/bundleToString');
  return (...bundle) => (bundleToString(baseJSBundle(...bundle)) as { code: string }).code;
}

/**
 * The list as a statement of the bundle, which Hermes keeps in the bytecode as it is. The checksum
 * and the length tell the CLI that it found the whole of it.
 */
function moduleHolding(list: ModuleList): MetroModule {
  const text = gzipSync(JSON.stringify(list)).toString('base64');
  const marked = `targus-modules:1:${shortHash(text)}:${String(text.length)}:${text}`;
  const code = `globalThis.__TARGUS_MODULES__="${marked}";`;
  return {
    path: '__targus_modules__',
    dependencies: new Map(),
    inverseDependencies: new Set(),
    getSource: () => Buffer.from(code),
    output: [{ type: 'js/script/virtual', data: { code, map: [], lineCount: 1 } }],
  };
}

/**
 * Write the list of what the stories are bundled from into the bundle, for `targus run
 * --only-changed` (ADR 0064). Wrap the whole Metro config in it. Only a production bundle with a
 * Storybook in it is changed; a development bundle and the app's own never are.
 */
export function withTargusMetro<Config extends MetroConfig>(config: Config): Config {
  let inner = config.serializer?.customSerializer ?? null;
  try {
    inner ??= defaultSerializer(config.projectRoot ?? process.cwd());
  } catch (error) {
    warn('cannot load Metro', error);
    return config;
  }
  const serialize = inner;
  const customSerializer: Serializer = (entryPoint, preModules, graph, options) => {
    try {
      const list = options.dev ? null : listModules(preModules, graph, options);
      // Into the array Metro gave: it makes the source map from the same one, after this.
      if (list !== null) preModules.push(moduleHolding(list));
    } catch (error) {
      warn('cannot list the modules of this bundle', error);
    }
    return serialize(entryPoint, preModules, graph, options);
  };
  return { ...config, serializer: { ...config.serializer, customSerializer } };
}
