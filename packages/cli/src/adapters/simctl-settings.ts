import { ExecError } from './exec.adapter.ts';
import { SettingsJournal } from './settings-journal.ts';

/** Runs one `simctl` subcommand and answers what it printed. */
export type RunSimctl = (args: readonly string[]) => Promise<string>;

/** The arguments that put a setting back, or null when nothing should. */
type Undo = readonly string[] | null;

/** A setting in one of the simulator's preference domains, always set to true. */
interface Preference {
  readonly domain: string;
  readonly key: string;
}

const accessibility = 'com.apple.Accessibility';

/**
 * What makes iOS hold still (ADR 0062). `simctl ui` has no word for these, so they are written
 * where Settings keeps them. An app reads the accessibility ones when it starts.
 */
const motionPreferences: readonly Preference[] = [
  { domain: accessibility, key: 'ReduceMotionEnabled' },
  { domain: accessibility, key: 'PrefersNonBlinkingCursorIndicator' },
  // "Speed up your typing by sliding your finger", over the first keyboard a simulator shows.
  { domain: 'com.apple.keyboard.preferences', key: 'DidShowContinuousPathIntroduction' },
];

/**
 * What `defaults read` says of a key that was never set: up to iOS 26, and since iOS 27 when the domain
 * has other keys or none. Any other failure says nothing of the key.
 */
const neverSet = /does not exist|Could not find key|Domain '.*' not found/;

/** What `simctl ui` answers when it cannot tell; it is no value to put back. */
const noAnswer = new Set(['', 'unknown', 'unsupported']);

/**
 * The settings of one simulator that a capture changes, and what they were before (ADR 0062). Each
 * is read before its first change; `restore` puts them all back.
 */
export class SimctlSettings {
  private readonly journal: SettingsJournal<readonly string[]>;

  constructor(
    private readonly udid: string,
    private readonly run: RunSimctl,
  ) {
    this.journal = new SettingsJournal({ kind: 'simulator', id: udid });
  }

  /** `simctl ui <option> <value>`. */
  setUi(option: 'appearance' | 'content_size', value: string): Promise<void> {
    const ui = ['ui', this.udid, option];
    return this.change(option, [...ui, value], async () => {
      const current = (await this.run(ui)).trim();
      return noAnswer.has(current) ? null : [...ui, current];
    });
  }

  /** `simctl status_bar override`; overrides that were there before are not brought back. */
  overrideStatusBar(overrides: readonly string[]): Promise<void> {
    const args = ['status_bar', this.udid, 'override', ...overrides];
    return this.change('status bar', args, () =>
      Promise.resolve(['status_bar', this.udid, 'clear']),
    );
  }

  async reduceMotion(): Promise<void> {
    for (const preference of motionPreferences) await this.turnOn(preference);
  }

  /**
   * Put every changed setting back, each whether or not another fails. Answers the names of the
   * ones that failed. Waits for a change that is still being made, and refuses any later one.
   */
  async restore(): Promise<readonly string[]> {
    const undos = await this.journal.close();
    const failed: string[] = [];
    await Promise.all(undos.map(([name, undo]) => this.run(undo).catch(() => failed.push(name))));
    return failed;
  }

  private turnOn({ domain, key }: Preference): Promise<void> {
    const defaults = (verb: string, ...value: string[]) => [
      ...['spawn', this.udid, 'defaults', verb, domain, key],
      ...value,
    ];
    return this.change(key, defaults('write', '-bool', 'true'), async () => {
      const current = await this.run(defaults('read')).catch((error: unknown) => {
        if (error instanceof ExecError && neverSet.test(error.stderr)) return null;
        throw error;
      });
      return current === null
        ? defaults('delete')
        : defaults('write', '-bool', current.trim() === '1' ? 'true' : 'false');
    });
  }

  private change(
    name: string,
    args: readonly string[],
    readUndo: () => Promise<Undo>,
  ): Promise<void> {
    return this.journal.change({ name, readUndo, make: () => this.run(args) });
  }
}
