import { EventEmitter } from 'node:events';

import { describe, expect, it } from 'vitest';

import { describeError } from '../errors/describe-error.ts';
import { interruptible, InterruptedError } from './interrupt.ts';

function setup() {
  const signals = new EventEmitter();
  const events: string[] = [];
  const base = {
    signals,
    cleanUp: () => Promise.resolve(events.push('cleaned up')),
    onStop: () => events.push('stopping'),
  };
  const never = () => new Promise<never>(() => undefined);
  const listeners = () => signals.listenerCount('SIGINT') + signals.listenerCount('SIGTERM');
  return { signals, events, base, never, listeners };
}

describe('interruptible', () => {
  it('answers what the work does, after the clean up, and stops listening', async () => {
    const { base, events, listeners } = setup();

    expect(await interruptible({ ...base, work: () => Promise.resolve('done') })).toBe('done');
    expect(events).toEqual(['cleaned up']);
    expect(listeners()).toBe(0);
  });

  it('cleans up after work that fails, and reports its error', async () => {
    const { base, events } = setup();
    const work = () => Promise.reject(new Error('app crashed'));

    await expect(interruptible({ ...base, work })).rejects.toThrow('app crashed');
    expect(events).toEqual(['cleaned up']);
  });

  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const)('ends on %s with exit code %i, once cleaned up', async (signal, exitCode) => {
    const { base, events, signals, never, listeners } = setup();
    let stop: AbortSignal | undefined;
    const work = (given: AbortSignal) => {
      stop = given;
      return never();
    };

    const running = interruptible({ ...base, work });
    signals.emit(signal, signal);
    // Nobody listens any more: a second signal does what it does to any program.
    expect(listeners()).toBe(0);
    const error = await running.catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(InterruptedError);
    expect(events).toEqual(['stopping', 'cleaned up']);
    expect(stop?.aborted).toBe(true);
    expect(describeError(error, { debug: false })).toMatchObject({
      message: `error: stopped by ${signal}`,
      exitCode,
    });
  });

  it('does not wait long for a clean up that hangs', async () => {
    const { base, signals, never } = setup();

    const running = interruptible({ ...base, work: never, cleanUp: never, cleanUpMs: 5 });
    signals.emit('SIGINT', 'SIGINT');

    await expect(running).rejects.toThrow('stopped by SIGINT');
  });
});
