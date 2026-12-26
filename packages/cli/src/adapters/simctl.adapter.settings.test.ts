import { describe, expect, it } from 'vitest';

import { ExecError, type Exec } from './exec.adapter.ts';
import { SimctlDriver, simctlTimeoutsMs } from './simctl.adapter.ts';

const udid = 'SIM-UDID';
const accessibility = 'com.apple.Accessibility';

/**
 * A simulator that keeps its settings: `simctl ui` and `defaults` read and write `values`. A
 * command that contains a text in `failing` fails.
 */
function fakeSimulator(values: Record<string, string>) {
  const commands: string[] = [];
  const failing = new Set<string>();
  const defaults = (verb: string, key: string, value: string | undefined): string => {
    if (verb === 'read') {
      const current = values[key];
      if (current === undefined) throw new ExecError('no such key', 'does not exist');
      return current;
    }
    if (verb === 'delete') Reflect.deleteProperty(values, key);
    else values[key] = value === 'true' ? '1' : '0';
    return '';
  };
  const answer = (args: readonly string[]): string => {
    const [, command, , option = '', verb, , key = ''] = args;
    if (command === 'ui') {
      if (verb === undefined) return `${values[option] ?? ''}\n`;
      values[option] = verb;
    }
    if (command === 'status_bar') values.statusBar = option;
    return command === 'spawn' ? defaults(verb ?? '', key, args.at(-1)) : '';
  };
  const exec: Exec = (_file, args) => {
    const command = args.slice(1).join(' ');
    commands.push(command);
    if ([...failing].some((text) => command.includes(text))) {
      return Promise.reject(new ExecError(`${command} failed`, 'nope'));
    }
    return new Promise((resolve) => {
      resolve({ stdout: Buffer.from(answer(args)), stderr: '' });
    });
  };
  const warnings: string[] = [];
  const driver = new SimctlDriver({ udid, exec, warn: (line) => warnings.push(line) });
  return { driver, exec, values, commands, failing, warnings };
}

const statusBar = { time: '9:41', batteryLevel: 100, cellularBars: 4 };

describe('SimctlDriver settings', () => {
  it('reads a setting once, before it changes it', async () => {
    const { driver, commands } = fakeSimulator({ content_size: 'large' });

    await driver.setContentSize('ax5');
    await driver.setContentSize('l');
    await driver.setAppearance('dark');

    expect(commands).toEqual([
      `ui ${udid} content_size`,
      `ui ${udid} content_size accessibility-extra-extra-extra-large`,
      `ui ${udid} content_size large`,
      `ui ${udid} appearance`,
      `ui ${udid} appearance dark`,
    ]);
  });

  it('turns reduced motion on, and the blinking cursor and the keyboard introduction off', async () => {
    const { driver, values } = fakeSimulator({});

    await driver.reduceMotion();

    expect(values).toEqual({
      ReduceMotionEnabled: '1',
      PrefersNonBlinkingCursorIndicator: '1',
      DidShowContinuousPathIntroduction: '1',
    });
  });

  it('gives the settings a timeout, like every simctl call', async () => {
    const timeouts: (number | undefined)[] = [];
    const exec: Exec = (_file, _args, options) => {
      timeouts.push(options?.timeoutMs);
      return Promise.resolve({ stdout: Buffer.alloc(0), stderr: '' });
    };
    await new SimctlDriver({ udid, exec }).setAppearance('dark');

    expect(timeouts).toEqual([simctlTimeoutsMs.ui, simctlTimeoutsMs.ui]);
  });
});

async function changeAll(driver: SimctlDriver): Promise<void> {
  await driver.setAppearance('light');
  await driver.setContentSize('ax5');
  await driver.reduceMotion();
  await driver.setStatusBar(statusBar);
}

describe('SimctlDriver restore', () => {
  it('puts back what each setting was, and stops the app', async () => {
    const before = {
      appearance: 'dark',
      content_size: 'extra-large',
      ReduceMotionEnabled: '0',
      DidShowContinuousPathIntroduction: '1',
    };
    const { driver, values, commands, warnings } = fakeSimulator({ ...before });
    await changeAll(driver);
    await driver.launch('co.example', {});
    commands.length = 0;

    await driver.restore();

    expect(values).toEqual({ ...before, statusBar: 'clear' });
    expect(commands).toContain(`terminate ${udid} co.example`);
    expect(commands).toContain(
      `spawn ${udid} defaults delete ${accessibility} PrefersNonBlinkingCursorIndicator`,
    );
    expect(warnings).toEqual([]);
  });

  it('touches nothing it did not change, or could not read', async () => {
    const untouched = fakeSimulator({ appearance: 'dark' });
    await untouched.driver.restore();
    expect(untouched.commands).toEqual([]);

    const unreadable = fakeSimulator({ appearance: 'unsupported' });
    await unreadable.driver.setAppearance('light');
    await unreadable.driver.restore();
    expect(unreadable.values.appearance).toBe('light');
  });
});

describe('SimctlDriver restore, when something is in the way', () => {
  it('goes on when a step fails, and says which', async () => {
    const { driver, values, failing, warnings } = fakeSimulator({ appearance: 'dark' });
    await changeAll(driver);
    await driver.launch('co.example', {});
    failing.add('status_bar').add('terminate');

    await driver.restore();

    expect(values.appearance).toBe('dark');
    expect(warnings).toEqual([`warning: could not put back on simulator ${udid}: status bar`]);
  });

  it('waits for a change that is being made, and refuses one that comes after', async () => {
    const { driver, values } = fakeSimulator({ content_size: 'large' });

    const late = driver.setContentSize('ax5');
    await driver.restore();
    await late;

    expect(values.content_size).toBe('large');
    await expect(driver.setContentSize('ax5')).rejects.toThrow('the capture has ended');
    await expect(driver.launch('co.example', {})).rejects.toThrow('the capture has ended');
    expect(values.content_size).toBe('large');
  });
});
