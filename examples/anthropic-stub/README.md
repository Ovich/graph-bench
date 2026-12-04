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

With a `capture-dir`, one line per request goes to `<capture-dir>/calls.jsonl` (the key logged only as `present` or `absent`).

Pace: `STUB_FIRST_MS` before the first token (default 300), `STUB_TOKEN_MS` between tokens (default 40).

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
2. A request carrying tools whose last message is a user's text: `tool_use` of the first tool, input `{"text": <that text>}`, `stop_reason` `tool_use`.
3. Otherwise a six-token text, `stop_reason` `end_turn`.

Streamed when the request asks. Usage as the real API sends it: the input (and a cache write of 1200 tokens when the request carries `cache_control`) on `message_start` or the unstreamed message, the output on `message_delta`.
