# Capture record format

What the two hooks (`node/capture.mjs`, `python/graph_bench_capture.py`) write, and what the instance's intake and `doctor` read. Contract of capture-hook#D4, D5, D24, D25.

## Where

One file per process and UTC day: `<GBENCH_CAPTURE_DIR>/<pid>.<YYYY-MM-DD>.jsonl` (a hook before T59b wrote `<pid>.jsonl`), appended, one JSON object per line, UTF-8, the directory created `0700` by the hook. The env var `GBENCH_CAPTURE_DIR` holds an absolute path; with it unset the hook does nothing. Only a model call made inside a LangGraph run (its config names a node, a task, a thread or a run) is kept; any other call is let through untouched. The file is made at the first kept call (or a bypass seen inside a run), its status lines from before it written first, so a process that never makes a graph call (a dev server or a watcher the env reached) writes no file at all. Under `CI` (any value) the hook writes nothing. A new day's file starts with the last status line of each phase written so far (`exit` aside, each with its own `t`; the `load` line first), so it reads alone once the days before it are deleted; a call's lines all go to the file its `start` went to. The bench's retention deletes a running process's past days whole and never rewrites the file it appends to.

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

What the hook writes of a served graph's invocations, the store calls their nodes make and the reads that leave the process (store-capture §5, §7); typed in `packages/contracts/store.ts` (`InvokeLine`, `StoreLine`, `SnapshotLine`, `ItemLine`, `OutsideReadLine`).

