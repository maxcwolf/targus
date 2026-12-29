import { describe, expect, it } from 'vitest';

import type { DoctorCommandOptions } from './commands/doctor.ts';
import type { InitCommandOptions } from './commands/init.ts';
import { loadConfig } from './config.ts';
import { createProgram } from './program.ts';

/** Parse `args` with an init and a doctor that only note their options; doctor finds a problem. */
async function parse(...args: string[]) {
  const inits: InitCommandOptions[] = [];
  const doctors: DoctorCommandOptions[] = [];
  const exits: number[] = [];
  const program = createProgram({
    loadConfig: (overrides) => loadConfig({ TARGUS_API_URL: 'https://env.example' }, overrides),
    loadProjectConfig: (file) => Promise.reject(new Error(`asked for ${file ?? 'the default'}`)),
    setExitCode: (code) => exits.push(code),
    runners: {
      init: (options) => Promise.resolve(inits.push(options)),
      doctor: (options) => {
        doctors.push(options);
        return Promise.resolve(1);
      },
    },
  });
  await program.parseAsync(args, { from: 'user' });
  return { init: inits[0], doctor: doctors[0], exits };
}

describe('targus init', () => {
  it('asks, unless --yes', async () => {
    expect((await parse('init')).init).toEqual({});
    expect((await parse('init', '-y')).init).toEqual({ yes: true });
  });
});

describe('targus doctor', () => {
  it('ends with the exit code of the checks', async () => {
    expect((await parse('doctor')).exits).toEqual([1]);
  });

  it('hands on its flags, and reads the configs only when it is asked to', async () => {
    const flags = ['--platform', 'web', '--config', 'my.json', '--api-url', 'https://flag.example'];
    const { doctor } = await parse('doctor', ...flags);

    expect(doctor?.platforms).toEqual(['web']);
    expect(doctor?.loadConfig().apiUrl).toBe('https://flag.example');
    await expect(doctor?.loadProjectConfig()).rejects.toThrow('asked for my.json');
    expect((await parse('doctor')).doctor?.loadConfig().apiUrl).toBe('https://env.example');
  });
});
