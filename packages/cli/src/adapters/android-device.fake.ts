import { AdbDriver } from './adb.adapter.ts';
import { Adb } from './adb.ts';
import { runScript, type RunCommand, type ShellResult } from './android-shell.fake.ts';
import { ExecError, type Exec } from './exec.adapter.ts';

/** What a device is set to: `global window_animation_scale`, `night`, `prop ro.build.version.sdk`. */
export type AndroidState = Readonly<Record<string, string>>;

/** A device that has changed nothing yet. */
export const untouched: AndroidState = {
  night: 'auto',
  zone: 'Europe/Oslo',
  density: 'Physical density: 420',
  'global window_animation_scale': '1',
  'global stay_on_while_plugged_in': '0',
  'secure navigation_mode': '2',
  'system accelerometer_rotation': '1',
  'system font_scale': '1.15',
  'prop sys.boot_completed': '1',
  'prop ro.build.version.sdk': '36',
  'prop ro.build.version.release': '16',
  'prop ro.product.cpu.abi': 'x86_64',
  'prop ro.product.model': 'sdk_gphone64_x86_64',
};

/** What an `adb` call that is not for the shell comes to: what it prints, or its error. */
type Answer = string | Buffer | ExecError;

const said = (out = ''): ShellResult => ({ status: 0, out: out === '' ? '' : `${out}\n`, err: '' });

/** Test-only: an Android device behind `adb`, that keeps what it is set to. */
export class FakeAndroid {
  /** Every `adb` call but those that look for the program itself, without `-s <serial>`. */
  readonly calls: string[][] = [];
  /** Every command its shell has run, each part of a script on its own. */
  readonly commands: string[] = [];
  /** A shell command with this text in it fails. */
  fail = '';
  /** A shell command with this text in it answers 0 and changes nothing. */
  ignore = '';
  /** `am start` starts nothing and ends with this: 0 up to Android 15, and 1 from 16 on. */
  stuckWith: number | null = null;
  /** The app ends while it starts, before anything could have asked for its process. */
  crashesAtStart = false;
  /** What the app's launcher shows of it; `.MainActivity` alone in most apps. */
  launchers = ['.MainActivity'];
  /** `adb` ends when a shell command with this text in it runs, and its shell is told to as well. */
  hangUpAt = '';
  /** Answers by the start of an `adb` command, such as `exec-out` or `devices`. */
  readonly answers = new Map<string, Answer>();
  private readonly values: Map<string, string>;
  /** The signals that the script which runs now ignores, and whether one has ended it. */
  private trapped: readonly string[] = [];
  private isHungUp = false;

  constructor(state: AndroidState = untouched) {
    this.values = new Map(Object.entries(state));
  }

  /** Whatever the device is set to now. */
  get state(): AndroidState {
    return Object.fromEntries(this.values);
  }

  set(name: string, value: string): void {
    this.values.set(name, value);
  }

  forget(name: string): void {
    this.values.delete(name);
  }

  readonly exec: Exec = (_file, args) => {
    if (args[0] === 'version') return Promise.resolve({ stdout: Buffer.from('1.0'), stderr: '' });
    const own = args[0] === '-s' ? args.slice(2) : [...args];
    this.calls.push(own);
    if (own[0] === 'shell') return this.shell(own[1] ?? '');
    const text = own.join(' ');
    const found = [...this.answers].find(([start]) => text.startsWith(start))?.[1] ?? '';
    if (found instanceof ExecError) return Promise.reject(found);
    return Promise.resolve({ stdout: Buffer.from(found), stderr: '' });
  };

  private shell(script: string): ReturnType<Exec> {
    this.trapped = [];
    this.isHungUp = false;
    const { status, out, err } = runScript(script, this.run);
    if (status === 0) return Promise.resolve({ stdout: Buffer.from(out), stderr: err });
    const cause = Object.assign(new Error('failed'), { code: status });
    return Promise.reject(new ExecError(`adb: ${script}`, err, { cause }));
  }

  private readonly run: RunCommand = (words) => {
    const command = words.join(' ');
    if (this.isEndedBy(command)) return { status: 129, out: '', err: '' };
    if (words[0] === 'echo') return said(words.slice(1).join(' '));
    this.commands.push(command);
    if (this.fail !== '' && command.includes(this.fail)) {
      return { status: 255, out: '', err: `failed: ${command}\n` };
    }
    if (this.ignore !== '' && command.includes(this.ignore)) return said();
    const [program = '', ...args] = words;
    const known = this.programs[program];
    if (known === undefined) return { status: 127, out: '', err: `${program}: not found` };
    return known(args);
  };

