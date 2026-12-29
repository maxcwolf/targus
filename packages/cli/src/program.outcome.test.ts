import { CommanderError } from 'commander';
import { describe, expect, it } from 'vitest';

import type { PublishCommandOptions } from './commands/publish.ts';
import type { RunCommandOptions } from './commands/run.ts';
import type { SkipCommandOptions } from './commands/skip.ts';
import { loadConfig } from './config.ts';
import { createProgram } from './program.ts';

/** Parse `args` with runners that do nothing; a run ends with `exitCode`. */
async function parse(args: string[], exitCode = 0) {
  let output = '';
  const runs: RunCommandOptions[] = [];
  const skips: SkipCommandOptions[] = [];
  const publishes: PublishCommandOptions[] = [];
  const exits: number[] = [];
  const program = createProgram({
    loadConfig: (overrides) => loadConfig({ TARGUS_TOKEN: 't' }, overrides),
    debug: false,
    setExitCode: (code) => exits.push(code),
    runners: {
      run: (options) => {
        runs.push(options);
        return Promise.resolve({ builds: [], exitCode });
      },
      skip: (options) => Promise.resolve(skips.push(options)),
      publish: (options) => Promise.resolve(publishes.push(options)),
    },
  });
  const sink = { writeOut: (t: string) => (output += t), writeErr: (t: string) => (output += t) };
  for (const command of [program, ...program.commands]) {
    command.exitOverride().configureOutput(sink);
  }
  const error = await program.parseAsync(args, { from: 'user' }).then(
    () => undefined,
    (caught: unknown) => {
      if (caught instanceof CommanderError) return caught;
      throw caught;
    },
  );
  return { output, error, runs, skips, publishes, exits };
}

describe('targus run and its outcome', () => {
  it('ends with the exit code of the run', async () => {
    expect((await parse(['run'], 1)).exits).toEqual([1]);
    expect((await parse(['run'], 0)).exits).toEqual([0]);
  });

  it('sets the exit code of the process by default', async () => {
    const before = process.exitCode;
    const program = createProgram({
      loadConfig: () => loadConfig({ TARGUS_TOKEN: 't' }),
      runners: { run: () => Promise.resolve({ builds: [], exitCode: 1 }) },
    });
    try {
      await program.parseAsync(['run'], { from: 'user' });
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = before;
    }
  });

  it('parses the flags that decide it and the reports', async () => {
    const { runs } = await parse([
      ...['run', '--exit-code-on-changes', '--exit-zero', '--auto-accept-changes', 'main'],
      ...['--json', 'out.json', '--junit-report', 'out.xml'],
    ]);

    expect(runs[0]).toMatchObject({
      ...{ exitCodeOnChanges: true, exitZero: true, autoAcceptChanges: 'main' },
      ...{ json: 'out.json', junitReport: 'out.xml' },
    });
    const everywhere = await parse(['run', '--auto-accept-changes']);
    expect(everywhere.runs[0]?.autoAcceptChanges).toBe(true);
  });
});

describe('targus flags that are wrong', () => {
  it('says what a port or a platform may be', async () => {
    const port = await parse(['run', '--port', '99999']);
    const platform = await parse(['run', '--platform', 'both']);

    expect(port.output).toContain('expected a port from 0 to 65535');
    expect(platform.error?.code).toBe('commander.invalidArgument');
    expect(platform.output).toContain(
      '--platform takes ios, android, web or a comma-separated list',
    );
    expect([...port.runs, ...platform.runs]).toEqual([]);
  });
});

describe('targus skip', () => {
  it('takes the platforms, the target and the commit of the checks', async () => {
    const sha = 'f'.repeat(40);
    const { skips } = await parse([
      ...['skip', '--platform', 'ios,web', '--target', 'ipad', '--sha', sha],
      ...['--api-url', 'https://targus.example', '--config', 'c.json'],
    ]);

    expect(skips).toEqual([
      {
        ...{ platforms: ['ios', 'web'], target: 'ipad', sha, config: 'c.json' },
        apiUrl: 'https://targus.example',
      },
    ]);
    expect((await parse(['skip'])).skips).toEqual([{ apiUrl: 'http://localhost:8787' }]);
  });
});

describe('targus publish', () => {
  it('takes the Storybook and what it is of', async () => {
    const sha = 'f'.repeat(40);
    const { publishes } = await parse([
      ...['publish', '--storybook', 'storybook-static', '--branch', 'x', '--pr', '7'],
      ...['--sha', sha, '--api-url', 'https://targus.example', '--config', 'c.json'],
    ]);

    expect(publishes).toEqual([
      {
        ...{ storybook: 'storybook-static', branch: 'x', pr: 7, sha, config: 'c.json' },
        apiUrl: 'https://targus.example',
      },
    ]);
    expect((await parse(['publish'])).publishes).toEqual([{ apiUrl: 'http://localhost:8787' }]);
  });

  it('is also something a run can do', async () => {
    const { runs } = await parse(['run', '--publish-storybook', 'storybook-static']);

    expect(runs[0]?.publishStorybook).toBe('storybook-static');
  });
});
