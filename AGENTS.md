# AGENTS.md

Conventions of this repository: the decisions a fresh agent would otherwise guess differently. What a tool enforces lives in the tool (`biome.json`, `tsconfig.json`, the tests); a rule here needs judgment.

A rule may be deviated from at a specific site with a comment beginning `AGENTS EXCEPTION (rule N):` and the reason; without one, deviation is a review finding, and so is a marker whose reason does not hold. A decision made during a session that would pass the `write-conventions` skill's five filters is said in chat before the session ends, and written here only on the person's yes.

## Architecture (context you must not break)

A Bun workspace. `apps/gbench` is the CLI and the instance, one `bun build --compile` binary per OS; a folder's instance listens on 127.0.0.1 at a port in 47100–47599, its realpath hashed (grounding#D19). Every verb but `doctor`, `capture` and `--stop` goes from `main.ts`, parsed by its row in `lib/verb-table.ts`, to the instance's control API (`Instance.call`), whose route table hands it to the feature that answers it (see-graph#D11, #D39). Its features: `instance/` (the process, its APIs, the 1 s watch of every attached server and the judge watch that reads judges' answer files in; the page's read routes; the page writes only the Record switch and the Calibration screen's labels, node-replay#D14), `records/` (the project's records: one SQLite database per folder, `~/.graph-bench/projects/<hash(realpath)>/records.sqlite`, the instance its only writer, see-graph#D10; schema 6 added `captured_calls`, the hook's exact requests and responses, capture-hook#D24; schema 9 holds node replay's cases, versions, samples and their calls, experiments, comparisons and judgements, calibrations, notes; the old experiment tables are dropped, their data not migrated, node-replay §5), `discovery/` (attaching, reachability, the brief), `doctor/`, `capture/` (the CLI's `gbench capture`: `on`, `off`, `--dry-run`, `--retention`, writing the hook's loading lines into the project's env file and virtual environment, capture-hook#D10, #D20, #D21; the hook's own sources, `capture/node/capture.mjs` and `capture/python/graph_bench_capture.py`, live in `apps/gbench/capture/`, are dependency-free, embedded in the binary and copied to `<home>/capture/<version>/`, capture-hook#D1, #D19, and write JSON lines per process to the folder's capture folder, `capture/FORMAT.md`), `lab/` (the call lab, a scratch pad never part of an experiment or a keep, node-replay#D8: `gbench lab` writes a call's request as files, `resend` sends them through `packages/anthropic`, `show`'s `lab:` and `v:` forms, call-labs#D9; it imports nothing of `experiment/`, `compare/`, `replay/`), `calls/` (a run's trace, its model calls and tool calls, never its custom events, which are `client/`'s; and the model calls the hook captured: it reads the hook's files into `captured_calls` (intake, retention at the instance's start, the join to the stream's calls by run, namespace and node, `gbench purge`, capture-hook#D6, #D14, #D23)), `cost/` (prices and a run's cost; the project's one spending cap, `gbench budget`, checked before every paid send, node-replay#D17), `cases/` (a case is a recorded node input: the node's `task_io` input, the run's configurable and start time, one subgraph level down at most; `lab --from-runs <graph_id> --node <node>`, node-replay#D4, #D6), `versions/` (a version is code at a commit, a worktree or the pinned original, any git ref, served by its own Agent Server on a free port, installed once per lockfile, as `gbench.json`'s `versions` says or, with none, by the project's own defaults, the checkout's HEAD the original until one is pinned; it imports only `lib/`, `records/` and `packages/*`, node-replay#D1, #D2, #D3, #D7, #D18), `replay/` (one sample: a case replayed on a version's server, its state written as the node's predecessor and run with `interrupt_after`, optionally `--through` a later node, every call recorded; `gbench replay` outside an experiment is scratch, node-replay#D5, #D9), `experiment/` (rebuilt on node replay: the draft and its wizard, cases → versions → rubric → mandate → start, each step closed by the person's ok in their words; the mandate's gate before every round; rounds of samples on versions through `replay/`, the original's samples reused while its commit is unchanged; notes, export, decide, keep and confirm, `human` and `wait @exp`; it never imports `lab/`), `compare/` (rebuilt: two versions of an experiment judged blind per criterion of its rubric, pairwise, single and programmatic graders, on the nodes each names; verdicts per criterion with intervals never zero-width and no overall winner, per-case paired differences, node-replay#D16; self-check, calibration and golden samples; it reads the experiment, never writes it). `apps/page` is the React page the instance embeds and serves; it reads only the instance. `packages/langgraph` is the Agent Server client in LangGraph's words: `agent-server/` (`ServerConnection`, assistants, graph, schemas) and `runs/` (threads, a run's stream and its join, runs, interrupts). `packages/anthropic` is the bench's own client of Anthropic's Messages API, in Anthropic's words, importing nothing of the workspace (call-labs#D10). `packages/contracts` holds the types the CLI, the instance and the page share: the control API's `VerbRequest` and `VerbAnswer`, the read API's states (`InstanceState`, servers, graphs, runs, Activity, the experiments overview, the start wizard, a comparison's detail) and the live feed. `examples/` (plain LangGraph projects, each serving `agent_*`, `research_*`, `review_*` and the state fixture `nested_*`) sits outside the workspace, Biome, `tsc` and `bun test`. The probes behind the probe references are at tag `probes-archive`.

## Layout

1. **MUST name folders after the product's features, the same name in `apps/gbench/src/` and `apps/page/src/` (the product map below), each with `index.ts` as its only entry; `lib/` holds only what names no product concept.** Layer folders (`cli/`, `services/`, `utils/`) hide where a feature lives. Plan `grounding#D13`, the map `calls#D27`; `tests/conventions/layout.test.ts` reads its folders from the map, so a new feature folder is a new row here first.

   **The product map**: each product area and its folder on each side (— where a side has none).

   | Product area                                                 | `apps/gbench/src/` | `apps/page/src/` |
   | ------------------------------------------------------------ | ------------------ | ---------------- |
   | attach and reachability                                      | `discovery/`       | —                |
   | runs                                                         | `runs/`            | `runs/`          |
   | recording: the Record switch, recordings                     | `recording/`       | `recording/`     |
   | calls                                                        | `calls/`           | `calls/`         |
   | the client: input, custom events                             | `client/`          | `client/`        |
   | cost, the project's spending cap                             | `cost/`            | `cost/`          |
   | cache                                                        | `cache/`           | `cache/`         |
   | a graph's state, as it changed                               | `state/`           | `state/`         |
   | the call lab: a scratch pad                                  | `lab/`             | `lab/`           |
   | the experiment                                               | `experiment/`      | `experiment/`    |
   | versions compared, judged blind                              | `compare/`         | `experiment/`    |
   | versions: code at a commit, served by its own Agent Server   | `versions/`        | —                |
   | cases: a recorded node input, replayed                       | `cases/`           | —                |
   | replay: one case on one version, its sample                  | `replay/`          | —                |
   | doctor                                                       | `doctor/`          | —                |
   | exact capture                                                | `capture/`         | —                |
   | the person's LangGraph project                               | `project/`         | —                |
   | the records                                                  | `records/`         | —                |
   | the instance                                                 | `instance/`        | —                |
   | the index at localhost:4174: every project home, purge       | `hub/`             | `hub/`           |
   | the frame: sidebar, top bar, tools                           | —                  | `shell/`         |
   | the graph                                                    | —                  | `graph/`         |
   | what needs the person's attention                            | —                  | `attention/`     |
   | the theme                                                    | —                  | `theme/`         |
   | names no product concept                                     | `lib/`             | `lib/`           |
   | the dev loop (`tools/dev-field/`, top level, never shipped)  | —                  | —                |
   | the dev loop on a git ref (`tools/dev-loop/`, never shipped) | —                  | —                |

2. **MUST keep `packages/langgraph` in LangGraph's own words (Agent Server, assistant, thread, run, stream) and `packages/anthropic` in Anthropic's (Messages API, message, usage), naming nothing of graph-bench's surfaces; `packages/anthropic` imports nothing of the workspace; `packages/*` import no `apps/*`, and `apps/page` imports no `packages/langgraph`.** The page reads only the instance; the client stays publishable on its own.
3. **MUST NOT couple graph-bench to the project it attaches to: nothing in the workspace imports `examples/`, and the examples import nothing of the repository.** graph-bench attaches by URL and the Agent Server's API and streams, as LangGraph Studio does; an example that leans on our code proves nothing about a stranger's project.

## Deciding what to build

0. **MUST NOT build a feature before real work with the released version calls for it: fix and simplify what blocks real use; design new capability only from what real use and its data show.** A feature designed ahead of use is a guess, and a guess shipped becomes something to maintain. Real work on a real project (the first is the field project) comes first; its experiments and their data decide what is redesigned next. A design made early (a prototype, a plan) is parked as a reference, not built. The person, 2026-12-06.

0b. **A release candidate MUST be field-verified on a real project's graph (the field project first) before it ships; the field's findings rank the backlog.** The person, 2026-12-06.

0c. **Every screen a plan builds or changes has a prototype story as its spec; the GUI verifier compares each screen and its named components against it; a drift is allowed only where the design is not feasible or another way is better, and the prototype is updated first.** Plan `one-design#D1`.
0d. **graph-bench is a local tool: no security layers and no guard rails against the person or the agents using it** (no page token, no Host/Origin checks, no read-only snapshots, no permission hardening). The page is display-only by design. What stays is invisible: captures leave out the auth header, and the bench sends with its own key variable. The person's decision, 2026-12-10.
0e. **Our own runs of gbench never write the person's `~/.graph-bench`.** Test harnesses use a temporary home (`HOME`/`USERPROFILE`) and `GBENCH_NO_HUB=1`; every other run of ours (a verifier's pass, a builder's or fork's live check, a run by hand) sets `GBENCH_HOME=~/.graph-bench-test`, the one test home, and `GBENCH_NO_HUB=1` (or a `GBENCH_PORT` of its own), so the person's index on 4174 lists only real projects. Only the dev loop's client runs on the real home. The person's decision, 2026-12-10.
0f. **The bench serves the agent first, then the person.** Nothing made for the page may slow a command, lengthen or change an output the agent uses, or ask the agent to work differently: the page adapts to how the agent works. A page change is measured with the page open during a batch: commands stay as fast as with it closed. The person, 2026-12-14.

## Making things

4. **MUST scaffold every project, package and tool with its own CLI (`bun init`, `bun init --react`, `bunx @biomejs/biome init`, `bunx create-playwright`, `langgraph new`), reading its `--help` first, then adjust; never hand-write a scaffold.** A hand-made scaffold drifts from what the tool's makers maintain. Plan `grounding#D8`.

## Running things

5. **MUST bound every wait (a poll, a server start, a `gh run watch`) by a limit that ends in a clear error; no loop on a marker file.** An unbounded wait holds an agent for ever when the thing it waits on crashed.
6. **MUST stop only processes you started, by their PID; never by name or pattern (`pkill node`, `taskkill /IM bun.exe`).** Several agents and the person's own servers share the machine; a pattern kill takes theirs down.
7. **MUST NOT write a model key (`GBENCH_ANTHROPIC_API_KEY`, the bench's own; `ANTHROPIC_API_KEY`, the examples'; `LANGSMITH_API_KEY`) into any file; read it from the environment, and keep it out of `bun test` and CI.** The bench reads only `GBENCH_ANTHROPIC_*`: `ANTHROPIC_*` in an agent's shell is taken by the agent itself. A committed key is leaked; a test that needs one fails on every clean machine.
