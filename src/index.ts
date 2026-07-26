export type AsyncIterableSource<TValue> =
  | AsyncIterable<TValue>
  | Iterable<TValue>;

export type AsyncIterableSourceValue<TSource> =
  TSource extends AsyncIterable<infer TValue>
    ? TValue
    : TSource extends Iterable<infer TValue>
      ? TValue
      : never;

type SourceIterator<TValue> =
  | AsyncIterator<TValue, void, undefined>
  | Iterator<TValue, void, undefined>;

type Entry<TValue> = {
  readonly iterator: SourceIterator<TValue>;
};

type ReadyValue<TValue> = {
  readonly entry: Entry<TValue>;
  readonly result: IteratorResult<TValue, void>;
};

function getSourceIterator<TValue>(
  values: AsyncIterableSource<TValue>,
): SourceIterator<TValue> {
  const asyncIterator = (values as AsyncIterable<TValue>)[Symbol.asyncIterator];

  return asyncIterator === undefined
    ? (values as Iterable<TValue>)[Symbol.iterator]()
    : asyncIterator.call(values);
}

function pull<TValue>(entry: Entry<TValue>): Promise<ReadyValue<TValue>> {
  return Promise.resolve()
    .then(() => entry.iterator.next())
    .then((result) => ({ entry, result }));
}

function ignoreCleanupError(): void {}

function close<TValue>(entry: Entry<TValue>): void {
  const cleanup = entry.iterator.return?.();
  if (cleanup !== undefined) {
    void Promise.resolve(cleanup).catch(ignoreCleanupError);
  }
}

/**
 * Merges sources by readiness with one pending pull per open source.
 *
 * Sources that are already ready rotate fairly while order within each source
 * is preserved.
 */
export async function* mergeAsyncIterables<
  TSource extends AsyncIterableSource<unknown>,
>(
  sources: Iterable<TSource>,
): AsyncGenerator<AsyncIterableSourceValue<TSource>, void, undefined> {
  type TValue = AsyncIterableSourceValue<TSource>;
  const pending = new Map<Entry<TValue>, Promise<ReadyValue<TValue>>>();

  try {
    for (const source of sources) {
      const entry: Entry<TValue> = {
        iterator: getSourceIterator(source as AsyncIterableSource<TValue>),
      };
      pending.set(entry, pull(entry));
    }

    while (pending.size > 0) {
      // oxlint-disable-next-line no-await-in-loop -- each race yields one value
      const ready = await Promise.race(pending.values());
      pending.delete(ready.entry);

      if (ready.result.done) {
        continue;
      }

      pending.set(ready.entry, pull(ready.entry));
      yield ready.result.value;
    }
  } finally {
    for (const entry of pending.keys()) {
      close(entry);
    }
  }
}
