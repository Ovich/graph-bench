# graph-bench

A local bench for LangGraph apps: read every graph run down to each model call, its cost and cache, and know whether a change made it better. Driven by a CLI for coding agents, watched on a read-only page. Simple to run, on any project with LangGraph in it, with no coupling to the project.

The idea: no change is kept on impression. You give a coding agent a goal and a budget; it works on its own until it has an answer, replaying your application's recorded runs on each version of the code and having them judged blind beside the original. It never waits for you, and what goes into your code stays yours. Everything stays on your machine, except the model calls you agree to and what your coding agent and its judges read. See [VISION.md](VISION.md).

It attaches to your running Agent Server by URL, the way LangGraph Studio does, and reads everything locally from the Agent Server's API and streams. The page shows the same work the agent does: the graph and its runs, every model call with its context, what the calls cost and what the cache did, and experiments on any call as plain text, without changing the workflow. With the opt-in capture described below, the calls it shows are the exact requests and responses, not a reconstruction.

An app that runs its graphs in its own process, with no Agent Server, is read too, from its captured model calls: see _No `langgraph.json`_ in [Connect your project](#connect-your-project).

License: MIT. Maintained by [Ovich](https://github.com/Ovich/graph-bench). See [CONTRIBUTING.md](CONTRIBUTING.md) to contribute and [SECURITY.md](SECURITY.md) to report a vulnerability; [RELEASING.md](RELEASING.md) says how a version is published to npm.

graph-bench is an independent project, not affiliated with or endorsed by LangChain, Inc. or Anthropic. LangGraph, LangChain and LangGraph Studio are LangChain's names; Claude is Anthropic's.

## Install

Pin the version you checked: run the bench at an exact release, never at "latest". With Node ≥ 18, nothing else to install:

```sh
npx -y graph-bench@0.4.29 --version
npm install --global graph-bench@0.4.29   # then: gbench
```

npm installs `graph-bench` and only your machine's binary package, one of `@graph-bench/win32-x64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, `linux-arm64` (glibc).

For a coding agent, install the skill that drives the bench, from the marketplace `Ovich/graph-bench-skills` (in Claude Code); it runs the bench at the exact version it pairs with:

```
/plugin marketplace add Ovich/graph-bench-skills
/plugin install graph-bench@graph-bench
```

### Verify what you installed

- **Provenance**: the packages are published from this repository's release workflow with npm trusted publishing. `npm audit signatures` in a project that installed them checks the registry signatures and the provenance attestations.
- **Checksums**: each release's notes on GitHub list the SHA-256 of every platform binary. Compare the binary npm installed (`node_modules/@graph-bench/<os>-<cpu>/bin/`) with `sha256sum` (`shasum -a 256` on macOS, `Get-FileHash` on Windows).
- **Read the hook before you turn capture on**: the `graph-bench` package carries the files capture loads into your server, `capture/node/*.mjs` and `capture/python/graph_bench_capture.py`, as readable copies of the exact bytes the binary embeds.

To build the tarballs from a checkout instead, see [Building from source](#building-from-source).

## What capture records

Every run of your graphs is kept, with nothing to switch on: on this machine alone, under `~/.graph-bench/projects/<hash>/`. `gbench projects` says how much each project takes; `gbench purge --older-than 30d` removes the runs older than that, each by its own age. A run that fills a case of an experiment stays whole under every purge, with its calls, the runs it called and the one that called it; `gbench purge --all` alone takes it, with everything else.

The `gbench` commands typed in the project are kept there too, each with what it printed, for the page's Activity: the newest, 8 MB of them at most. `gbench purge --all` removes them; a run removed on its own stays in what they printed of it.

By default the bench records nothing of your model calls: it reads what the Agent Server's API and streams give, which never carry a call's tools, `tool_choice`, thinking or effort. **Capture** is the opt-in that adds the exact calls. It is off until you run `gbench capture on` in your project's folder, which shows what it will write and asks yes or no first.

- **What is captured**: the full request and response bodies of every model call your server makes (prompts, tool definitions, answers), their timing, and the thread, run, step and task each belongs to.
- **The store, for JavaScript graphs**: the same hook also keeps each graph call's input, configuration and output, and what it read and wrote in the LangGraph store, so a whole graph can be replayed on a private copy of it.
- **How**: a small hook (a Node `--import` file, or a Python `.pth` file in the project's virtual environment) loaded into the Agent Server's own process. It is inert unless the variable `GBENCH_CAPTURE_DIR` is set in that process (the Python `.pth` file is read by every process of that virtual environment, tests and a REPL included, but the hook then decides when the HTTP library is imported, and does nothing while the variable is unset), which `gbench capture on` writes into the server's env file: so it covers the server you start with that file and the child processes that inherit the variable, and nothing else on your machine.
- **Where**: JSON lines under `~/.graph-bench/projects/<hash>/capture/`, one file per process and UTC day, then into the project's records in `~/.graph-bench/projects/<hash>/records.sqlite`, on this machine (one project for every checkout of a repository).
- **What is redacted**: every request and response header outside this list has its value replaced by `[redacted]` before anything is written, so an API key in a header never reaches a file: `content-type`, `content-length`, `accept`, `accept-encoding`, `anthropic-version`, `anthropic-beta`, `user-agent`, `x-stainless-*`, and on a response `content-encoding`, `request-id`. In a graph call's configuration and output, what looks like a secret (a token, a password, an API key) is left out too. **Bodies are not redacted**: whatever your prompts contain, they are stored as sent, and so are a graph call's input and the store's values.
- **Which calls**: those to `api.anthropic.com`, or to any host at a path ending in `/v1/messages`. Calls made by a client the hook cannot see (for example Python's `requests`, `aiohttp` or `urllib`) are not captured; `gbench doctor` says `bypass` when it sees one.
- **Retention**: 7 days by default (`gbench.json`: `{ "capture": { "keep days": 14 } }`) for the capture files and the calls of no kept run, deleted when the bench's instance starts; the calls and the store capture of a kept run go with that run. While no bench runs the hook keeps on writing: as it opens a day's file, it deletes the files in its folder not written for 90 days (or for your retention, where that is longer).
- **It never leaves this machine**: the hook makes no network call and sends no telemetry; the bench's instance listens on the loopback only (`127.0.0.1`, and `::1` where the machine has it).
- **Development servers only**: the hook does nothing when `CI` is set, and `gbench capture on` refuses then. Never turn it on for a deployed server.
- **Turn it off, delete it**: `gbench capture off` removes exactly what `on` wrote (a line merged into an existing `NODE_OPTIONS` is taken out and the rest of its value restored); `gbench purge` deletes the captured calls and the raw capture files of servers that have ended, `gbench purge <graph_id>` one graph's, `gbench purge <graph_id>/<run>` one run's and `gbench purge <graph_id>/thread:<id>` every run of a thread's (a file that also holds other graphs' calls is rewritten without the purged ones), `gbench purge exp:<n>` one ended experiment (its replays, comparisons, what its judges wrote, its report; its cases and versions stay: nothing else removes an experiment, never by age), `gbench purge --all --ok '<your words>'` every record of the project, its lab folders, what the judges read and wrote, the copies an upgrade or a gather kept, the replays' store seeds and the worktrees the versions ran in (it takes no target). `gbench purge --versions` stops the version servers and removes the worktrees the bench made in your repository (git worktree remove of each, never a repository-wide prune that could drop your own worktrees), saying the space freed; it removes no record, spend or experiment, so it needs no `--ok`, and after `gbench --stop` a scratch home is a plain folder you can delete. An upgrade that drops older records first copies them beside the new ones, as `records-schema<n>.sqlite`, and the command says where; a gather of a repository's checkouts copies each one's records, never its versions' worktrees or installs (git makes them again). The other purges leave those copies and say so. At each start the bench drops on its own, each said once with the space freed: a gather's copies after 30 days, an upgrade's after 90, a version's worktree after 2 unused days (its next replay makes it again), and any other project home that holds nothing (no run, experiment, lab, spend or capture) and has no bench running. A run's or thread's purge rewrites the capture files without those calls, never deleting one. No purge rewrites or removes a running server's file of today: its purged calls stay out of the records until retention removes it, said per file. Each says what it removed.

`gbench capture --dry-run` runs the hook's own redaction on a request carrying a made-up API key and prints the record as it would be stored; `gbench doctor` prints, per attached server, `capture active`, `capture on · no graph call since it started`, `capture bypass: <reason>` or `capture off`, and `key redacted: yes` from the same self-test.

## Threat model

What the bench can read and what could go wrong, plainly.

- **The bench is a program you run as yourself.** `gbench` and its instance run with your user's permissions: a compromised build could read any file your user can. That is why the install is pinned, the binaries are checksummed and published with provenance, and the capture hook is readable before you install. The binary does not read a `.env` or `bunfig.toml` from your project, and its instance runs in `~/.graph-bench`, not in your project.
- **Your API key.** `gbench resend` sends with `GBENCH_ANTHROPIC_API_KEY` from the environment of the shell that runs the send, else from a `.env` you write yourself for the project in the bench's home (`gbench doctor`'s last line says where), carried with that send only. In that file the key is out of your repository and of the system's environment, which every process reads; an agent running as you can still open it, as it can your app's env file, so give it a key with a spending limit. A call lab's Run on the page sends with your app's own `ANTHROPIC_API_KEY` (and `ANTHROPIC_BASE_URL`), or the names your `gbench.json` gives them (`{ "lab": { "key": "MY_API_KEY", "base url": "MY_BASE_URL" } }`), read from the env file your `langgraph.json` names when the page asks whether Run can go and again at each press, and never kept. The bench writes neither to a file. Your server's own key stays in its env file: the hook redacts it from headers but sits inside the process that holds it.
- **What the hook can see.** Inside your server's process it sees every model call in full, request and response, and whatever your code puts in them: user messages, customer data, secrets pasted into a prompt. It writes the bodies as they are and the headers by allowlist. A hook is code running in your server: read it (a few short files), keep it to development, and turn it off with `gbench capture off`.
- **What an agent or a judge reads leaves with it.** When a coding agent reads a call with `gbench show`, the prompt, the tool results and the answer become part of that agent's context, and so of whatever service the agent runs on. The same goes for an experiment's judges: each reads outputs of your graph, recorded or replayed, and what your reader adds to them. Capture a development server fed with data you would let that agent read, and `gbench purge` afterwards.
- **Local files.** The records and captures are readable by your user only (mode `0700`/`0600` on POSIX; on Windows, your profile's own access rules). Anything else running as you can read them.
- **The page and the instance.** They listen on the loopback only (`127.0.0.1`, and `::1` where the machine has it, so a browser's `localhost` answers at once); the page is a plain `http://localhost:<port>/`, with no token or session (a local tool); see [SECURITY.md](SECURITY.md) for the known limits and how to report a vulnerability privately.

## Requirements

Node ≥ 20 for a JS Agent Server (LangGraph's JS CLI), Python ≥ 3.11 with `uv` for a Python one; Bun ≥ 1.2 and git to build gbench from source. `GBENCH_ANTHROPIC_API_KEY` (and `GBENCH_ANTHROPIC_BASE_URL`, default `https://api.anthropic.com`) in the shell that runs `gbench resend`, or in the project's `.env` in the bench's home, and only for it; `ANTHROPIC_API_KEY` set on the example servers' own process only to run their graphs, never exported in an agent's shell (Claude Code takes it in place of the human's subscription); neither for `bun test` or CI.

## Connect your project

Run `gbench` from your LangGraph project's folder. It finds your `langgraph.json` (in that folder, then its parents up to the git root) and attaches by itself to the Agent Server you run from this checkout, on any port, the moment it answers; without one, to a server at `localhost:2024`. gbench never starts your server and writes nothing into your project.

**A server is already running**: `gbench` attaches and lists its graphs. It reads the machine's process list, so a server another checkout runs is never attached, and of several servers from one checkout none is: they are named. A Python server on Windows does not tell its folder unless started with `--config <full path>`; on another port than 2024 it is named only. Any other server: `gbench attach <url>`.

**A `langgraph.json` is there, nothing served**: `gbench` prints the project, its graphs and language, and `next:` the command that serves it. Run it in its own terminal; the bench attaches by itself as soon as it answers, no `attach` to type. `gbench doctor` lists what is wrong in the config, each problem with what to change.

| language                                  | start command                                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- |
| JS                                        | `npx @langchain/langgraph-cli dev --no-browser --no-reload --port 2024`                         |
| Python with `uv.lock` or `pyproject.toml` | `uv run --with "langgraph-cli[inmem]" langgraph dev --no-browser --no-reload --port 2024`       |
| Python otherwise                          | `pip install "langgraph-cli[inmem]"`, then `langgraph dev --no-browser --no-reload --port 2024` |

When the `langgraph.json` lives in a parent folder, the command starts with `cd '<folder>'; `.

A `langgraph dev` server is a process tree: stop the whole tree, not one PID. Serve it with `--no-reload` when an agent drives it: with reload on, a file watcher doubles the tree and its memory, and restarts the server on its own state writes (`.langgraph_api/`); the page then reads _reloading_ for those seconds and settles by itself.

**No `langgraph.json`**: the folder is an app project, an app that invokes its graphs in its own Node or Python process. `gbench capture on`, in the app's folder, prints how to start the app with the hook loaded (Node) or, once you say yes, writes the `.pth` into its virtual environment (Python); each invoke then appears as a run. For a Node app, `gbench record <your app's command>` does both in one line. Pass `{ metadata: { graph_id: "<name>" } }` when you invoke a graph to name it; unnamed runs show under `app`. Bun processes are not supported yet.

To serve the graphs with an Agent Server instead, add a `langgraph.json` beside the module that exports your compiled graph, then serve it as above.

JS, `src/graph.ts` exporting `graph` (the compiled `StateGraph`):

```json
{
	"node_version": "20",
	"graphs": { "agent": "./src/graph.ts:graph" },
	"env": ".env"
}
```

Python, `src/graph.py` exporting `graph`:

```json
{
	"dependencies": ["."],
	"graphs": { "agent": "./src/graph.py:graph" },
	"env": ".env"
}
```

The model key goes in the server's `.env` (`ANTHROPIC_API_KEY=...`), never in your agent's shell.

The bench's instance stops itself once unused: no page open, no verb in progress, and its server silent and nothing asked for 2 minutes (or nothing attached and nothing asked for 10 minutes; a refused verb is asked for too, but a line lacking the person's `--ok` is refused before any instance starts). The servers it runs an experiment's versions on stay up between two lines, so the next `gbench try` starts at once; they stop ten minutes after the last line at work, when the experiment ends, or with the instance, which stays until then. `gbench --stop` also ends those a killed instance left. Records stay on disk; the next `gbench` starts afresh. A newer `gbench` restarts an older instance; an older one refuses a newer instance: `gbench --stop`, then again.

### Settings

One optional file for each project, `gbench.json`, beside your `langgraph.json`: how a version is installed and served, how many replays go at once and how long each may run, how long captured calls stay, the price of a model the bench doesn't know (`prices`), the agent that judges (`judges`), what may be spent a day (`budget`, `"dollars a day"`, which `gbench budget` writes). `gbench doctor` says where it is and what it sets. A key's value never goes in it.

### Serving pitfalls

- **A factory export** (a function returning the graph) runs on every run and on every read (`threads.read`, `update`, `assistants.read`): keep it cheap and its topology the same each time. The server replaces its checkpointer and store.
- **Non-JS imports** (`.md`, `.typ`, `.ttf` read as text through a loader): set `NODE_OPTIONS=--import=<loader>` in the server's `.env`; the CLI hands that file to the server's process. Else an absolute `node_loader`, or bundle beforehand.
- **Peers and a local CLI**: `langgraph-api` 1.9.0 wants `@langchain/langgraph` ^1.4.18, `@langchain/langgraph-checkpoint` ^1.2.0, `@langchain/langgraph-sdk` ^1.12.0; a mismatch only warns. Install `@langchain/langgraph-cli` in the project, so `npx` runs it and one LangGraph copy serves your graph. `@langchain/protocol` drift may change event shapes: check one `gbench show <graph_id>/r1/0001` early.
- **Monorepos**: put `langgraph.json` in the package that owns the graphs; the CLI appends `.langgraph_api` to that folder's `.gitignore`. On a large workspace, schema extraction times out at 30 s (`LANGGRAPH_SCHEMA_RESOLVE_TIMEOUT_MS` raises it); only the schema views miss it.
- **The JS CLI's binary is `langgraphjs`**: a `package.json` script calls `langgraphjs dev`; `npx` resolves either name.
- **The peer check reads the serving package's own dependencies**: make `@langchain/langgraph-checkpoint` a direct dependency of the package that serves the graphs.
- **One LangGraph copy**: with pnpm, pin `@langchain/langgraph`, `-checkpoint` and `-sdk` through `overrides` if needed; `pnpm why @langchain/langgraph` must show one version.
- **`.langgraph_api`**, the JS dev server's working folder: on first start the CLI adds it to the serving folder's `.gitignore`, and only there. Add `**/.langgraph_api` to your formatter's and linter's ignores (`.prettierignore`, biome, eslint).
- **A step inside a subgraph** (`run --node` takes top-level steps only): register the subgraph as its own graph in `langgraph.json` (e.g. `"draft_phase": "<module>:draft_phase_graph"`), attach it, then `gbench run draft_phase --node write_summary --input-file <state>.json`. The refusal prints this as its `hint:`.
- **IPv6**: the JS CLI binds `[::1]`, so two servers can hold port 2024 at once, one on `127.0.0.1` and one on `[::1]`. Serve each project on its own port (`--port`).

## Building from source

```sh
bun install          # the workspace
bun test             # every workspace's tests
bun run typecheck    # tsc --noEmit in each workspace; bunx biome check . for lint and format
bun run build        # the page, then the gbench binary: dist/gbench (dist/gbench.exe on Windows)
GBENCH_BIN=dist/gbench bun test tests/compiled-binary   # the built binary takes nothing from a project's folder
```

The whole check in one command: lint, types and unit tests, the page's browser specs, the tests on the example servers, the slow tests, the binary and the npm packages. It takes its width from the machine's free memory (it waits for 8 GB and stops rather than leave under 5.5), and ends on each part's time and the failed tests by name:

```sh
(cd examples/js-graph && yarn install) && (cd examples/py-graph && uv sync)   # once
node tools/check.mjs                  # everything; --only code,served for some parts
node tools/check.mjs --again          # nothing changed since the last check: only what was red or not reached
node tools/check.mjs --since main     # what a change touches: the unit tests that import it, the specs and flows it changed
```

To install the tarballs this builds instead of the published packages:

```sh
bun run pack:npm                     # dist/npm/*.tgz: graph-bench's and the five per-OS packages, and SHA256SUMS
npm install dist/npm/graph-bench-<version>.tgz dist/npm/graph-bench-<os>-<cpu>-<version>.tgz
npx gbench --version
```

`bun run prove:npm` installs them into a scratch folder and runs `gbench` there, as the release workflow does on each OS.

Run it from your LangGraph project's folder: `gbench` starts (or joins) that project's instance and prints the page's plain address, `http://localhost:<port>/`, the same on every start; `gbench doctor --url http://localhost:2024` checks your Agent Server (and, per server, capture), and once a day asks npm whether a newer version is out (`GBENCH_NO_UPDATE_CHECK=1` turns that off); `gbench --stop` stops the instance. Every checkout of a git repository, its worktrees included, is one project: the records are shared, while the attached server, `@last` and `--stop` are each checkout's own. Every project on the machine is listed at one bookmarkable index, your own home's, `http://localhost:4174` (`GBENCH_PORT` moves it), with the app data's path and size and a "purge older than" for each project; any verb starts it, `gbench hub stop` stops it, `gbench projects` prints the same list, each project's size split into its records, captures, versions' worktrees, copies and the rest, with what goes on its own and when (how many worktrees there are, each going after 2 days unused, from which date; until when the gather and upgrade copies are kept); a home whose folder is gone stays listed as "folder gone", and `gbench projects --forget <key>` removes it, as the index's delete does: an empty one at once, one that still holds records only with the person's `--ok '<their words>'`. `GBENCH_HOME` moves the bench's own folder (default `~/.graph-bench`; another home has its own page addresses, and an index only on the port its `GBENCH_PORT` names, never 4174) and `GBENCH_NO_HUB=1` starts no index: our own tests and checks use `GBENCH_HOME=~/.graph-bench-test`.

## Dev loop

For contributors. From the repo root, one command, one fixed URL: `http://127.0.0.1:2190/`. It is bound to the loopback only, like every bench page. It opens the URL in your browser on first start; `--no-open` skips that.

```sh
bun run dev:field                        # a read-only viewer of one records folder (default: the field project's instance home)
bun run dev:field --records <folder>     # another folder; or {"records": "<folder>"} in .dev-field.json at the repo root (gitignored)
bun run dev:field --examples             # a read-write dev instance over the example Agent Server and the Anthropic stand-in
bun run dev:field feed [agent|thread|steps|state|client|fail|nested|wide|lab|experiment|down|notserved|all]   # scripted runs; the page fills on demand
```

- **Hot reload**: a change under `apps/page/src` shows in the browser within seconds, with no build. A change under `apps/gbench/src` restarts the dev instance, and the URL keeps working.
- **The viewer** (the default) follows the records live: new runs, calls, captures and custom events appear within about 2 s. It reads a snapshot, never the folder itself: every 1.5 s, if the source changed, it takes a consistent copy of `records.sqlite` with SQLite's online snapshot (`VACUUM INTO`) through a connection opened read-only, into a scratch folder under `.dev-field/`, and the page reads the copy. If a read-only open is not possible (the `-wal` or `-shm` is absent, or SQLite refuses), it copies `records.sqlite` and `-wal` instead, retrying when a size changes mid-copy. It opens only the folder you gave it, and never writes there: no checkpoint, vacuum, migration, temp file. (A WAL reader marks itself in the existing `-shm` index, which SQLite does for every reader; no data changes.) It never attaches to, probes or sends to an Agent Server (port 2024 included): the viewer has no run, resend, attach or verb at all, and the page shows a `dev viewer · read-only · <folder>` bar. `tools/dev-field/source.test.ts` proves the source's bytes are unchanged and that the source is opened in one place, read-only.
- **Why it is not in the release**: it lives in `tools/dev-field/`, which no build, package or import of `apps/gbench` reaches (`release/npm/not-shipped.test.ts` asserts it, and that `examples/` is not packed). The release binary has no viewer mode, flag or environment variable that could switch one on.
- **`--examples`** starts, as children of the command: the stand-in (2194), the Python example server (2193; it needs `uv sync` in `examples/py-graph`), a normal instance from source in a home of its own under `.dev-field/` (2192), and the page (2190). It turns exact capture on for the example project (its `.venv` and `.env`; `capture off` runs again at Ctrl+C), so calls are `exact`. The model key is a placeholder given only to those children. The five dummy workflows in `examples/py-graph/src/dev/` (in-memory checkpoints, inputs from their `fixtures/`) are what `feed` runs: `agent` (a tool loop, two tools, a cached system block), `thread` (a chat over 3 turns, messages plus a counter), `steps` (plan, a fan-out of three, a review subgraph, write; `fail` makes it fail), `state` (keyed objects, a long text, an object whose keys change, a scalar, an internal channel), `client` (custom events, a change with and one without a state write, and an interrupt then a resume), and `wide` (27 nodes, so the drawing overflows). `feed experiment` runs experiments on the JS example by the CLI, judged by a script; `feed notserved` re-points a graph to a server that does not list it. `examples/COVERAGE.md` maps each screen and verb to the scenario that shows it.
- **Stop**: Ctrl+C. It stops what it started, each by its PID and process tree, and nothing else.

## Working with gbench

What an agent works with, in the words the CLI and the page use:

- **run**: one execution of a graph on the Agent Server, addressed `<graph_id>/<run>`: `r<n>`, its label, or `@last` (`research_py/r2`).
- **call**: one model call inside a run, addressed `<graph_id>/<run>/<call>[:<block>]` (`research_py/r4/0004`); `gbench show <call>` prints its request as one context, block by block, and its answer.
- **state**: what a run's checkpoints hold, read with `gbench show`: `<graph_id>/<run> --state [--all]` lists the channels the run changed, ranked (`--all` lists every channel); `<graph_id>/<run> --changed <path>` lists every step that changed a path, its writer and the change; `<graph_id>/thread:<id> --channel <c>` lists every write of one channel over a thread's runs, each once.
- **lab**: a call taken out to experiment on, its request as plain files in a folder of its own (`gbench lab <call> --as <name>`), addressed `lab:<name>`. A replay's call is taken out the same way (`gbench lab exp:<n>/<version>/<case>/<replay>/<call> --as <name>`). The page shows what the model read and what it answered, one call over the whole width or two side by side (`--beside <lab>`, `--alone`), and its Run sends a context again, 1 to 50 times, within the budget. A request your app sent outside the graph server can be imported as an exact lab: `gbench lab --from-request <request.json> --as <name>` (a Messages request body; its `stream` is set by the bench, headers are not carried). A set of cases is kept as tagged labs: each run, your code rebuilds each request and imports it again (`--from-request <file> --as <case> --tag draft`; into a lab that exists it is the next variant), then `gbench resend --tag draft --n 5` sends them all as one priced batch, and `gbench show tag:draft --out draft.json` gives your own grader every answer.
- **variant**: the lab's files as edited, sent with `gbench resend <lab>`, addressed `v:<variant>` (`v:warm-2`), a try `v:<variant>/t:<n>`, an ask `v:<variant>/t:<n>/ask:<k>`.
- **round**: one send of a variant, its tries, its answers and its cost, read under its variant.
- **experiment**: one file says what it is: what the person wants to see, the graph or the step to improve, and, once outputs were read, the criteria a version should be better on and those it must not get worse on (`gbench start --help` shows it whole). `gbench start <file>` opens it on today's commit and sends nothing: a goal and a graph are enough. The file lists its cases by name, each with what it should show (`cases: refund-refused: { shows: "a refund past its 30 days" }`), before anything runs; run the graph for one, then `gbench case refund-refused <graph>/<run>` says that this run is that case. Only a run named so is a case: every other is kept, and counts nowhere. `gbench case` alone lists the cases, those with no run yet, and the latest threads no case names. A name belongs to its graph, so the next experiment that lists it finds it filled, and says so. The same line again goes on; after `gbench finish` it opens a new one. Quote what starts with `@` (`'@last'`, `'@example'`): PowerShell reads a bare `@` as a splat.
- **version**: a commit. `gbench try <folder>` takes the folder's last one as the next version (`v1`, `v2`, named by its subject; the original keeps its name), replays it on as many cases as `--cases <n>` says, those with a run in the file's order, or on the cases named (more later sends only those added), the original on the same cases the first time they are used, has it judged against the original (or the version `--against` names) and says what came of it: better, worse or can't tell by its interval, on however few cases; change, commit and the same line make the next one. The bench replays from a worktree of its own, its packages installed from the project's lockfile (another install is named in `gbench.json`, `versions.install`; `"none"` installs nothing), so one folder is enough and may be edited meanwhile, and a version can be replayed again after its branch is gone. `gbench show <version>` says the verdict again, `gbench show <version>/<case>` shows one case whole, its replays and each model call behind them. `gbench finish` ends the experiment and writes the report on what is in, sending nothing; `gbench finish <version> --confirm --cases <n>` checks a version on cases no version has run on, and the experiment goes on: confirmed, not confirmed or can't tell, by the criterion it was better on, one that must not get worse and did named beside it. No step waits for another: a line typed while one is at work begins at once, the other is left as it is, its answers kept, and `gbench try <version>` picks it up.
- **record**: the bench always records while it runs: every run of its attached servers, for every checkout. `gbench record <app command…>` runs an app that invokes its graphs in its own Node process with the hook loaded; the hook keeps its runs whether the bench runs or not, and the bench reads them at its next start. `record`, doctor and the brief say whose runs are kept, and `(no hooked app running)` while no hooked process writes. The app's whole process tree ends with the record, a server it started included, and the record ends when the shell that launched it is gone. `gbench record` alone says what was recorded and the runs that can fill a case. `gbench.json`'s `store.seed` scopes what a case's store is seeded with, a list of namespaces whose `{<path>}` names a dotted path into the input (`["documents", "{owner.person}"]`, `{items.0.id}`) or `{configurable.<key>}` the run's config; a run where it resolves to nothing takes the default seed, and `gbench record` and `gbench try` say in how many runs.
- **feedback**: a note an agent leaves about `gbench` itself, where it got in the way: `gbench feedback "<what happened, what you did instead, what would be better>" --kind <bug|friction|idea>`. It is kept in one file of the bench's home, `feedback.jsonl`, whatever the project, and nothing is sent. Paths, keys, email and web addresses, and the names the project's records hold are taken out before it is written, and the answer says what was; a cleaning can miss something. The page lists the notes under **Agent feedback**. `gbench feedback list` lists them too, `gbench feedback report <n>` gives the text and a link that opens it as a public issue, which you send or not, and `gbench feedback close <n> "<why>"` ends one.
- **capture**: the opt-in that records every model call exactly as sent and received (`gbench capture on`, see [What capture records](#what-capture-records)); every call carries `capture: exact|stream|state` (in `show` and `--json`): `exact` when the hook captured it, `from stream` when only the stream's view of it exists, `from state` for an outside run read from its state, and a lab from a call that is not `exact` says which parts of its request are unknown. `gbench purge [<graph_id>|<graph_id>/<run>|<graph_id>/thread:<id>|exp:<n>] [--all]` deletes what it recorded (`--all` takes no target).
- **verdict**: each criterion on its own, never one overall winner: better, worse, same, or can't tell, one that must not get worse by the same rule, with what could still hide; how sure that is; the cases to look at.
- **judge**: a fresh one per file, blind to which side is new. `try` and `finish --confirm` start the project's judging panel when it isn't up (`gbench judge --panel` by hand): an agent process of its own, Claude Code or the command `gbench.json` names (`judges`), sealed from the session that experiments, in the folder `experiments/judging-panel` and under the `settings.json` gbench writes there. It launches a judge orchestrator for each experiment with files waiting, and that one the judges. A CI run, or one with `GBENCH_NO_HUB=1`, starts none. An orchestrator runs `gbench judge`, which refuses anyone else: it is handed each file once, and ends once every file is answered, `nothing left to judge`, exit 0. Each answer line says `"read":"whole"` only if the judge read every line of its file, else `"read":"partial"`: a partial answer is not counted, and its item is handed out again, smaller. A comparison's files sit in `projects/<id>/judges/compare-<n>/` under the bench's home (one begun by an earlier version goes on in the home's `judges/<project>/compare-<n>/`), with `compare-<n>.md` beside that folder, its setup (the two versions, the cases, and what each criterion's judges read) for whoever reads the folder.
- **calibration**: once there are enough pairs, the page offers them to the person to label, blind; `gbench show <version>` then says how far each judge agrees with them. Nothing waits for it.
- **budget**: what the project may spend a day, in the person's words (`gbench budget 15 --ok '<their words>'`), and more for one day (`gbench budget --extend 10 --ok '<their words>'`), what each day went on by month (`gbench budget --month 2026-12`); it is checked before every paid send, what is left pays for any experiment, and it starts again at midnight.

The loop an agent runs: **run → show → start → case → try → show → finish**. Run the graph and read its calls; write the experiment's file, its cases listed, and start it; run the app once for each case and name the run; read the original's outputs (`gbench try original`); then change the code in a folder of its own, commit, try it on a few and read what it is better and worse on; more cases when the answer is worth more; finish. Nearly every answer ends with a `next:` line, the command that comes next, runnable as printed; a `hint:` line says what to do where no one command does it.

`gbench resend` sends from the instance with `GBENCH_ANTHROPIC_API_KEY` to `GBENCH_ANTHROPIC_BASE_URL` (default `https://api.anthropic.com`), read from the shell that runs the send, else from the project's `.env` in the bench's home, and carried with it (the bench itself holds no key); the bench never reads `ANTHROPIC_*` from your shell, which an agent's own harness takes. The one other send is a call lab's Run on the page: it uses the app's own `ANTHROPIC_API_KEY` from the env file its `langgraph.json` names, read when the page asks whether Run can go and again at each press, and never kept.

Exit codes, the same for every verb:

| code | meaning                                                           |
| ---- | ----------------------------------------------------------------- |
| 0    | done                                                              |
| 1    | failed                                                            |
| 2    | refused                                                           |
| 3    | not finished: run its `next:` line (a run's: `gbench wait <run>`) |
| 4    | no progress                                                       |
| 5    | unreachable                                                       |
| 6    | interrupted                                                       |

`gbench --help` gives the table and the address forms; each verb's `--help` ends on the codes it gives.

Every verb takes `--json` (compact unless `--pretty` or a terminal) and `--help`.
