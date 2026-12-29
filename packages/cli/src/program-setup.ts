import type { Command } from 'commander';

import type { DoctorCommandOptions } from './commands/doctor.ts';
import type { InitCommandOptions } from './commands/init.ts';
import type { CliConfig, ConfigOverrides } from './config.ts';
import { addApiFlag, addConfigFlags } from './program-flags.ts';
import type { CapturePlatformName, ProjectConfig } from './project-config.ts';

// `targus init` and `targus doctor`: the commands of a first run.

type Report = <T>(action: (options: T) => Promise<unknown>) => (options: T) => Promise<void>;

export function addInitCommand(
  program: Command,
  report: Report,
  init: (options: InitCommandOptions) => Promise<unknown>,
): void {
  program
    .command('init')
    .description('Set up this app for targus: shows what it will change, and asks first.')
    .option('-y, --yes', 'make the changes without asking')
    .action(report(init));
}

interface DoctorFlags {
  readonly platform?: readonly CapturePlatformName[];
  readonly config?: string;
  readonly apiUrl?: string;
}

export interface DoctorCommandWiring {
  readonly loadConfig: (overrides: ConfigOverrides) => CliConfig;
  readonly loadProjectConfig: (file: string | undefined) => Promise<ProjectConfig | null>;
  readonly setExitCode: (code: number) => void;
}

export function addDoctorCommand(
  program: Command,
  report: Report,
  doctor: (options: DoctorCommandOptions) => Promise<number>,
  { loadConfig, loadProjectConfig, setExitCode }: DoctorCommandWiring,
): void {
  const command = program
    .command('doctor')
    .description('Check everything a build needs, with one fix for each problem.');
  addConfigFlags(addApiFlag(command)).action(
    report(async ({ platform, config, apiUrl }: DoctorFlags) => {
      const code = await doctor({
        ...(platform === undefined ? {} : { platforms: platform }),
        loadProjectConfig: () => loadProjectConfig(config),
        loadConfig: () => loadConfig({ apiUrl }),
      });
      setExitCode(code);
    }),
  );
}
