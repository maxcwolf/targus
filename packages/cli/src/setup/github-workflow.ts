import path from 'node:path';

import type { DetectedApp } from './detect-app.ts';
import { buildScriptPath, bundleScriptPath } from './ios-scripts.ts';

export const workflowPath = '.github/workflows/targus.yml';

/** Put `text` at the depth of a job's steps, leaving empty lines empty. */
const steps = (...parts: readonly string[]): string =>
  parts.map((part) => part.trimEnd().replace(/^(?=.)/gm, '      ')).join('\n\n');

/** What every job starts with: the full history, Node and the dependencies. */
function setup({ packageManager, folder, installFolder }: DetectedApp): string {
  const { name, ciInstall } = packageManager;
  const tool = {
    npm: '',
    yarn: '- run: corepack enable\n',
    pnpm: '- run: corepack enable\n',
    bun: '- uses: oven-sh/setup-bun@v2\n',
  }[name];
  // A step runs in the app's folder, and the lockfile can be above it.
  const elsewhere =
    installFolder === ''
      ? ''
      : `\n  working-directory: ${path.posix.join(folder, installFolder).replace(/\/$/, '')}`;
  return `- uses: actions/checkout@v7
  with:
    fetch-depth: 0 # targus needs the history to find what to compare with
- uses: actions/setup-node@v7
  with:
    node-version: 22
${tool}- run: ${ciInstall}${elsewhere}`;
}

/**
 * The native part of a bare app and of the packages beside it, as git's patterns. Too much rather than
 * too little: an app that is built again costs minutes, an old one a wrong picture. The GitHub Action
 * (scripts/native-key.sh) and the CircleCI guide have the same list.
 */
export const nativeFiles: readonly string[] = [
  ':(top,glob)**/ios/**',
  ':(top,glob)**/cpp/**',
  ':(top)*.podspec',
  ':(top,glob)**/patches/**',
  ':(top)*react-native.config.*',
  ':(top)*package.json',
];

/** The key of the cached native app: it is built again only when native code changed. */
function nativeKey({ isExpo, packageManager }: DetectedApp): string {
  const files = [...nativeFiles, `:(top)*${packageManager.lockfile}`].map((file) => `'${file}'`);
  const hash = isExpo
    ? `npx @expo/fingerprint fingerprint:generate --platform ios | node -p 'JSON.parse(fs.readFileSync(0, "utf8")).hash'`
    : `git ls-files --stage -- ${files.join(' ')} | git hash-object --stdin`;
  return `- name: Fingerprint the native app
  id: native
  run: |
    hash=$(${hash})
    script=$(git hash-object ${buildScriptPath})
    echo "key=$(xcodebuild -version | awk 'NR==2 {print $3}')-$hash-$script" >> "$GITHUB_OUTPUT"`;
}

function publishStep({ targus }: DetectedApp, platform: 'ios' | 'web'): string {
  return `- name: Capture and publish
  env:
    TARGUS_TOKEN: \${{ secrets.TARGUS_TOKEN }}
  run: ${targus} run --platform ${platform} --out visual/${platform}`;
}

function uploadStep({ folder }: DetectedApp, platform: 'ios' | 'web'): string {
  return `- name: Keep the images
  if: always()
  uses: actions/upload-artifact@v7
  with:
    name: targus-${platform}
    path: ${path.posix.join(folder, 'visual', platform)}
    if-no-files-found: ignore
    retention-days: 7`;
}

/** The head of a job. Pull requests from forks get no secrets, so the job cannot run for them. */
function job(app: DetectedApp, name: string, runsOn: string): string {
  const folder =
    app.folder === ''
      ? ''
      : `    defaults:\n      run:\n        working-directory: ${app.folder}\n`;
  return `  ${name}:
    if: github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository
    ${runsOn}
    timeout-minutes: 45
${folder}    steps:
`;
}

function iosJob(app: DetectedApp, appPath: string): string {
  const cached = path.posix.join(app.folder, appPath);
  const cache = (action: string, id: string) => `  uses: actions/cache/${action}@v6
${id}  with:
    path: ${cached}
    key: targus-ios-\${{ steps.native.outputs.key }}`;
  const onMiss = "  if: steps.app.outputs.cache-hit != 'true'\n";
  return `${job(app, 'ios', 'runs-on: macos-26 # its Xcode has to be one that builds the app')}${steps(
    setup(app),
    nativeKey(app),
    `- name: Restore the simulator app\n${cache('restore', '  id: app\n')}`,
    `- name: Build the simulator app when native code changed\n${onMiss}  run: bash ${buildScriptPath}`,
    `- name: Save the simulator app\n${onMiss}${cache('save', '')}`,
    `- name: Put the current JavaScript into the app\n  run: bash ${bundleScriptPath}`,
    `${publishStep(app, 'ios')} --connect-timeout 120000`,
    uploadStep(app, 'ios'),
  )}\n`;
}

function webJob(app: DetectedApp, build: string): string {
  return `${job(app, 'web', 'runs-on: ubuntu-24.04')}${steps(
    setup(app),
    '- run: npx playwright-core install --with-deps chromium',
    `- run: ${build}`,
    publishStep(app, 'web'),
    uploadStep(app, 'web'),
  )}\n`;
}

/** The workflow that captures every pull request, and the default branch for its baselines. */
export function githubWorkflow(app: DetectedApp, appPath: string): string {
  const jobs = [
    ...(app.onDevice === null ? [] : [iosJob(app, appPath)]),
    ...(app.web === null ? [] : [webJob(app, app.web.buildCommand)]),
  ];
  return `name: targus

on:
  push:
    branches: [${JSON.stringify(app.defaultBranch.name)}]
  pull_request:

# A newer push to a pull request replaces its run. A build of ${app.defaultBranch.name} always finishes: later
# pull requests are compared with it.
concurrency:
  group: targus-\${{ github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}

permissions:
  contents: read

env:
  TARGUS_API_URL: \${{ vars.TARGUS_API_URL }}

jobs:
${jobs.join('\n')}`;
}
