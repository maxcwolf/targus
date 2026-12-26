/**
 * Give every item to the first worker that is free and collect the results in the order of the
 * items, whichever finished first. Rejects with the first failure; workers then take no new item.
 */
export async function inParallel<Item, Worker, Result>(
  items: readonly Item[],
  workers: readonly Worker[],
  work: (item: Item, worker: Worker) => Promise<Result>,
): Promise<Result[]> {
  const queue = items.entries();
  const results: Result[] = [];
  let failed = false;
  const drain = async (worker: Worker): Promise<void> => {
    for (const [index, item] of queue) {
      try {
        results[index] = await work(item, worker);
      } catch (error) {
        failed = true;
        throw error;
      }
      if (failed) return;
    }
  };
  await Promise.all(workers.map(drain));
  return results;
}
