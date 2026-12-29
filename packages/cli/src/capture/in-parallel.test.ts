import { describe, expect, it } from 'vitest';

import { inParallel } from './in-parallel.ts';

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('inParallel', () => {
  it('answers in the order of the items, with one item per worker at a time', async () => {
    const busy = new Set<string>();
    const taken: [string, number][] = [];
    const results = await inParallel([300, 1, 1, 1], ['a', 'b'], async (ms, worker) => {
      expect(busy.has(worker)).toBe(false);
      busy.add(worker);
      taken.push([worker, ms]);
      await pause(ms);
      busy.delete(worker);
      return `${worker}${ms}`;
    });
    expect(results).toEqual(['a300', 'b1', 'b1', 'b1']);
    expect(taken).toHaveLength(4);
  });

  it('rejects with the first failure and starts nothing after it', async () => {
    const started: number[] = [];
    const run = inParallel([1, 2, 3, 4, 5], ['a', 'b'], async (item) => {
      started.push(item);
      await pause(item);
      if (item === 1) throw new Error('first');
    });
    await expect(run).rejects.toThrow('first');
    await pause(10);
    expect(started).toEqual([1, 2]);
  });

  it('has nothing to do without items', async () => {
    await expect(inParallel([], ['a'], () => Promise.resolve(1))).resolves.toEqual([]);
  });
});