  /** Whether the shell is gone. It goes with the command after `hangUpAt`, unless it ignores that. */
  private isEndedBy(command: string): boolean {
    if (this.isHungUp) return true;
    if (this.hangUpAt !== '' && command.includes(this.hangUpAt)) {
      this.isHungUp = !['HUP', 'PIPE'].every((signal) => this.trapped.includes(signal));
    }
    return false;
  }

  private readonly programs: Readonly<Record<string, RunCommand>> = {
    settings: ([verb, namespace, key, value = '']) => {
      const name = `${namespace} ${key}`;
      if (verb === 'get') return said(this.values.get(name) ?? 'null');
      if (verb === 'put') this.values.set(name, value);
      else this.values.delete(name);
      return said();
    },
    cmd: ([service, verb, ...args]) =>
      service === 'package' ? this.query(args) : this.service(`${service} ${verb}`, args),
    am: ([verb, ...args]) => this.activity(verb, args),
    getprop: ([name = '']) =>
      said(this.values.get(name === 'persist.sys.timezone' ? 'zone' : `prop ${name}`)),
    pidof: () => {
      const pid = this.values.get('pid');
      return pid === undefined ? { status: 1, out: '', err: '' } : said(pid);
    },
    wm: ([what = '']) => said(this.values.get(what)),
    input: () => said(),
    trap: (signals) => {
      this.trapped = signals;
      return said();
    },
    date: () => said('1700000000'),
  };

  /** The answer to `cmd package query-activities … -p <id>`. */
  private query(args: readonly string[]): ShellResult {
    const id = args.at(-1) ?? '';
    const found = this.launchers.map((name) => `${id}/${name}`).join('\n');
    return said(found === '' ? 'No activities found' : found);
  }

  private service(command: string, args: readonly string[]): ShellResult {
    switch (command) {
      case 'uimode night':
        if (args[0] !== undefined) this.values.set('night', args[0]);
        return said(`Night mode: ${this.values.get('night')}`);
      case 'locale get-app-locales':
        return said(`Locales for ${args[0]} for user 0 are [${this.values.get('locales') ?? ''}]`);
      case 'locale set-app-locales':
        this.values.set('locales', args[2] ?? '');
        return said();
      case 'alarm set-timezone':
        this.values.set('zone', args[0] ?? '');
        return said();
      default:
        return { status: 20, out: '', err: `cmd: Can't find service: ${command}` };
    }
  }

  private activity(verb: string | undefined, args: readonly string[]): ShellResult {
    if (verb === 'force-stop') this.values.delete('pid');
    if (verb === 'start') return this.start(args);
    if (verb === 'broadcast') {
      const command = args[4] ?? '';
      const shown = [this.values.get('demo') ?? '', command].join(' ').trim();
      if (command === 'exit') this.values.delete('demo');
      else this.values.set('demo', shown);
    }
    return said();
  }

  /**
   * An app that is asked for by its id alone does not start: Android then looks for an activity of
   * the category DEFAULT, which that of a launcher does not have.
   */
  private start(args: readonly string[]): ShellResult {
    const component = args[args.indexOf('-n') + 1] ?? '';
    if (this.stuckWith !== null || !args.includes('-n') || !component.includes('/')) {
      return { ...said('Error: Activity not started'), status: this.stuckWith ?? 1 };
    }
    if (!this.crashesAtStart) this.values.set('pid', '4242');
    return said('Status: ok');
  }
}

/** Test-only: a driver of `device`, whose warnings go to `warnings`. */
export function driverOf(device: FakeAndroid, warnings: string[], channelPort = 7007): AdbDriver {
  return new AdbDriver({
    adb: new Adb('emulator-5554', device.exec),
    channelPort,
    sleep: () => Promise.resolve(),
    warn: (line) => warnings.push(line),
  });
}

/** Test-only: everything a capture asks of a driver before its first story, in order. */
export const preparation: readonly ((driver: AdbDriver) => Promise<void>)[] = [
  (driver) => driver.boot(),
  (driver) => driver.silenceSystemNotices(),
  (driver) => driver.reduceMotion(),
  (driver) => driver.setAppearance('light'),
  (driver) => driver.setContentSize('l'),
  (driver) => driver.setStatusBar({ time: '9:41', batteryLevel: 100, cellularBars: 4 }),
  (driver) => driver.install('/repo/app.apk'),
  (driver) => driver.launch('co.example.app'),
];

export async function prepareWith(driver: AdbDriver): Promise<void> {
  for (const step of preparation) await step(driver);
}
