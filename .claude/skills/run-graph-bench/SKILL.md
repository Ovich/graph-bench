---
name: run-graph-bench
description: Use whenever graph-bench must run outside its own unit tests, to judge, walk or demonstrate it: a verifier's pass, a shakedown, the person's check. Builds the binary into a scratch folder with the one test home, serves the example Agent Servers against the examples' stand-in for Anthropic, starts the instance, runs the page's e2e and the server-backed tests, and stops only what it started. Not for developing graph-bench (the README) nor for judging it (the verify skills).
---

# Run graph-bench

Everything happens in one scratch folder of the run's own, `S` (`$TEMP/gbv-<stamp>`), never in the person's folders. A second run takes a new `S`: nothing is reused. Two verifiers walking together share one `S`, made by the CLI verifier, which runs every step below.

## 1. Build

The branch or commit the scope names, in a detached worktree (`git worktree add --detach <path> <sha>`) or a clean clone. Then the README's commands: `bun install`, `bun test`, `bun run typecheck`, `bunx biome ci .`, and the build CI runs:

```sh
bun run build
mkdir -p "$S/bin" && cp dist/gbench.exe "$S/bin/gbench.exe"
```

A command the README lacks or that fails is a finding, never worked around. Every command bounded; none over 2 minutes in the foreground.

## 2. Its own home and shell

**The bench's records go to the one test home, `G`**: `~/.graph-bench-test`, set as `GBENCH_HOME` in every shell that runs `gbench`, never the person's `~/.graph-bench` (AGENTS.md rule 0e). `GBENCH_NO_HUB=1` keeps the person's index on 4174 untouched. Set at the head of every shell call:

- sh: `S=$(cygpath -u "<S>"); G=$(cygpath -u "<G>"); export HOME="$S/home" USERPROFILE="$S/home" GBENCH_HOME="$G" GBENCH_NO_HUB=1 NO_COLOR=1 COLUMNS=100 PATH="$S/bin:$PATH"`. The POSIX form is required: a `C:/…` entry in `PATH` splits on its colon.
- PowerShell 5.1: `$env:HOME="$S\home"; $env:USERPROFILE="$S\home"; $env:GBENCH_HOME=$G; $env:GBENCH_NO_HUB='1'; $env:NO_COLOR='1'; $env:COLUMNS='100'; $env:PATH="$S\bin;$env:PATH"`

**The bench sends with its own variables, never the standard ones** (`ANTHROPIC_*` in an agent's shell is Claude Code's own): `GBENCH_ANTHROPIC_BASE_URL` pointed at the stand-in and `GBENCH_ANTHROPIC_API_KEY=stub-not-a-key`, in the shell that runs a `resend`. A real key in the shell is unset first, never read or printed (AGENTS.md rule 7). The examples get `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_URL` and `ANTHROPIC_API_KEY=stub-not-a-key` on their own process only (§3).

List the person's real `~/.graph-bench` before and after: it must not change.

## 3. The servers

`examples/js-graph` and `examples/py-graph`, each served by its own `langgraph dev --no-browser --no-reload --port <port>` (never with reload: its watcher doubles the process tree), serving `agent_*`, `research_*`, `review_*`, the state fixture `nested_*` and `routed_*` (the JS one also `deep_js`, `intake_js` and `profile_reading_js`), against `examples/anthropic-stub/`. Ports from the brief's range, each checked free first; one held by someone else is never stopped. Install once: `npx -y yarn@1.22.22 install` in `js-graph`, `uv sync` in `py-graph`.

- `agent_*`: two model calls and one tool. A user text holding `refuse this call` is refused by the stand-in (400): the run ends `error`.
- `research_*`: input `{"topic": …, "fanout": n}`; `plan`, `n` parallel `think` calls inside a subgraph, `write`: `fanout` 2 makes four calls, 150 makes 152.
- `review_*`: no model call; `draft`, `approve` (an `interrupt()`; `yes` goes on), `publish`, `done`.
- `routed_*`: input `{"topic": …}`; `route` (no call) sends the run on with `Command(goto="reply", update)`, no edge leaving it, then `reply` and `check` (one call each): a node replay reaches `reply` by a goto.
- `deep_js`: `intake` → a `chapter` subgraph (`plan` → a `section` subgraph (`write`, one model call)) → `finish`: a step two subgraph levels down.
- `intake_js`: on the server's store, reads documents and a profile, runs `profile_reading_js` (one call, one write) inside a node, writes and deletes profile items: the store capture's whole-graph cases.

