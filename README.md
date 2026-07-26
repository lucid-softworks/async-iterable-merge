# @lucid-softworks/async-iterable-merge

Merge synchronous or asynchronous iterable sources by readiness. The merge
keeps one pending pull per source, preserves order within each source, and
rotates fairly among sources that are already ready.

```ts
import { mergeAsyncIterables } from "@lucid-softworks/async-iterable-merge";

async function* messages(
  source: string,
): AsyncGenerator<{ source: string; value: number }> {
  yield { source, value: 1 };
  yield { source, value: 2 };
}

const sources = [messages("primary"), messages("secondary")];
for await (const message of mergeAsyncIterables(sources)) {
  console.log(message.source, message.value);
}
```
