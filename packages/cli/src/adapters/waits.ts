/** Milliseconds left of `timeoutMs`, counted from now. */
export function countdown(timeoutMs: number): () => number {
  const started = performance.now();
  return () => Math.max(0, timeoutMs - (performance.now() - started));
}

interface Wait {
  readonly check: () => void;
  readonly fail: (error: Error) => void;
}

/** The crash watch says it better, and where it happened (ADR 0021). */
const appGone = (): Error => new Error('the app closed its Storybook channel connection');

/** What the channel is waiting for: each wait looks again whenever the app has said something. */
export class Waits {
  private readonly waits = new Set<Wait>();
  private closed = false;

  /** `isGone` says whether the app had connected and is gone. */
  constructor(private readonly isGone: () => boolean) {}

  /** Look again: the app said something, or an app came or went. One that is gone answers nothing. */
  check(): void {
    for (const wait of [...this.waits]) {
      wait.check();
      if (this.isGone()) wait.fail(appGone());
    }
  }

  /** Reject every wait, and any that starts later. */
  close(): void {
    this.closed = true;
    for (const wait of [...this.waits]) wait.fail(new Error('channel closed'));
  }

  /**
   * Resolve with the first value `probe` finds, now or after a later event, or with undefined
   * when the time runs out. Rejects once the app is gone, or on `close`.
   */
  until<T>(probe: () => T | undefined, timeoutMs: number): Promise<T | undefined> {
    if (this.closed) return Promise.reject(new Error('channel closed'));
    if (this.isGone()) return Promise.reject(appGone());
    const now = probe();
    if (now !== undefined) return Promise.resolve(now);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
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
