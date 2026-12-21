# Capture record format

What the two hooks (`node/capture.mjs`, `python/graph_bench_capture.py`) write, and what the instance's intake and `doctor` read. Contract of capture-hook#D4, D5, D24, D25.

## Where

One file per process: `<GBENCH_CAPTURE_DIR>/<pid>.jsonl`, appended, one JSON object per line, UTF-8, the directory created `0700` by the hook. The env var `GBENCH_CAPTURE_DIR` holds an absolute path; with it unset the hook does nothing. Only a model call made inside a LangGraph run (its config names a node, a task, a thread or a run) is kept; any other call is let through untouched. The file is made at the first kept call (or a bypass seen inside a run), its status lines from before it written first, so a process that never makes a graph call (a dev server or a watcher the env reached) writes no file at all. Under `CI` (any value) the hook writes nothing.

Every line carries `type`, `t` (epoch ms, number) and `pid`. Bytes are base64 (`b64`). A file may end in a partial line when the process died: skip a last line that does not parse.

## Lines

| `type`         | when                                                                                                          | fields beyond `t`, `pid`                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `status`       | the hook's own state                                                                                          | `phase` (below) and its fields                                                                           |
| `start`        | a model call is sent                                                                                          | `id`, `layer`, `method`, `host` (`host[:port]`), `path` (no query), `request_headers`, `retry`, the tags |
| `request_body` | the request's bytes are known (written right after `start`; for a streamed body, when the body has been sent) | `id`, `b64`                                                                                              |
| `response`     | the response's status line and headers arrived                                                                | `id`, `status`, `response_headers`                                                                       |
| `chunk`        | each piece of the response body as received, raw (still content-encoded when `content-encoding` says so)      | `id`, `b64`                                                                                              |
| `done`         | the response ended, or the call failed                                                                        | `id`, `error` (string, only on a failure)                                                                |

`id` is `<pid>-<n>`, unique per file; a call's lines share it and may interleave with other calls' lines. A call with a `start` and no `done` is incomplete (the process died or is still sending): the intake keeps it with `error: incomplete`. A call that failed before any response has `start`, maybe `request_body`, and `done` with `error`.

`layer` is `dispatcher` or `fetch` (Node), `httpx` or `httpx2` (Python). `retry` is the SDK's `x-stainless-retry-count` (0 when absent); each retry is its own call.

### The tags

On `start`, from LangGraph's own run context, each present only when the call ran inside a node: `thread_id`, `run_id`, `assistant_id`, `node`, `checkpoint_ns`, `task_id`, `step` (number). A call outside LangGraph has none of them.

Two more for an app's in-process graphs (app-project#1261), where no Agent Server sets `run_id` or `assistant_id`: `root_run_id`, one uuid per invoke, from the object LangGraph shares across an invoke's tasks (JS `configurable.__pregel_abort_signals.externalAbortSignal`, Python `configurable.__pregel_runtime.control`; internals, so absent when LangGraph moves them); `graph_id`, the app's `metadata.graph_id` when it passes one; `root_graph_id` (JS), the outermost invoke's graph_id from `config.serverInfo`, so a graph invoked inside another's node keeps its calls in the outer run, its nodes shown `<graph_id> › <node>`.

### Headers

`request_headers` and `response_headers` are objects of lower-cased name to value. Only the allowlist keeps its value: `content-type`, `content-length`, `accept`, `accept-encoding`, `anthropic-version`, `anthropic-beta`, `user-agent`, `x-stainless-*`, and on a response also `content-encoding`, `request-id`. Every other header keeps its name and has the value `[redacted]` (so `x-api-key` and `authorization` never carry a secret). A response's `set-cookie` is dropped.

### Which calls

A call whose host is `api.anthropic.com`, or whose path ends in `/v1/messages` on any host.

## Store capture lines

What the hook writes of a served graph's invocations and the store calls their nodes make (store-capture §5); typed in `packages/contracts/store.ts` (`InvokeLine`, `StoreLine`, `SnapshotLine`, `ItemLine`).

