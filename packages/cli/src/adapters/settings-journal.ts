import { TargusError } from '@targus/core';

/** The device whose settings are changed: `simulator` and its UDID, or `emulator` and its serial. */
export interface ChangedDevice {
  readonly kind: 'simulator' | 'emulator';
  readonly id: string;
}

/** One change: how to undo it, asked before it is made, and how to make it. */
export interface SettingChange<Undo> {
  readonly name: string;
  /** Null when nothing should put it back. */
  readonly readUndo: () => Promise<Undo | null>;
  readonly make: () => Promise<unknown>;
}

/**
 * What a capture has changed on a device, and what puts it back (ADR 0062). Each setting is read
 * before its first change, and nothing is changed that could not be put back.
 */
export class SettingsJournal<Undo> {
  private readonly before = new Map<string, Undo | null>();
  private readonly inFlight = new Set<Promise<unknown>>();
  private closed = false;

  constructor(private readonly device: ChangedDevice) {}

  get isClosed(): boolean {
    return this.closed;
  }

  async change(setting: SettingChange<Undo>): Promise<void> {
    this.refuseWhenClosed();
    const done = this.changeOnce(setting);
    this.inFlight.add(done);
    try {
      await done;
    } finally {
      this.inFlight.delete(done);
    }
  }

  /**
   * Wait for a change that is still being made, refuse any later one, and answer what puts the
   * changed settings back, by name, the oldest change first.
   */
  async close(): Promise<readonly (readonly [name: string, undo: Undo])[]> {
    this.closed = true;
    await Promise.allSettled([...this.inFlight]);
    return [...this.before].flatMap(([name, undo]) => (undo === null ? [] : [[name, undo]]));
  }

  /**
   * Ctrl-C ends the program that is running too, so a read that failed says nothing about the
   * setting.
   */
  private async changeOnce({ name, readUndo, make }: SettingChange<Undo>): Promise<void> {
    if (!this.before.has(name)) {
      const undo = await this.readTwice(name, readUndo);
      this.refuseWhenClosed();
      this.before.set(name, undo);
    }
    await make();
  }

  /** A busy machine may take too long to answer once. */
  private async readTwice(name: string, readUndo: () => Promise<Undo | null>) {
    try {
      return await readUndo();
    } catch {
      this.refuseWhenClosed();
    }
    return readUndo().catch((error: unknown) => {
      const { kind, id } = this.device;
      const why = error instanceof Error ? error.message : String(error);
      throw new TargusError(
        'internal',
        `cannot read what ${kind} ${id} has for ${name}, so it is not changed: ${why}`,
        { cause: error },
      );
    });
  }

  private refuseWhenClosed(): void {
    if (!this.closed) return;
    throw new Error(`the capture has ended: its ${this.device.kind} is left alone`);
  }
}