**The stand-in**: `node examples/anthropic-stub/anthropic-stub.mjs <port> [capture-dir]`, ready when it prints `anthropic stand-in listening on 127.0.0.1:<port>`; its README holds what it answers, its pace (`STUB_FIRST_MS`, `STUB_TOKEN_MS`), its cache and its capture. It lives in its process: a restart empties its cache.

**One script starts all of it for the tests**: `node tools/e2e.mjs <base port> [spec or test path…]` serves the stand-in and the examples on `base … base+8`, runs the named Playwright specs of `apps/page/e2e` (every spec with none) and the named `bun test` paths of `tests/` or `packages/` with `GBENCH_STUB`, `GBENCH_STUB_CAPTURE`, `GBENCH_EXAMPLE_JS` and `GBENCH_EXAMPLE_PY` set, and stops what it started. Light by default: one Playwright worker (`GBENCH_E2E_WORKERS`), each node it starts capped at 512 MB of heap (`GBENCH_TEST_NODE_MB`), and a process the tests left running is named, stopped by its PID and fails the run. A full `bun test` runs the same check as `node tools/test-leftovers.mjs bun test`. Last line: `0 failed · 0 skipped · 0 left running`; a skip is not a pass. A walk by hand starts them as the script does, from the same commands, each on its own PID.

**A heavy run goes through the memory cap**: `node tools/capped-run.mjs [--memory-mb <n>] <command…>` (a full `bun test`, `node tools/e2e.mjs …`) caps the whole process tree at the OS level (a Job Object on Windows, a systemd scope on Linux, else a watchdog summing the run's resident memory), prints its peak, says `killed at the <n> MB cap` when it hits it, and lists and stops any process the command left running.

**The tap**: `scripts/body-tap.mjs <port> <stand-in port> <dir>` forwards each request the bench sends to the stand-in and keeps its bytes (`<n>.body`, one line of `sends.jsonl`: order, times, key as `placeholder`, `absent` or `other`: never a value). `body-tap.mjs diff <sent> <base>` compares a sent body with a lab's recorded one. Set `GBENCH_ANTHROPIC_BASE_URL` to the tap to judge what a `resend` sent.

**Another client**: a plain HTTP call, the way the developer's app starts a run: `POST /threads`, then `POST /threads/<id>/runs` with `assistant_id` the graph id and `metadata: {started_by: "the developer's app"}`; wait for its end with a bounded poll of `GET /threads/<id>/runs/<run>`. The bench finds it on its own.

**Stop and restart a server** by its own PID only, never by name, pattern or a port's owner this run did not start (AGENTS.md rule 6): `taskkill /PID <pid> /T /F` (a JS dev server is a tree), then the port confirmed free. A restart sets the same environment first; the stand-in keeps running.

## 4. The instance

In an empty folder `$S/project`, outside any repository: `gbench`. It returns at once with the page address, the instance left running detached on a port of 47100–47599. Every verb but `doctor` and `--stop` starts it when none runs. A fresh instance attaches whatever answers on `localhost:2024`: pin its attach to the pass's own example URL (`gbench attach <url>`) before the first bare `gbench`. The records are `$G/projects/<records-id>/records.sqlite`, read only through the verbs. A lab lives under `$G/projects/<records-id>/labs/<name>/`; in PowerShell never type `~`.

A lab's files are edited as raw bytes (the bench splices their exact bytes into the request): never `Set-Content`, `Out-File`, `>` or `echo >`; read and write them with `fs` buffers or .NET `ReadAllBytes`/`WriteAllBytes`, a copy saved first, and `[` `]` in a file name quoted (`-LiteralPath` in PowerShell).

## 5. Inputs as files

JSON never goes inline on a `gbench` line (PowerShell 5.1 strips inner double quotes): each input is written once under `$S/in/`, with no BOM (`printf '%s\n' '…' > "$S/in/x.json"`; PowerShell `[IO.File]::WriteAllText`), and passed with `--input-file`, `--value-file`, `--mandate` or `-` for stdin. A check that judges a cache outcome starts cold on a topic of its own (`{"topic": "gbv-<stamp> <name>", "fanout": 2}`), never `'@example'`; its second run starts within a minute, the stand-in not restarted between.

What the person says in chat (an agreement, an answer, a yes) is fixed by the walk verbatim and given as written to `--ok` or `--answer`; the agent's own question goes to `--asked`. A peer is played by the CLI verifier with `--by <name>`. Waiting on the person (exit 7, `next: gbench wait '@exp'`) runs as printed in a background task, bounded by its own limit.

## 6. Stop

Only what this run started: `gbench --stop` from `$S/project`; each server, the stand-in and the tap by its PID and child tree, its port confirmed free; any scratch server by its PID. Never by name or pattern; never an instance or server this run did not start. A shakedown's seat keeps all of it up until the run closes.
