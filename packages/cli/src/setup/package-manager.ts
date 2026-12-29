import path from 'node:path';

import { foldersUpTo, readPackageJson, readText } from './app-files.ts';

/** How to do with a package manager what the setup and its texts need. */
export interface PackageManager {
  readonly name: 'yarn' | 'npm' | 'pnpm' | 'bun';
  /** The arguments that add dev dependencies, each at the exact version it names. */
  readonly add: readonly string[];
  /** Runs a script of package.json. */
  readonly run: string;
  /** Runs a binary of an installed package. */
  readonly exec: string;
  /** Installs exactly what the lockfile says, in CI. */
  readonly ciInstall: string;
  readonly lockfile: string;
}

const yarn: PackageManager = {
  name: 'yarn',
  add: ['add', '-D', '-E'],
  run: 'yarn',
  exec: 'yarn',
  ciInstall: 'yarn install --immutable',
  lockfile: 'yarn.lock',
};
const yarnClassic: PackageManager = { ...yarn, ciInstall: 'yarn install --frozen-lockfile' };
const npm: PackageManager = {
  name: 'npm',
  add: ['install', '-D', '-E'],
  run: 'npm run',
  exec: 'npx',
  ciInstall: 'npm ci',
  lockfile: 'package-lock.json',
};
const pnpm: PackageManager = {
  name: 'pnpm',
  add: ['add', '-D', '-E'],
  run: 'pnpm',
  exec: 'pnpm',
  ciInstall: 'pnpm install --frozen-lockfile',
  lockfile: 'pnpm-lock.yaml',
};
const bun: PackageManager = {
  name: 'bun',
  add: ['add', '-d', '-E'],
  run: 'bun run',
  exec: 'bun run',
  ciInstall: 'bun install --frozen-lockfile',
  lockfile: 'bun.lock',
};

/** The package manager that wrote a lockfile in `dir`. */
async function byLockfile(dir: string): Promise<PackageManager | null> {
  const yarnLock = await readText(path.join(dir, yarn.lockfile));
  // Only Yarn 2 and later write this key.
  if (yarnLock !== null) return yarnLock.includes('__metadata:') ? yarn : yarnClassic;
  for (const manager of [pnpm, bun, npm]) {
    if ((await readText(path.join(dir, manager.lockfile))) !== null) return manager;
  }
  return (await readText(path.join(dir, 'bun.lockb'))) === null
    ? null
    : { ...bun, lockfile: 'bun.lockb' };
}

/** `yarn@4.12.0`, as `packageManager` in package.json has it. */
function byField(field: string | undefined): PackageManager | null {
  const [name, version = ''] = (field ?? '').split('@');
  if (name === 'yarn') return version.startsWith('1.') ? yarnClassic : yarn;
  return [npm, pnpm, bun].find((manager) => manager.name === name) ?? null;
}

/** The package manager of an app, and the folder it installs in: the one with the lockfile. */
export interface Installer {
  readonly manager: PackageManager;
  /** Relative to the app's folder; '' when the app has the lockfile itself. */
  readonly folder: string;
}

/** The nearest of `folders` with the lockfile of `manager`, else `fallback`. */
async function lockfileDir(
  folders: readonly string[],
  { lockfile }: PackageManager,
  fallback: string,
): Promise<string> {
  for (const dir of folders) {
    if ((await readText(path.join(dir, lockfile))) !== null) return dir;
  }
  return fallback;
}

/** The package manager of the app: what package.json names, else whose lockfile is nearest. */
export async function detectPackageManager(root: string, top: string): Promise<Installer> {
  const folders = foldersUpTo(root, top);
  const at = (dir: string): string => path.relative(root, dir).split(path.sep).join('/');
  for (const dir of folders) {
    const named = byField((await readPackageJson(dir))?.packageManager);
    if (named !== null)
      return { manager: named, folder: at(await lockfileDir(folders, named, dir)) };
  }
  for (const dir of folders) {
    const manager = await byLockfile(dir);
    if (manager !== null) return { manager, folder: at(dir) };
  }
  return { manager: npm, folder: '' };
}
