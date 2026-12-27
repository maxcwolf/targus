import { createInterface } from 'node:readline/promises';

import { TargusError } from '@targus/core';

import { execFileBuffer, type Exec } from '../adapters/exec.adapter.ts';
import { detectApp, type DetectedApp } from '../setup/detect-app.ts';
import { describeApp, describePlan, nextSteps } from '../setup/describe-setup.ts';
import { planSetup } from '../setup/plan-setup.ts';
import { writeChanges } from '../setup/write-changes.ts';
import { cliVersion } from '../version.ts';

export interface InitCommandOptions {
  /** `--yes`: write without asking. */
  readonly yes?: boolean;
}

export interface InitCommandDeps {
  readonly cwd: string;
  readonly exec: Exec;
  readonly log: (line: string) => void;
  /** Ask a yes or no question; null when nobody can answer it. */
  readonly confirm: (question: string) => Promise<boolean | null>;
  readonly version: string;
}

/** Ask on the terminal. A script or a CI job has none, and is told to pass `--yes`. */
async function confirmOnTerminal(question: string): Promise<boolean | null> {
  if (!process.stdin.isTTY) return null;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    // Ctrl-D closes the terminal without an answer, which is a no.
    const closed = new Promise<string>((resolve) => {
      terminal.once('close', () => {
        resolve('');
      });
    });
    const answer = await Promise.race([terminal.question(`${question} [y/N] `), closed]);
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    terminal.close();
  }
}

const defaultInitDeps = (): InitCommandDeps => ({
  cwd: process.cwd(),
  exec: execFileBuffer,
  log: (line) => {
    process.stdout.write(`${line}\n`);
  },
  confirm: confirmOnTerminal,
  version: cliVersion,
});

/** Downloading packages, and a browser, can take a while on a slow network. */
const installTimeoutMs = 15 * 60_000;

/** Add the packages, before any file refers to them. */
async function installPackages(
  { packageManager }: DetectedApp,
  packages: readonly string[],
  { exec, log }: InitCommandDeps,
): Promise<void> {
  const run = async (file: string, args: readonly string[]): Promise<void> => {
    const command = [file, ...args].join(' ');
    log(`running ${command}`);
    await exec(file, args, { timeoutMs: installTimeoutMs }).catch((error: unknown) => {
      const message = `\`${command}\` failed, and no file was written: run it yourself to see why, then run init again`;
      throw new TargusError('internal', message, { cause: error });
    });
  };
  await run(packageManager.name, [...packageManager.add, ...packages]);
  if (packages.includes('playwright-core')) {
    await run('npx', ['playwright-core', 'install', 'chromium']);
  }
}

/**
 * `targus init`: look at the app, show every change the setup takes, and make them after a yes.
 * A file that is there already is never replaced, and running it again changes nothing.
 */
export async function runInit(
  options: InitCommandOptions,
  deps: InitCommandDeps = defaultInitDeps(),
): Promise<void> {
  const print = (lines: readonly string[]): void => {
    for (const line of lines) deps.log(line);
  };
  const app = await detectApp(deps.cwd, deps.exec);
  print([...describeApp(app), '']);
  const plan = await planSetup(app, deps.exec, deps.version);
  print([...describePlan(plan, app), '']);
  if (plan.install.length + plan.changes.length > 0) {
    const agreed = options.yes === true || (await deps.confirm('Do this?'));
    if (agreed === null) {
      const message =
        'nothing was changed: there is no terminal to ask on, so pass --yes to do this';
      throw new TargusError('bad_request', message);
    }
    if (!agreed) {
      deps.log('Nothing was changed.');
      return;
    }
    if (plan.install.length > 0) await installPackages(app, plan.install, deps);
    await writeChanges(app.root, plan.changes);
    print(['Done.', '']);
  }
  print(nextSteps(app, plan, deps.version));
}
