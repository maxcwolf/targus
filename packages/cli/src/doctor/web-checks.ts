import path from 'node:path';

import type { BrowserSession, ChromiumOptions } from '../adapters/chromium.adapter.ts';
import type { Exec } from '../adapters/exec.adapter.ts';
import { newerSource } from '../capture/newer-source.ts';
import { checkStorybook, isStorybookUrl } from '../capture/storybook-dir.ts';
import { defaultPixelRatio } from '../run/run-targets.ts';
import { firstFile, sourceNames } from '../setup/app-files.ts';
import { listsWebModules } from '../setup/only-changed.ts';
import type { AppCheckInput } from './app-checks.ts';
import { ok, problem, reasonOf, warning, type Check } from './check.ts';

export interface WebStorybookInput {
  readonly root: string;
  readonly storybook: string | undefined;
  readonly buildCommand: string;
  readonly exec: Exec;
}

/** The built Storybook a web capture opens, with the current source in it. */
export const checkWebStorybook =
  ({ root, storybook, buildCommand, exec }: WebStorybookInput): Check =>
  async () => {
    if (storybook === undefined) {
      const what = 'the targus config does not say where the web Storybook is';
      return problem(what, "add storybook: 'storybook-static' to platforms.web");
    }
    const shown = isStorybookUrl(storybook) ? storybook : path.relative(root, storybook);
    try {
      await checkStorybook(storybook);
    } catch {
      return problem(`the web Storybook is not built: ${shown} has none`, buildCommand);
    }
    const built = path.join(storybook, 'index.json');
    const changed = isStorybookUrl(storybook)
      ? null
      : await newerSource({ dir: root, built, platform: 'web' }, exec);
    if (changed === null) return ok(`the web Storybook is built (${shown})`);
    return warning(`the web Storybook in ${shown} is older than ${changed}`, buildCommand);
  };

/** Chromium starts, with the playwright-core the captures use. */
export const checkChromium =
  (launch: (options: ChromiumOptions) => Promise<BrowserSession>, add: string): Check =>
  async () => {
    try {
      const session = await launch({ pixelRatio: defaultPixelRatio });
      await session.close();
      return ok(session.browser);
    } catch (error) {
      const reason = reasonOf(error);
      if (reason.includes('needs the playwright-core package')) {
        return problem('playwright-core is not installed', `${add} playwright-core`);
      }
      const what = reason.split('\n')[0]?.replace(/\): .*$/, ')') ?? 'cannot start Chromium';
      return problem(what, 'npx playwright-core install chromium');
    }
  };

/** `--only-changed` without the list of the bundler captures everything, on every run. */
export const checkWebList =
  ({ app: { root, web, targus }, config }: AppCheckInput): Check =>
  async () => {
    if (web === null || config?.onlyChanged === undefined || config.onlyChanged === false) {
      return null;
    }
    const main = await firstFile(root, sourceNames(web.configDir, 'main'));
    if (main === null || listsWebModules(main.text)) return null;
    const what = `onlyChanged is on, and ${main.path} does not have the @targus/cli addon: every story is captured`;
    return warning(what, `${targus} init`);
  };