| `type`     | when                                                                                                | fields beyond `t`, `pid`                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `invoke`   | a compiled graph named with a served graph id is invoked or streamed, nested or not: one entry each | `entry`, `parentEntry` (when nested in another entry), `graph`, `input`, `configurable`                                                |
| `store`    | each store call a node makes, on the store as nodes see it                                          | `entry`, `node`, `step`, `seq`, `op`, `namespace`, `key`, `query`, `filter`, `offset`, `limit`, `result`, `value` (as the op has them) |
| `snapshot` | a namespace's first touch within an entry, before the entry's first write there                     | `entry`, `namespace`, `items` (item hashes), `large` (its size, when over 2,000 items)                                                 |
| `item`     | an item a snapshot holds, once per hash                                                             | `hash`, `namespace`, `key`, `value`                                                                                                    |

- **`entry`** is the invocation's own LangGraph run id, `parentEntry` its innermost enclosing entry's. It is on `invoke`, `store` and the call lines (`start`) only, never on `item` or `status` lines. A call or a store call goes to the innermost entry; `run_id` and the other tags never change.
- **`graph`** is `metadata.graph_id`, else the compiled graph's name; only names that are served graph ids (the bench's file in the capture folder lists them) are entries.
- **`configurable`**: ids removed, values that aren't data dropped.
- **`op`** is one of `get`, `search`, `put`, `delete`, `list`; one flat line shape for all. `namespace` is the prefix for `list`. `result`: `get` an item `{namespace, key, value}` or `null`, `search` a list of items, `list` a list of namespaces. `value` is what a `put` wrote. `node` and `step` are always present.
- **`hash`** is the hash of the item's namespace, key and value: an item is written once, a snapshot lists hashes.
- A replay's lines (a run with `metadata.gbench_replay`) are always written, whatever the recording flag.

## Status lines

| `phase`      | fields                                                 | meaning                                                                                                                                                                                             |
| ------------ | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `load`       | `runtime`, `cwd`, `dispatcher` (Node), `argv` (Python) | the hook is installed in this process (written with the file, at its first kept call); `cwd` is the process's working directory. With `inactive` (a string: `hook error: ...`) it installed nothing |
| `first_call` | `layer`                                                | the first model call this process captured, written once                                                                                                                                            |
| `bypass`     | `reason`, `host`/`path`                                | a model call this hook cannot capture (through `node:http`, a non-global undici dispatcher, Python `http.client`); written once per process                                                         |
| `hook_error` | `error`                                                | the hook's own error; the call it concerned went through untouched                                                                                                                                  |
| `exit`       | `calls`                                                | the process ends; the number of calls completed                                                                                                                                                     |

## Example

```jsonl
{"t":1790000000000,"pid":4242,"type":"status","phase":"load","runtime":"node v26.0.0","cwd":"C:\proj","dispatcher":true}
{"t":1790000001000,"pid":4242,"type":"status","phase":"first_call","layer":"dispatcher"}
{"t":1790000001000,"pid":4242,"type":"start","id":"4242-1","layer":"dispatcher","method":"POST","host":"127.0.0.1:2170","path":"/v1/messages","request_headers":{"content-type":"application/json","x-api-key":"[redacted]"},"retry":0,"thread_id":"t1","run_id":"r1","node":"agent","checkpoint_ns":"agent:abc","task_id":"abc","step":1}
{"t":1790000001001,"pid":4242,"type":"request_body","id":"4242-1","b64":"eyJtb2RlbCI6..."}
{"t":1790000001300,"pid":4242,"type":"response","id":"4242-1","status":200,"response_headers":{"content-type":"text/event-stream"}}
{"t":1790000001301,"pid":4242,"type":"chunk","id":"4242-1","b64":"ZXZlbnQ6..."}
{"t":1790000001900,"pid":4242,"type":"done","id":"4242-1"}
```
