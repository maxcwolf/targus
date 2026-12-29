import path from 'node:path';

import type { Exec } from '../adapters/exec.adapter.ts';
import { projectConfigFileNames } from '../project-config.ts';
import { findAppPath, type AppPath } from './app-path.ts';
import { firstFile, readText, sourceNames } from './app-files.ts';
import {
  androidByHand,
  appPathByHand,
  captureModeByHand,
  channelByHand,
  decoratorByHand,
  metroListByHand,
  openingByHand,
  platformByHand,
  webListByHand,
} from './by-hand.ts';
import { addCaptureMode } from './capture-mode.ts';
import { configJson, configModule, configOf } from './config-file.ts';
import { addDecorator } from './decorator.ts';
import type { DetectedApp } from './detect-app.ts';
import { githubWorkflow, workflowPath } from './github-workflow.ts';
import { guides } from './guides.ts';
import { buildScript, buildScriptPath, bundleScript, bundleScriptPath } from './ios-scripts.ts';
import { addMetroList, addWebList } from './only-changed.ts';
import { PlanBuilder, type SetupPlan } from './plan-builder.ts';
import { packagesToInstall } from './required-packages.ts';
import { maskComments } from './source-text.ts';

const isConfigFile = (name: string): boolean =>
  (projectConfigFileNames as readonly string[]).includes(name);

/** What the on-device Storybook is captured on. */
interface NativePlatforms {
  readonly ios: boolean;
  readonly android: boolean;
}

/** What the config that is there names; iOS for an app that has none, or one that cannot be read. */
async function nativePlatformsOf(root: string): Promise<NativePlatforms> {
  const config = await firstFile(root, projectConfigFileNames);
  const code = maskComments(config?.text ?? '');
  const names = (platform: string): boolean =>
    new RegExp(String.raw`(?<![\w.])(['"]?)${platform}\1\s*:`).test(code);
  const android = names('android');
  return { ios: names('ios') || !android, android };
}

/** The three files of the app that a capture needs a change in. */
async function planEdits(
  builder: PlanBuilder,
  { metro }: DetectedApp,
  configDir: string,
): Promise<void> {
  await builder.edit({
    names: sourceNames(configDir, 'preview'),
    change: addDecorator,
    why: 'tells targus when a story is on screen, or why it is not',
    instead: decoratorByHand,
  });
  await builder.edit({
    names: sourceNames(configDir, 'index'),
    change: addCaptureMode,
    why: 'shows the story alone, and lets targus choose it, during a capture only',
    instead: captureModeByHand,
  });
  if (metro === null) return;
  await builder.edit({
    names: [metro.path],
    change: addMetroList,
    why: 'lists what is bundled, for `targus run --only-changed`',
    instead: metroListByHand,
  });
}

/** The two scripts that build the app for the simulator. */
async function planScripts(builder: PlanBuilder, app: DetectedApp, appPath: AppPath) {
  await builder.create(
    buildScriptPath,
    buildScript(app, appPath.path),
    'builds the app for the simulator',
  );
  await builder.create(
    bundleScriptPath,
    bundleScript(app, appPath.path),
    'puts changed JavaScript into that app, in seconds',
  );
}

async function planOnDevice(
  builder: PlanBuilder,
  app: DetectedApp,
  appPath: AppPath,
  { ios, android }: NativePlatforms,
) {
  const { onDevice, root, opening, isExpo } = app;
  if (onDevice === null) return;
  await planEdits(builder, app, onDevice.configDir);
  if (ios) {
    await planScripts(builder, app, appPath);
    if (opening.openedBy === null) builder.byHand.push(openingByHand(isExpo, onDevice.configDir));
    const entry = await firstFile(root, sourceNames(onDevice.configDir, 'index'));
    builder.byHand.push(
      ...(entry === null ? [] : channelByHand(entry)),
      ...appPathByHand(appPath, {
        build: builder.creates(buildScriptPath),
        bundle: builder.creates(bundleScriptPath),
      }),
    );
  }
  if (android) builder.byHand.push(androidByHand);
}

