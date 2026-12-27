import { readdir } from 'node:fs/promises';
import path from 'node:path';

import { TargusError } from '@targus/core';

import type { Exec } from '../adapters/exec.adapter.ts';
import {
  firstFile,
  readPackageJson,
  readText,
  sourceNames,
  type AppFile,
  type PackageJson,
} from './app-files.ts';
import {
  findOnDeviceStorybook,
  findWebStorybook,
  type FoundStorybook,
  type FoundWebStorybook,
} from './detect-storybook.ts';
import { findOpening, type StorybookOpening } from './opening.ts';
import { detectPackageManager, type PackageManager } from './package-manager.ts';

/** The CI services init writes a workflow for, or knows by name only. */
export type CiProvider = 'GitHub Actions' | 'CircleCI' | 'EAS Workflows' | 'another CI service';

export interface DefaultBranch {
  readonly name: string;
  /** Nothing says that it is this one. */
  readonly isGuess: boolean;
}

/** What `targus init` and `targus doctor` find out about an app before they do anything. */
export interface DetectedApp {
  /** The app's own folder, where the command runs. */
  readonly root: string;
  /** The top of the git checkout; the app's folder without one. */
  readonly repoRoot: string;
  /** The app's folder in the repository: '' at the top. */
  readonly folder: string;
  readonly isExpo: boolean;
  readonly packageJson: PackageJson;
  readonly packageManager: PackageManager;
  /** Where the packages are installed, from the app's folder: '' for that folder itself. */
  readonly installFolder: string;
  /** What to type before a targus command, e.g. `yarn targus`. */
  readonly targus: string;
  readonly onDevice: FoundStorybook | null;
  readonly web: FoundWebStorybook | null;
  readonly ci: CiProvider;
  readonly defaultBranch: DefaultBranch;
  readonly metro: AppFile | null;
  /** What makes the app open its Storybook when it starts. */
  readonly opening: StorybookOpening;
}

/** The first line git answers in `dir`, or null when it fails. */
export async function askGit(
  exec: Exec,
  dir: string,
  args: readonly string[],
): Promise<string | null> {
  try {
    const { stdout } = await exec('git', ['-C', dir, ...args], { timeoutMs: 30_000 });
    return stdout.toString('utf8').split('\n')[0]?.trim() ?? null;
  } catch {
    return null;
  }
}

/** Every line git answers in `dir`; none when it fails. */
export async function gitLines(
  exec: Exec,
  dir: string,
  args: readonly string[],
): Promise<string[]> {
  try {
    // Without a prompt: a repository that needs a password is one that git cannot ask.
    const options = { env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 15_000 };
    const { stdout } = await exec('git', ['-C', dir, ...args], options);
    const lines = stdout.toString('utf8').split('\n');
    return lines.filter((line) => line !== '');
  } catch {
    return [];
  }
}

const otherCiFiles = [
  '.gitlab-ci.yml',
  'bitrise.yml',
  'codemagic.yaml',
  '.buildkite/pipeline.yml',
  'azure-pipelines.yml',
  'Jenkinsfile',
];

async function hasWorkflows(dir: string): Promise<boolean> {
  const files = await readdir(dir).catch(() => []);
  return files.some((file) => /\.ya?ml$/.test(file));
}

/** GitHub Actions unless another service is set up: every targus project is on GitHub. */
async function detectCi(repoRoot: string, root: string): Promise<CiProvider> {
  if (await hasWorkflows(path.join(repoRoot, '.github/workflows'))) return 'GitHub Actions';
  if ((await readText(path.join(repoRoot, '.circleci/config.yml'))) !== null) return 'CircleCI';
  // EAS looks for them beside the app's eas.json, not at the top of the repository.
  if (await hasWorkflows(path.join(root, '.eas/workflows'))) return 'EAS Workflows';
  const other = await firstFile(repoRoot, otherCiFiles);
  return other === null ? 'GitHub Actions' : 'another CI service';
}

/** The folders of the repository that hold a Storybook, for someone who is in another one. */
async function otherStorybooks(exec: Exec, root: string): Promise<string[]> {
  const patterns = ['*.rnstorybook/main.*', '*.storybook/main.*'];
  const files = await gitLines(exec, root, ['ls-files', '--', ...patterns]);
  return [...new Set(files.map((file) => path.dirname(path.dirname(file))))];
}

async function noStorybook(exec: Exec, root: string): Promise<TargusError> {
  const folders = await otherStorybooks(exec, root);
  const next =
    folders.length === 0
      ? 'add one with `npm create storybook@latest`, then run this again'
      : `run this in ${folders.map((folder) => `\`${folder}\``).join(' or ')}, which has one`;
  return new TargusError('bad_request', `no Storybook in ${root}: ${next}`);
}

/** How a targus command is typed: npx does not run a script, which a checkout install has. */
function targusCommand(app: PackageJson, manager: PackageManager): string {
  const isScript = app.scripts.targus !== undefined;
  return isScript && manager.name === 'npm' ? 'npm run targus --' : `${manager.exec} targus`;
}

/**
 * The repository's default branch: what `git clone` wrote down, else what origin says, which a
 * checkout made with `git init` has to be asked for. A guess when neither knows.
 */
async function defaultBranchOf(exec: Exec, dir: string): Promise<DefaultBranch> {
  const cloned = await askGit(exec, dir, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  if (cloned !== null) return { name: cloned.replace(/^origin\//, ''), isGuess: false };
  const asked = await gitLines(exec, dir, ['ls-remote', '--symref', 'origin', 'HEAD']);
  const told = /^ref: refs\/heads\/(\S+)/.exec(asked[0] ?? '')?.[1];
  if (told !== undefined) return { name: told, isGuess: false };
  const local = await gitLines(exec, dir, ['branch', '--format=%(refname:short)']);
  const usual = ['main', 'master'].find((name) => local.includes(name));
  return { name: usual ?? 'main', isGuess: true };
}

/** Look at the app in `cwd`; an error that says what to do when there is nothing to capture. */
export async function detectApp(cwd: string, exec: Exec): Promise<DetectedApp> {
  const packageJson = await readPackageJson(cwd);
  if (packageJson === null) {
    throw new TargusError(
      'bad_request',
      `no package.json in ${cwd} that can be read: run this in your app's folder`,
    );
  }
  const repoRoot = (await askGit(exec, cwd, ['rev-parse', '--show-toplevel'])) ?? cwd;
  // Git's own answer: the two paths may differ by a symbolic link.
  const folder = (await askGit(exec, cwd, ['rev-parse', '--show-prefix'])) ?? '';
  const { manager, folder: installFolder } = await detectPackageManager(cwd, repoRoot);
  const onDevice = await findOnDeviceStorybook(cwd, packageJson);
  const web = await findWebStorybook(cwd, packageJson, manager);
  if (onDevice === null && web === null) throw await noStorybook(exec, cwd);
  const metro = await firstFile(cwd, sourceNames('', 'metro.config'));
  const configDir = onDevice?.configDir ?? '.rnstorybook';
  return {
    root: cwd,
    repoRoot,
    folder: folder.replace(/\/$/, ''),
    // Its own package.json only: in a monorepo another app's Expo can be found from here.
    isExpo: 'expo' in packageJson.dependencies || 'expo' in packageJson.devDependencies,
    packageJson,
    packageManager: manager,
    installFolder,
    targus: targusCommand(packageJson, manager),
    onDevice,
    web,
    ci: await detectCi(repoRoot, cwd),
    defaultBranch: await defaultBranchOf(exec, cwd),
    metro,
    opening: await findOpening({ root: cwd, app: packageJson, metro, configDir }),
  };
}
