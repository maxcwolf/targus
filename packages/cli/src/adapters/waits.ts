interface Wait {
  readonly check: () => void;
  readonly fail: (error: Error) => void;
}

/** What the channel is waiting for: each wait looks again whenever the app has said something. */
export class Waits {
  private readonly waits = new Set<Wait>();
  private closed = false;

  /** `isGone` says whether the app had connected and is gone. */
  constructor(private readonly isGone: () => boolean) {}

  /** Look again: the app said something, or an app came or went. */
  check(): void {
    for (const wait of [...this.waits]) wait.check();
  }

  /** Reject every wait, and any that starts later. */
  close(): void {
    this.closed = true;
    for (const wait of [...this.waits]) wait.fail(new Error('channel closed'));
  }

  /**
   * Resolve with the first value `probe` finds, now or after a later event, or with undefined
   * when the time runs out. An app that is gone has answered nothing: the wait then stays open
   * for the crash watch (ADR 0021) to end the run, and `close` rejects it.
   */
  until<T>(probe: () => T | undefined, timeoutMs: number): Promise<T | undefined> {
    if (this.closed) return Promise.reject(new Error('channel closed'));
    const now = probe();
    if (now !== undefined) return Promise.resolve(now);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.isGone()) return;
        this.waits.delete(wait);
        resolve(undefined);
      }, timeoutMs);
      const settle = (): void => {
        clearTimeout(timer);
        this.waits.delete(wait);
      };
      const wait: Wait = {
        check: () => {
          const value = probe();
          if (value === undefined) return;
          settle();
          resolve(value);
        },
        fail: (error) => {
          settle();
          reject(error);
        },
      };
      this.waits.add(wait);
    });
  }
}