/** The addon that lists what a web Storybook is made of. Only Vite can say, and only a dependency. */
async function planWeb(builder: PlanBuilder, { web, root }: DetectedApp, hasCli: boolean) {
  if (web === null || !hasCli) return;
  const names = sourceNames(web.configDir, 'main');
  const main = await firstFile(root, names);
  if (main === null || !/vite/i.test(main.text)) return;
  await builder.edit({
    names,
    change: addWebList,
    why: 'lists what is bundled, for `targus run --only-changed`',
    instead: webListByHand,
  });
}

async function planConfig(
  builder: PlanBuilder,
  app: DetectedApp,
  appPath: string,
  hasCli: boolean,
): Promise<void> {
  const existing = await firstFile(app.root, projectConfigFileNames);
  if (existing !== null) {
    builder.kept.push(existing.path);
    return;
  }
  const config = configOf(app, appPath);
  const why = 'what to capture, and on which device';
  const [module, json] = projectConfigFileNames;
  // The module imports the CLI, which has to be a dependency, and needs a Node that runs TypeScript.
  if (hasCli && process.features.typescript !== false)
    await builder.create(module, configModule(config), why);
  else await builder.create(json, configJson(config), why);
}

/** From the app's folder to the top of the repository. */
const up = (folder: string): string =>
  folder === ''
    ? '.'
    : folder
        .split('/')
        .map(() => '..')
        .join('/');

/** The guide for a CI service that init writes no job for. */
const ciGuides = {
  CircleCI: `${guides}/ci-circleci.md`,
  'EAS Workflows': `${guides}/ci-eas.md`,
  'another CI service': `${guides}/ci-github-actions.md#other-ci-services`,
} as const;

async function planCi(builder: PlanBuilder, app: DetectedApp, appPath: string): Promise<void> {
  if (app.ci === 'GitHub Actions') {
    const file = path.relative(app.root, path.join(app.root, up(app.folder), workflowPath));
    const why = 'captures every pull request, and the default branch';
    await builder.create(file, githubWorkflow(app, appPath), why);
    const hasNewConfig = builder.changes.some(({ path: name }) => isConfigFile(name));
    if (builder.kept.includes(file) && hasNewConfig && app.onDevice !== null && app.web !== null) {
      builder.byHand.push(`${file}: ${platformByHand}`);
    }
    return;
  }
  builder.byHand.push(`${app.ci}: add a job for targus, as ${ciGuides[app.ci]} shows`);
}

/** Keep builds and images out of git, when nothing does yet. */
async function planGitignore(builder: PlanBuilder, app: DetectedApp, exec: Exec): Promise<void> {
  const folders = [
    'visual',
    ...(app.onDevice === null ? [] : ['build']),
    ...(app.web === null ? [] : [app.web.outputDir]),
  ];
  const missing: string[] = [];
  for (const folder of folders) {
    const isIgnored = await exec('git', ['-C', app.root, 'check-ignore', '-q', `${folder}/x`]).then(
      () => true,
      () => false,
    );
    if (!isIgnored) missing.push(`/${folder}/`);
  }
  if (missing.length === 0) return;
  const before = await readText(path.join(app.root, '.gitignore'));
  const start = before === null || before === '' ? '' : `${before.trimEnd()}\n\n`;
  builder.changes.push({
    path: '.gitignore',
    before,
    after: `${start}# targus builds and captures\n${missing.join('\n')}\n`,
    why: 'keeps builds and images out of git',
  });
}

/** Everything `targus init` would do to the app, without doing any of it. */
export async function planSetup(app: DetectedApp, exec: Exec, version: string): Promise<SetupPlan> {
  const install = await packagesToInstall(app, version);
  const appPath = await findAppPath(app.root);
  const builder = new PlanBuilder(app.root);
  const hasCli = app.packageJson.scripts.targus === undefined;
  await planConfig(builder, app, appPath.path, hasCli);
  const platforms = await nativePlatformsOf(app.root);
  await planOnDevice(builder, app, appPath, platforms);
  await planWeb(builder, app, hasCli);
  // The guide has the job for Android.
  const inCi = platforms.ios ? app : { ...app, onDevice: null };
  if (inCi.onDevice !== null || inCi.web !== null) await planCi(builder, inCi, appPath.path);
  await planGitignore(builder, app, exec);
  const { changes, kept, byHand } = builder;
  return { install, changes, kept, byHand, isForIos: app.onDevice !== null && platforms.ios };
}
