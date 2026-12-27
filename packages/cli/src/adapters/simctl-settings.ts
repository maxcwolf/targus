import { TargusError } from '@targus/core';

import { ExecError } from './exec.adapter.ts';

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

/** What `defaults read` says of a key that was never set. Any other failure says nothing of it. */
const neverSet = 'does not exist';

/** What `simctl ui` answers when it cannot tell; it is no value to put back. */
const noAnswer = new Set(['', 'unknown', 'unsupported']);

/**
 * The settings of one simulator that a capture changes, and what they were before (ADR 0062). Each
 * is read before its first change; `restore` puts them all back.
 */
export class SimctlSettings {
  private readonly before = new Map<string, Undo>();
  private readonly inFlight = new Set<Promise<unknown>>();
  private restored = false;

  constructor(
    private readonly udid: string,
    private readonly run: RunSimctl,
  ) {}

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
    this.restored = true;
    await Promise.allSettled([...this.inFlight]);
    const failed: string[] = [];
    const putBack = async ([name, undo]: [string, Undo]): Promise<void> => {
      if (undo === null) return;
      await this.run(undo).catch(() => failed.push(name));
    };
    await Promise.all([...this.before].map(putBack));
    return failed;
  }

  private turnOn({ domain, key }: Preference): Promise<void> {
    const defaults = (verb: string, ...value: string[]) => [
      ...['spawn', this.udid, 'defaults', verb, domain, key],
      ...value,
    ];
    return this.change(key, defaults('write', '-bool', 'true'), async () => {
      const current = await this.run(defaults('read')).catch((error: unknown) => {
        if (error instanceof ExecError && error.stderr.includes(neverSet)) return null;
        throw error;
      });
      return current === null
        ? defaults('delete')
        : defaults('write', '-bool', current.trim() === '1' ? 'true' : 'false');
    });
  }

  private async change(
    name: string,
    args: readonly string[],
    readUndo: () => Promise<Undo>,
  ): Promise<void> {
    this.refuseWhenRestored();
    const done = this.changeOnce(name, args, readUndo);
    this.inFlight.add(done);
    try {
      await done;
    } finally {
      this.inFlight.delete(done);
    }
  }

  /**
   * Ctrl-C ends the `simctl` that is running too, so a read that failed says nothing about the
   * setting, and nothing is changed that could not be put back.
   */
  private async changeOnce(
    name: string,
    args: readonly string[],
    readUndo: () => Promise<Undo>,
  ): Promise<void> {
    if (!this.before.has(name)) {
      const undo = await this.readTwice(name, readUndo);
      this.refuseWhenRestored();
      this.before.set(name, undo);
    }
    await this.run(args);
  }

  /** A busy Mac may take too long to answer once. */
  private async readTwice(name: string, readUndo: () => Promise<Undo>): Promise<Undo> {
    try {
      return await readUndo();
    } catch {
      this.refuseWhenRestored();
    }
    return readUndo().catch((error: unknown) => {
      const why = error instanceof Error ? error.message : String(error);
      throw new TargusError(
        'internal',
        `cannot read what simulator ${this.udid} has for ${name}, so it is not changed: ${why}`,
        { cause: error },
      );
    });
  }

  private refuseWhenRestored(): void {
    if (this.restored) throw new Error('the capture has ended: its simulator is left alone');
  }
}
