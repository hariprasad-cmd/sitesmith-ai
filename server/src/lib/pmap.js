// Run an async function over a list with at most `concurrency` running at once
// (a tiny version of the p-map package). Results keep input order.
// If any call throws, the whole pMap rejects.
export async function pMap(items, fn, { concurrency = 4 } = {}) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}
