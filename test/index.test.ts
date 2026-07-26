import { describe, expect, it, vi } from "vitest";

import { mergeAsyncIterables } from "../src/index.js";

type Deferred<TValue> = {
  readonly promise: Promise<TValue>;
  readonly resolve: (value: TValue) => void;
};

function deferred<TValue>(): Deferred<TValue> {
  let resolve!: (value: TValue) => void;
  const promise = new Promise<TValue>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

describe("mergeAsyncIterables", () => {
  it("rotates ready synchronous sources while preserving source order", async () => {
    const output: number[] = [];
    for await (const value of mergeAsyncIterables([
      [1, 2],
      [3, 4],
    ])) {
      output.push(value);
    }

    expect(output).toEqual([1, 3, 2, 4]);
  });

  it("yields asynchronous sources by readiness", async () => {
    const first = deferred<IteratorResult<string, void>>();
    const second = deferred<IteratorResult<string, void>>();
    const firstSource: AsyncIterable<string> = {
      [Symbol.asyncIterator]: () => ({
        next: vi
          .fn<() => Promise<IteratorResult<string, void>>>()
          .mockReturnValueOnce(first.promise)
          .mockResolvedValue({ done: true, value: undefined }),
      }),
    };
    const secondSource: AsyncIterable<string> = {
      [Symbol.asyncIterator]: () => ({
        next: vi
          .fn<() => Promise<IteratorResult<string, void>>>()
          .mockReturnValueOnce(second.promise)
          .mockResolvedValue({ done: true, value: undefined }),
      }),
    };
    const iterator = mergeAsyncIterables([firstSource, secondSource]);
    const next = iterator.next();

    second.resolve({ done: false, value: "second" });
    await expect(next).resolves.toEqual({ done: false, value: "second" });

    const following = iterator.next();
    first.resolve({ done: false, value: "first" });
    await expect(following).resolves.toEqual({ done: false, value: "first" });
    await iterator.return();
  });

  it("handles an empty source collection", async () => {
    await expect(mergeAsyncIterables([]).next()).resolves.toEqual({
      done: true,
      value: undefined,
    });
  });

  it("closes open sources when the consumer stops", async () => {
    const cleanup = vi.fn<() => Promise<IteratorResult<number, void>>>(
      async () => Promise.reject(new Error("cleanup failed")),
    );
    const source: AsyncIterable<number> = {
      [Symbol.asyncIterator]() {
        return {
          next: vi
            .fn<() => Promise<IteratorResult<number, void>>>()
            .mockResolvedValueOnce({ done: false, value: 1 })
            .mockReturnValue(new Promise(() => {})),
          return: cleanup,
        };
      },
    };
    const iterator = mergeAsyncIterables([source]);

    await expect(iterator.next()).resolves.toEqual({ done: false, value: 1 });
    await iterator.return();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("propagates source errors and closes other sources", async () => {
    const reason = new Error("broken");
    const cleanup = vi.fn<() => Promise<IteratorResult<number, void>>>(
      async () => ({ done: true, value: undefined }),
    );
    const failing: AsyncIterable<number> = {
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(reason),
      }),
    };
    const waiting: AsyncIterable<number> = {
      [Symbol.asyncIterator]: () => ({
        next: () => new Promise<IteratorResult<number, void>>(() => {}),
        return: cleanup,
      }),
    };

    await expect(mergeAsyncIterables([failing, waiting]).next()).rejects.toBe(
      reason,
    );
    expect(cleanup).toHaveBeenCalledOnce();
  });
});