| `type`         | when                                                                                                      | fields beyond `t`, `pid`                                                                                                                                                                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invoke`       | a compiled graph named with a served graph id is invoked or streamed, nested or not: one entry each       | `entry`, `root_run_id`, `parentEntry` (when nested in another entry), `run_id` and `thread` (server runs), `graph`, `input`, `configurable`, `dropped`, `replay`, `dataVersion`, `seedResolved` (a root's: each `store.seed` declaration with its `namespace` or the `missing` path), `endSaid` (a root's) |
| `store`        | each store call a node makes, on the store as nodes see it                                                | `entry`, `node`, `step`, `seq`, `op`, the op's own fields (below), `miss` (a replay's read the seed does not cover), `keyedBy` (a miss whose namespace holds the run's own `configurable.thread_id` or `run_id`)                                                                                           |
| `snapshot`     | a namespace's first touch within the root call, before any write there in the call tree                   | `entry`, `namespace`, `items` (item hashes), `subtree` (taken with everything under it), `large` (its size, when over 2,000 items)                                                                                                                                                                         |
| `item`         | an item a snapshot holds, once per hash                                                                   | `hash`, `namespace`, `key`, `value`, `created_at`, `updated_at` (the item's own, ISO)                                                                                                                                                                                                                      |
| `outside_read` | a request or connection leaving the process during an entry, not a model call nor the store's own         | `entry`, `node`, `step`, `kind` (`http` or `tcp`), `host` (`host[:port]`), `path` (`http`, no query)                                                                                                                                                                                                       |
| `not_hermetic` | once per root call, a read differing from what the call took and wrote: another writer touched the store  | `entry`, `node`, `step`, `op`, `namespace`, `key`                                                                                                                                                                                                                                                          |
| `root_ended`   | a root call's stream ended, ok or error (its `finally`): every line of the root call is written before it | `entry`, `root_run_id` (the root's own entry)                                                                                                                                                                                                                                                              |

- **`entry`** is generated by the hook (in-process there is no LangChain run id) and carried down as `configurable.__gbench_entry`; `root_run_id`, on invoke and call lines alike, is `configurable.__gbench_root` when present (the root call's entry), else the call lines' own; the hook strips `__gbench_*` from the `configurable` it records and ignores any arriving at a root call; `parentEntry` is the innermost enclosing entry's. It is on `invoke`, `store`, `snapshot`, `outside_read` and the call lines (`start`, as a tag), never on `item` or `status` lines. A call or a store call goes to the innermost entry; `run_id` and the other tags never change.
- **An entry is a run**, with or without a model call: a nested one is its own run under its own graph, linked to its parent entry's run; case names stay as today's. On a server run, `run_id` and `thread` come from its metadata; only an entry with no parent joins the run the bench records on `run_id` (one run, never two); a nested entry inherits the outer run's `run_id` and gets its own run row. An entry's cost is its calls' and its descendants'. An entry's cost is its calls by `entry`.
- **`graph`** is `metadata.graph_id` when set at this invoke (differing from the parent entry's), else the compiled graph's name; only names that are served graph ids (`hook.json`, below) are entries.
- **`configurable`**: ids removed, values that aren't data dropped; **`dropped`** lists the paths of the non-data values dropped from `input` or `configurable`. **`replay`** is `metadata.gbench_replay`, absent for app and server runs. **`dataVersion`** is `hook.json`'s at the invoke.
- **`op`** is one of `get`, `search`, `put`, `delete` (no `list` in slice 1: `listNamespaces` from a node fails in LangGraph JS itself), one flat line shape for all: `get` `namespace`, `key`, `result` (an item `{namespace, key, value}` or `null`); `search` `namespace`, `query`, `filter`, `offset`, `limit`, `result` (a list of items); `put` `namespace`, `key`, `value`; `delete` `namespace`, `key`. `node` and `step` are always present; `seq` counts per root call.
- **A snapshot** is a namespace taken at its first touch within the root call (first touches counted once per root call, the hook passing the root marker down), before any write there in the whole call tree: a seed is the store before the root call wrote. A nested entry's seed is the root's plus the call tree's writes made before that entry started, ordered by `seq`: the bench computes it from the lines. A namespace first touched by a write is taken at that write, so an overwrite reads as an edit.
- **`hash`** is the hash of the item's namespace, key and value: an item is written once, a snapshot lists hashes.
- A replay's lines (a run with `metadata.gbench_replay`) are always written, whatever the recording flag, its model calls' included. A replay runs on graph-bench's replay store, seeded from `GBENCH_STORE_SEEDS/<replay id, URI-encoded>.json` (`ReplaySeedFile`): items keep their own `created_at` and `updated_at`, a search answers newest updated first (as the Postgres store does), a put's TTL is kept and expires on the replay's clock. A replay takes no snapshot. A seed's namespace part `{configurable.thread_id}` or `{configurable.run_id}` is the replay's own (T82): the bench names a kept run's thread and run id so, each replay reading its own thread's namespaces. Its read is a **miss** when the seed does not cover it: a get outside the seed's namespaces, subtrees and absent reads (gets that found nothing at record time); a search outside a subtree taken whole, or with a semantic `query`.
- A `put` line carries `ttl` (minutes) when the call gave one.
- **A root's end** (T67b): a root's `invoke` carries `endSaid: true`, and its `root_ended` line says the root is over, whatever run rows exist; a root whose invoke has no `endSaid` (a hook before T67b) is over once its server run ended, or 20 s after its start with no run row.

### `hook.json`

In the project's capture folder (one for every checkout of its repository, `projects/<hash of the main checkout's folder>/capture/` under the bench's home, T15b), written by the bench (at `record on` and at the instance's start), read by the hook: `servedGraphs` (the ids `langgraph.json` declares), `seed` (`gbench.json`'s `store.seed`: each declaration a namespace whose `{<path>}` placeholders name a dotted path into the root invocation's input, `{owner.person}`, `{items.0.id}`, or `{configurable.<key>}` its config; one that resolves to nothing takes the default seed for that touch, never skipped silently: `gbench record`'s pool line and the dry run say `store.seed <declaration>: <path> missing in N of M runs (default seed taken)`, counted from the root's `seedResolved`, a line of an older hook resolved again with the hook's twin, `src/cases/seed-placeholders.ts`), `dataVersion` (the working tree's `gbench.json`). Rewritten whenever the bench sees `gbench.json` change. Each version server has its own capture folder, `capture/versions/<version>/` under the project's bench home, with its own `hook.json`, never removed by the recording flag's sync, its served ids from the version's own `langgraph.json`.

On Node older than 22.15 (or 23.x before 23.5) store capture is inactive, said by `doctor` and `start <file> --dry-run`; model calls are still captured. Typed `CaptureHookSettings`.

### A `gbench record`'s app

When `gbench record <app command>` runs the app, its processes carry `GBENCH_RECORD_PID`, the record's pid.

- **Load mark**: the Node hook writes `<home>/capture/<version>/loaded/<pid>` as it loads (the folder of the hook copy it was loaded from), holding `<record pid> <start ms>` (the record's pid, then when this process started, epoch ms; T55), empty when no record runs it. `doctor` names an app that outlived its record only while its pid is still the process that started then; a mark whose pid a later process holds is removed.
- **Lifeline**: before it starts the app, the record listens on `\\.\pipe\gbench-record-<record pid>` (Windows) or `gbench-record-<record pid>.sock` in the temp folder. A process of the app that starts serving on a port holds a connection to it; once it closes, or when there is none (the record gone, its pid reused), the server's last line says `gbench record (pid <R>) ended: this server stops with it` and it exits (T53). The record itself ends when the shell that launched it is gone (T55).

### Retention

Capture retention drops only the raw capture files and the captured calls attached to no run. Entries, store calls, snapshots, items, and captured calls attached to a kept run are never purged by it: they go with their run.

`gbench purge` deletes a file whose calls all go, and rewrites an ended process's file that keeps other calls without the purged calls' lines, atomically (T61). A running process's file of today is never rewritten nor removed: the purged calls' ids are kept in the records beside the file's read offset, and the intake skips their lines until the file goes (T60).

## Status lines

| `phase`          | fields                                                                                                                         | meaning                                                                                                                                                                                             |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `load`           | `runtime`, `cwd`, `dispatcher` and `hook` (Node: the bench version of its copy, `source` from the repository), `argv` (Python) | the hook is installed in this process (written with the file, at its first kept call); `cwd` is the process's working directory. With `inactive` (a string: `hook error: ...`) it installed nothing |
| `first_call`     | `layer`                                                                                                                        | the first model call this process captured, written once                                                                                                                                            |
| `bypass`         | `reason`, `host`/`path`                                                                                                        | a model call this hook cannot capture (through `node:http`, a non-global undici dispatcher, Python `http.client`); written once per process                                                         |
| `hook_error`     | `error`                                                                                                                        | the hook's own error; the call it concerned went through untouched                                                                                                                                  |
| `unserved_graph` | `graph`                                                                                                                        | an invocation whose name is no served graph id (`hook.json`): kept as no entry; written once per name                                                                                               |
| `store_inactive` | `reason`                                                                                                                       | the process's Node has no `module.registerHooks` (before 22.15, or 23.x before 23.5): store calls are not captured, model calls are                                                                 |
| `store_idle`     | `reason`                                                                                                                       | a recorded or replayed invocation found no readable `hook.json` (`no hook.json in <dir>`, or that it does not parse): nothing is kept as an entry; written once, until it is there                  |
| `store_ready`    |                                                                                                                                | `hook.json` read again after `store_idle`: invocations are kept again                                                                                                                               |
| `exit`           | `calls`                                                                                                                        | the process ends; the number of calls completed                                                                                                                                                     |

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
