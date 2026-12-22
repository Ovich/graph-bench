# anthropic-stub

The examples' stand-in for Anthropic's Messages API: `js-graph` and `py-graph` make model calls against it with no key. One file, no dependency, run with `node` (or `bun`). graph-bench knows nothing of it.

## Run

```sh
node examples/anthropic-stub/anthropic-stub.mjs <port> [capture-dir]
```

Ready when it prints:

```
anthropic stand-in listening on 127.0.0.1:<port>
```

With a `capture-dir`, one line per request goes to `<capture-dir>/calls.jsonl`: its model, `stream`, `max_tokens`, markers, the answer's kind and its `tools` as sent (`null` when none: a lab's `tools.json` is filled from it); the key logged only as `present` or `absent`.

Its environment, read at its start:

| Variable | Default | What it sets |
|---|---|---|
| `STUB_FIRST_MS` | 300 | the hold before `message_start` (the API's time to first token) and the first token; two calls sent within it both write a prefix |
| `STUB_TOKEN_MS` | 40 | between tokens |
| `STUB_CACHE_MIN` | 512 | the smallest prefix cached, in tokens (characters ÷ 4); the default copied from the price table's `cache_min_tokens` for `claude-haiku-5-5` |
| `STUB_GEO` | `global` | the `inference_geo` its usage reports (`us` for US-only inference) |

## Serve an example against it

Set before `langgraph dev`:

```sh
ANTHROPIC_BASE_URL=http://127.0.0.1:<port>   # JS
ANTHROPIC_API_URL=http://127.0.0.1:<port>    # Python
ANTHROPIC_API_KEY=stub-not-a-key             # a placeholder, never a key
LANGSMITH_TRACING=false
```

## What it answers, in this order

1. A user text holding `refuse this call`: 400 `invalid_request_error`.
2. An empty text block (`{"type":"text","text":""}`) in `system` or in a message: 400 `invalid_request_error`, "system: text content blocks must be non-empty" or "messages: text content blocks must be non-empty" (the API's own words).
3. More than four `cache_control` blocks: 400 `invalid_request_error`, "A maximum of 4 blocks with cache_control may be provided. Found 5."; a `ttl: "1h"` marker after a 5 min one: 400, "<path>.cache_control.ttl: a ttl='1h' cache_control block must not come after a ttl='5m' cache_control block. Note that blocks are processed in the following order: `tools`, `system`, `messages`." (the API's own words).
4. A request carrying tools whose last message is a user's text: `tool_use` of the first tool, input `{"text": <that text>}`, `stop_reason` `tool_use`.
5. Otherwise a six-token text, `stop_reason` `end_turn`.

Streamed when the request asks.

Verifier modes (T136b), by a trigger in the last user text, checked before 4 and 5:

- `[rate-limit]`: 429 `rate_limit_error` with `retry-after` of `STUB_RETRY_AFTER_S` seconds (1), every time.
- `[rate-limit-once]`: that 429 for the first send of a body, then its answer.
- `[slow]`: its answer held `STUB_SLOW_MS` (5000) before the first byte.
- `[vary]` (T136d): a text answer that follows the prompt, `The stand-in's <tag> answer, quality <0.00-1.00>.`: its tag and a stable quality derive from a hash of the instruction (the system text, and the last user text up to its first `: `), the quality moved by a jitter of at most `STUB_VARY_JITTER` (0.03) drawn per send of the same body, so replays of one body differ a little. A request with tools still gets its `tool_use`.

## Its cache

- A marked prefix (the request's blocks in `tools`, `system`, `messages` order up to each `cache_control`) is written when no readable entry holds it, and read when one does.
- An entry becomes readable at its writer's `message_start`, held `STUB_FIRST_MS` after the send: two calls sent within that time both write it (a parallel double write).
- An entry lives 5 min, or 1 h for a `ttl: "1h"` marker, counted from each send that carried it.
- A prefix below `STUB_CACHE_MIN` tokens is not cached.
- The cache lives in the process: **a restart empties it**. `POST /_stub/reset` empties it too, for a person's hand (`curl -s -m 5 -X POST http://127.0.0.1:<port>/_stub/reset`); tests isolate by topic instead.

## Its input count

`input_tokens` (before the cache's split) counts each block's content, `cache_control` stripped and a string content as one text block, over `tools`, `system` and `messages`, characters ÷ 4. Two requests of the same blocks count alike, whatever their key order or string form; a lab sent without its call's tools counts less by the tools' tokens. `tests/lab-flow/stub-input-count.test.ts` holds it.

A request with `thinking` (`enabled` or `adaptive`) or `output_config.effort` gets a thinking block first, echoing what was asked (`The stand-in thinks (thinking enabled, budget 1024, effort low).`), streamed or not, and 5 thinking tokens in `output_tokens_details`.

## Its usage, as the real API's wire

`input_tokens` is the input neither read nor written; `cache_creation_input_tokens` with its split (`cache_creation.ephemeral_5m_input_tokens`, `ephemeral_1h_input_tokens`) and `cache_read_input_tokens` beside it. Streamed, `message_start` carries all of it, `message_delta` the counts again with the output and no split (so Python's streamed LangChain reports no split, as with the real API); unstreamed, the message carries all of it. `real-shapes/` holds the usage the real API gave through each example's paths, as LangChain read it (`usage_metadata` and the provider usage; no text, no key), the shapes the stand-in matches.
