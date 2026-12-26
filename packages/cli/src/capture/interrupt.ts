import { TargusError } from '@targus/core';

const signalNumbers = { SIGINT: 2, SIGTERM: 15 } as const;
type StopSignal = keyof typeof signalNumbers;
const stopSignals = Object.keys(signalNumbers) as StopSignal[];

/** Someone stopped the capture: Ctrl-C, or a CI job that was cancelled. */
export class InterruptedError extends TargusError {
  override readonly name = 'InterruptedError';
  /** What a shell answers for a program that such a signal ended: 130 or 143. */
  readonly exitCode: number;

  constructor(signal: StopSignal) {
    super('internal', `stopped by ${signal}`);
    this.exitCode = 128 + signalNumbers[signal];
  }
}

/** The part of `process` that says a signal came. */
export interface SignalSource {
  once(signal: StopSignal, listener: (signal: StopSignal) => void): unknown;
  off(signal: StopSignal, listener: (signal: StopSignal) => void): unknown;
}

/** A CI runner kills a cancelled job some seconds after it asked it to stop. */
export const interruptedCleanUpMs = 5_000;

export interface Interruptible<T> {
  /** Its signal is aborted when a stop signal comes; what it still does then is not waited for. */
  readonly work: (stop: AbortSignal) => Promise<T>;
  /** Runs when the work has ended or was stopped, before either is reported. */
  readonly cleanUp: () => Promise<unknown>;
  readonly onStop: () => void;
  readonly signals?: SignalSource;
  readonly cleanUpMs?: number;
}

const after = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `work` so that the first SIGINT or SIGTERM ends it with an `InterruptedError`, and clean up
 * however it ends (ADR 0062). Node goes back to its own handling with that first signal, so a
 * second one ends the process at once.
 */
export async function interruptible<T>(input: Interruptible<T>): Promise<T> {
  const { work, cleanUp, onStop, signals = process } = input;
  const controller = new AbortController();
  const { signal: stop } = controller;
  const unlisten = (): void => {
    for (const signal of stopSignals) signals.off(signal, listener);
  };
  const listener = (signal: StopSignal): void => {
    unlisten();
    onStop();
    controller.abort(new InterruptedError(signal));
  };
  for (const signal of stopSignals) signals.once(signal, listener);
  const stopped = new Promise<never>((_resolve, reject) => {
    stop.addEventListener('abort', () => {
      reject(stop.reason as InterruptedError);
    });
  });
  try {
    return await Promise.race([work(stop), stopped]);
  } finally {
    const cleaned = cleanUp();
    await (stop.aborted
      ? Promise.race([cleaned, after(input.cleanUpMs ?? interruptedCleanUpMs)])
      : cleaned);
    unlisten();
  }
}
