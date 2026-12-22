// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/pool.ts is only a re-export (no drift).
// Bounded concurrency pool: fanout without stampeding a weak phone,
// Blob store, or MCP servers. Order preserved, errors propagate.
export async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(limit, items.length || 1)) },
    async () => {
      while (next < items.length) {
        const i = next;
        next += 1;
        out[i] = await fn(items[i], i);
      }
    },
  );
  await Promise.all(workers);
  return out;
}
