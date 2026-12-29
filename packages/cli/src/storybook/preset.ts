import type { Plugin, ResolvedConfig, Rolldown } from 'vite';

import { listWrittenFiles, type UsedAsset } from './list-vite-files.ts';
import { listViteModules, modulesFileName, positionsOf, shortHash } from './list-vite-modules.ts';

// The Storybook addon `@targus/cli`: `addons: ['@targus/cli']` in .storybook/main loads this file and
// nothing else of the CLI (ADR 0064).

const styleFile = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/;

/** What decides the bytes of the build and shows in no module. */
function toolchain(
  { build }: ResolvedConfig,
  { viteVersion, rollupVersion }: Context['meta'],
): string {
  const { target, cssTarget, minify, cssCodeSplit } = build;
  const settings = [target, cssTarget, minify, cssCodeSplit];
  return shortHash(JSON.stringify([viteVersion, rollupVersion, ...settings]));
}

/** Vite before 7 does not say its version, but Rollup then does. */
type Context = Rolldown.PluginContext & {
  readonly meta: { readonly viteVersion?: string; readonly rollupVersion: string };
};

/** The list, and what went into each file that Vite wrote for the modules in it. */
function listed(
  context: Context,
  bundle: Rolldown.OutputBundle,
  styles: ReadonlyMap<string, string>,
  config: ResolvedConfig,
) {
  const assets = new Map<string, UsedAsset>();
  const emitted = (reference: string, id: string) => {
    const name = context.getFileName(reference);
    const file = bundle[name];
    const content = file?.type === 'asset' ? file.source : (file?.code ?? null);
    if (content !== null)
      assets.set(name, { content, ids: [...(assets.get(name)?.ids ?? []), id] });
    return content;
  };
  const infoOf = (id: string) => {
    const info = context.getModuleInfo(id);
    return {
      code: info?.code ?? null,
      imports: info?.importedIds ?? [],
      dynamicImports: info?.dynamicallyImportedIds ?? [],
    };
  };
  const ids = [...context.getModuleIds()];
  const list = listViteModules(
    { ids, infoOf, styles, emitted },
    { define: config.define ?? {}, env: config.env },
    { vite: toolchain(config, context.meta) },
  );
  return { list, written: listWrittenFiles({ bundle, assets }, list, positionsOf(ids)) };
}

/** Writes the list of the modules of a build into it, or why there is none. */
export function targusModules(): Plugin {
  const styles = new Map<string, string>();
  let config: ResolvedConfig;
  return {
    name: 'targus:modules',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    // Runs after Vite compiled a style file and before it takes the text out of the module.
    transform(code, id) {
      if (styleFile.test(id)) styles.set(id, code);
      return null;
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        let content: object;
        try {
          content = listed(this, bundle, styles, config);
        } catch (error) {
          content = { error: error instanceof Error ? error.message : String(error) };
        }
        const source = JSON.stringify(content);
        this.emitFile({ type: 'asset', fileName: modulesFileName, source });
      },
    },
  };
}

/** Storybook's hook on the Vite config. */
export function viteFinal<Config extends { readonly plugins?: unknown[] }>(config: Config): Config {
  return { ...config, plugins: [...(config.plugins ?? []), targusModules()] };
}
