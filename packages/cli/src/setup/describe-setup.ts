import { androidBuildScript, androidGuide } from '../capture/apk.ts';
import { changedLines } from './changed-lines.ts';
import type { DefaultBranch, DetectedApp } from './detect-app.ts';
import { guides } from './guides.ts';
import { buildScriptPath, bundleScriptPath } from './ios-scripts.ts';
import type { StorybookOpening } from './opening.ts';
import type { FileChange, SetupPlan } from './plan-builder.ts';
import { unpublishedVersion } from './required-packages.ts';

/** How the app comes to open Storybook, and with what it is bundled for that. */
export function describeOpening({ switches, openedBy }: StorybookOpening): string {
  if (openedBy === null) return 'nothing that opens Storybook when the app starts';
  const set = Object.entries(switches).map(([name, value]) => `${name}=${value}`);
  const how = set.length === 0 ? '' : `, bundled with ${set.join(' ')}`;
  return `opens Storybook when it starts (${openedBy}${how})`;
}

function describeBranch({ name, isGuess }: DefaultBranch): string {
  return isGuess
    ? `default branch ${name}, which is a guess: correct it in the workflow if it is another one`
    : `default branch ${name}`;
}

/** What init found, for the user to notice when it is wrong. */
export function describeApp(app: DetectedApp): string[] {
  const { onDevice, web, packageManager, ci, defaultBranch } = app;
  const kind = app.isExpo ? 'Expo app' : 'React Native app';
  return [
    `Found in ${app.folder === '' ? app.root : app.folder}:`,
    ...(onDevice === null
      ? []
      : [
          `  ${kind} with Storybook ${onDevice.version} on the device (${onDevice.configDir})`,
          `  ${describeOpening(app.opening)}`,
        ]),
    ...(web === null ? [] : [`  Storybook ${web.version} for the web (${web.configDir})`]),
    `  ${packageManager.name}, ${ci}, ${describeBranch(defaultBranch)}`,
  ];
}

function describeChange({ path, before, after, why }: FileChange): string[] {
  if (before === null) return [`  create  ${path}`, `          ${why}`];
  const diff = changedLines(before, after)
    .filter((line) => line.trim() !== '+')
    .map((line) => `          ${line}`);
  return [`  change  ${path}`, `          ${why}`, ...diff];
}

const indented = (text: string): string => text.split('\n').join('\n    ');

/** Everything the plan does, keeps and leaves to the user. */
export function describePlan(plan: SetupPlan, app: DetectedApp): string[] {
  const { install, changes, kept, byHand } = plan;
  const installs = install.length === 0 ? [] : [`  install ${install.join(' ')}`];
  const add = [app.packageManager.name, ...app.packageManager.add].join(' ');
  return [
    ...(install.length + changes.length === 0
      ? ['Nothing to change: this app is set up.']
      : ['targus init will:', ...installs, ...installs.map(() => `          with ${add}`)]),
    ...changes.flatMap(describeChange),
    ...kept.map((file) => `  keep    ${file}`),
    ...(byHand.length === 0 ? [] : ['', 'You have to do this yourself:']),
    ...byHand.map((item) => `  - ${indented(item)}`),
  ];
}

/** What is left before pull requests get a check, once the files are there. */
function ciSteps(app: DetectedApp, version: string): string[] {
  if (app.ci !== 'GitHub Actions') return [];
  return [
    '',
    'For pull requests, commit these files and add to the repository on GitHub, under Settings,',
    'Secrets and variables, Actions: the secret TARGUS_TOKEN and the variable TARGUS_API_URL.',
    ...(version === unpublishedVersion
      ? [
          'Until the packages are on npm the workflow also needs a checkout of targus: see "Until the',
          `packages are on npm" in ${guides}/ci-github-actions.md`,
        ]
      : []),
  ];
}

/** The commands from here to the first build. */
export function nextSteps(app: DetectedApp, plan: SetupPlan, version: string): string[] {
  const builds = [
    ...(app.onDevice === null
      ? []
      : [`bash ${plan.isForIos ? buildScriptPath : androidBuildScript}`]),
    ...(app.web === null ? [] : [app.web.buildCommand]),
  ];
  const isFirstNative = app.onDevice !== null;
  return [
    plan.byHand.length === 0
      ? 'Next:'
      : 'Next, after what is listed above under "You have to do this yourself":',
    `  1. ${builds.join(' && ')}`,
    `     builds what targus captures${isFirstNative ? '; the first native build takes some minutes' : ''}`,
    `  2. ${app.targus} run`,
    '     captures every story and publishes the first build. It needs TARGUS_API_URL and',
    '     TARGUS_TOKEN: the two lines that set them are in the settings of your project on the',
    '     targus server, under Tokens.',
    `     On ${app.defaultBranch.name} that build is what pull requests are compared with.`,
    '',
    ...(plan.isForIos
      ? [
          `After a change to JavaScript, run \`bash ${bundleScriptPath}\` before the next run.`,
          `Android can be captured too, in beta: ${androidGuide}`,
        ]
      : []),
    `If something does not work, \`${app.targus} doctor\` says what is missing.`,
    ...ciSteps(app, version),
  ];
}
