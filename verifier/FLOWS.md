# Flows

The catalogue of verification walks (verifier-kit "FLOWS.md format"). It is the one owner of the walk steps: the verify skills keep how to judge, this file keeps what to walk. Read [README.md](README.md) first.

**One verifier walks a flow whole.** It runs the CLI steps and looks at the page for the same flow, so cause and effect stay in one head. It reads the page through the Playwright accessibility snapshot, and takes a screenshot only for what is visual (layout, contrast, cuts).

## Format

```text
## F-<id>: <title>
- **Covers:** <verbs, page views>
- **Env:** prepared | fresh | upgrade · **Fixtures:** <names from env.json's fixtures>
- **Steps:** <what the agent or person does, as a user>
- **Judge:** <what "done as specified" means; AGENTS.md rule, prototype or checklist step named>
- **Surfaces:** <source globs, for select.ts>
- **Scripted:** <test path, if T135 scripted it; the walk then only judges what a test can't>
```

- **Steps** are a user's acts, typed in the env's shell with `gbench` as `env.json` gives it, in both shells (sh, Windows PowerShell 5.1) unless the step says one.
- **Fixtures** are keys of `env.json`'s `fixtures` (`runs`, `experiments`, `labs`). Read the address from there, never guess it. A missing fixture is the setup seat's to make: ask it, never make one yourself.
- **Surfaces** are globs over the repository's paths (`**` any depth). `bun verifier/select.ts <base>..<head>` prints the flows a change touched. A _Breadth_ flow is walked on every full walk, and on a range when its surfaces match.
- **Scripted** tests run in the suite (`GBENCH_STUB`, `GBENCH_EXAMPLE_JS` set). A walk does not repeat what they assert, only what they can't (the look, the words read as a newcomer, the page).
- **C1 n** is step n of [regression-checklist.md](regression-checklist.md). A step that once passed and fails now is a regression. Round ids (V2-3, m8, c1v1-1) are traces of the finding a line came from; the behaviour is said in words beside each.
- **Prototypes** are in `%USERPROFILE%\charrette_appdata\docs\graph-bench\`, opened from disk: layout, content and look, never a pixel match.

## Groups

| Group                 | Flows                                                                           |
| --------------------- | ------------------------------------------------------------------------------- |
| Init and status       | F-init-fresh, F-upgrade, F-status                                               |
| Runs and tools        | F-run-tools, F-live-banners                                                     |
| Recording and store   | F-record-server, F-record-app, F-seeded-run, F-store-view                       |
| Experiments and labs  | F-experiment-whole, F-experiment-app, F-experiment-call, F-reader-reask, F-labs |
| Money and rate limits | F-budget-cap, F-429                                                             |
| Data management       | F-purge, F-projects-gather, F-hub-index                                         |
| Web guards and keys   | F-http-guards, F-no-key                                                         |
| Breadth               | F-next-lines, F-shells, F-page-sizes-themes, F-keyboard                         |

A full walk splits the groups among two or three verifiers, each walking CLI and page for its own flows. One more pass judges the page's design alone (F-page-sizes-themes, F-keyboard, fidelity to the prototypes), with no CLI.

## F-init-fresh: the newcomer with only the skill

- **Covers:** the plugin's skill as a newcomer's agent reads it; the packed candidate's install; bare `gbench`, `doctor`, `attach`, `record`, the first run; the page's first open (no-graph-yet, start-command).
- **Env:** fresh · **Fixtures:** none (the env holds `fresh.project`, `fresh.plugin`, `fresh.candidate`, `fresh.install`).
- **Steps:**
  1. Read only `fresh.plugin`'s skill (its SKILL.md and what it links), as an agent that never saw graph-bench.
  2. In `fresh.project`, run `fresh.install`, then each command the skill gives, in its order, as printed: serve the graph, bare `gbench`, `doctor`, record, a first run on the stand-in.
  3. Open the page address bare `gbench` printed. Follow its first `next:` lines until a run shows with its calls.
- **Judge:** the newcomer reaches a recorded run with no step outside the skill and the outputs. Every `next:` runs as printed. Nothing is written into the project but what the skill says (`git status` before and after). The skill's npx lines run the candidate (the env rewrote them in the plugin's copy: `fresh.skillOnCandidate`); every line the bench prints back runs the candidate too, never `graph-bench@<version>` from the registry. Init is the product here, so the verifier runs it: the one exception to "never set up". Before the release, the bench's own `next:` lines name `npx -y graph-bench@<candidate version>`, which is not on npm yet: expected, not a finding.
- **Surfaces:** `apps/gbench/src/main.ts`, `apps/gbench/src/capture/**`, `apps/gbench/src/project/**`, `apps/gbench/src/discovery/**`, `apps/gbench/src/doctor/**`, `apps/gbench/src/instance/cli-status.ts`, `apps/gbench/src/lib/bench-home.ts`, `apps/gbench/capture/**`, `release/npm/**`, `apps/page/src/shell/no-graph-yet.tsx`, `verifier/env/fresh.ts`
- **Scripted:** none.

## F-upgrade: a home made by the previous release

- **Covers:** the candidate on a home the previous release made: the records upgrade, the restart line, an app hooked by the old build, the gather.
- **Env:** upgrade (`fresh.ts --from 0.2.2` until 0.3.0 is on npm: a home made by that release, its runs recorded and the app it hooked still running) · **Fixtures:** old-run-1, old-run-2, old-run-3.
- **Steps:**
  1. Before: `upgrade.oldGbench` with `projects`, `show agent_js` and `record`: the counts of runs and calls.
  2. The candidate's bare `gbench`, then `doctor`, then the page.
  3. The counts again with the candidate; restart the old app as its line says.
- **Judge:** the records are upgraded and nothing is lost (the counts before and after are equal). The restart line after an upgrade is in the product's words (T103). The old build's hooked app is named with its restart line in bare `gbench`, `doctor` and the page (T132). The gather runs once, never again on the next verb.
- **Surfaces:** `apps/gbench/src/records/records-schema.ts`, `apps/gbench/src/records/copy-before-upgrade.ts`, `apps/gbench/src/records/gather-checkouts.ts`, `apps/gbench/src/capture/version-hook.ts`, `apps/gbench/src/capture/pinned-hook.ts`, `apps/gbench/src/capture/restart-lines.ts`, `apps/gbench/src/instance/instance-version.ts`, `apps/gbench/src/doctor/newer-version.ts`, `apps/gbench/src/versions/data-version.ts`, `apps/page/src/shell/gathered-banner.tsx`, `apps/page/src/shell/activity-panel.tsx`, `apps/page/src/lib/line-with-links.tsx`
- **Scripted:** none.

## F-status: bare gbench and doctor

- **Covers:** bare `gbench`, `doctor`, `doctor --url`; the page's sidebar servers, server row and its tooltip, the record banner, sources status.
- **Env:** prepared · **Fixtures:** app-intake.
- **Steps:**
  1. Bare `gbench`: the whole status (hook build, instance, recording, pool, experiment, judge files, budget).
  2. `gbench doctor`; `gbench doctor --url <the py port>`. Ask the setup seat to stop a server; both again.
  3. On the page: the server rows, their tooltips and the record banner beside the CLI's lines.
- **Judge:** C1 1: both a record-served JS server and a `--config` Python server are found. The capture line is the same in bare `gbench`, `doctor`, the record banner and the page, for an app under `record` and for a hooked server (T132). A server row and its tooltip say the same thing (V2-3). A server that is only down is said down, not failed (V2-17). A graph up whose last run failed reads `last run failed` on its rail row, the graphs tooltip and the switcher, never a bare `down` beside the CLI's `up`; a graph whose server is down reads `its server did not answer`, `not served now` being an up server's graphs it no longer lists (V3-1, IS-3). A graph whose down mark its server's silence set (a restart, a server that stopped answering) reads `its server did not answer` there, never `last run failed`, its runs whatever they were, even while the page's last state read still says up (V3-13). With judge files waiting, the next line is `gbench judge` (m8). Exit 0 when all are up, 5 when any is not.
- **Surfaces:** `apps/gbench/src/instance/cli-status.ts`, `apps/gbench/src/doctor/**`, `apps/gbench/src/discovery/**`, `apps/gbench/src/recording/**`, `apps/gbench/src/capture/capture-text.ts`, `apps/gbench/src/capture/capture-state.ts`, `apps/gbench/src/instance/server-watch.ts`, `apps/page/src/shell/server-*.ts`, `apps/page/src/shell/serving-state-words.tsx`, `apps/page/src/shell/rail.tsx`, `apps/page/src/shell/graph-mark-words.ts`, `apps/page/src/recording/**`
- **Scripted:** none.

## F-run-tools: a run's six tools

- **Covers:** `run`, `wait`, `resume`, `show <run>` (`--state`, `--client`, `--cost`, `--cache`, `--checkpoints`), `show <call>`, a block; the page's Client, State, Calls, Graph, Cost and Cache tools, run picker, run header.
- **Env:** prepared · **Fixtures:** agent, thread, steps, state, client, nested, wide, refusal, capture-off, fail.
- **Steps:**
  1. For each fixture: `gbench show <run>`, then the call its `next:` names, then a block of that call.
  2. `show <run> --cost` and `--cache` on `agent` and `thread`; `--state` on `state`; `--client` on `client`, then `resume` it.
  3. On the page, open each run and go through its tools (`1`–`6`). Compare each figure with the CLI's.
  4. `nested`: the nested output and node paths (T134). `wide`: zoom and minimap. `refusal`: the stop mark. `capture-off`: capture `exact 0/1`. `fail`: the failed banner.
- **Judge:** the page's figures equal `gbench show`'s (C1 15, `docs/parity.md`). The header names the run that is open, never another run's (V2-26). A run with one call never says "0 of 1 node ran". `examples/COVERAGE.md` names what each fixture must show. Prototype: `2026-12-03-graph-bench-views.prototype.html`, the frame and tools as redrawn in `2026-12-13-graph-bench-redesign.frozen\2026-12-13-graph-bench-redesign.prototype.html`.
- **Surfaces:** `apps/gbench/src/runs/**`, `apps/gbench/src/calls/**`, `apps/gbench/src/cost/**`, `apps/gbench/src/cache/**`, `apps/gbench/src/state/**`, `apps/gbench/src/client/**`, `apps/gbench/src/records/calls-records.ts`, `apps/gbench/src/records/state-records.ts`, `packages/langgraph/**`, `apps/page/src/calls/**`, `apps/page/src/cost/**`, `apps/page/src/cache/**`, `apps/page/src/state/**`, `apps/page/src/client/**`, `apps/page/src/graph/**`, `apps/page/src/runs/**`, `apps/page/src/shell/run-header.tsx`
- **Scripted:** none.

## F-live-banners: restart, disconnect, a run followed live

- **Covers:** the page's restart and disconnected banners, Activity, a run followed while it runs.
- **Env:** prepared · **Fixtures:** agent.
- **Steps:**
  1. Hold the page on `agent`'s run. Start a new run of its graph with `--background`; watch it appear and fill.
  2. Ask the setup seat for `restart --code`; watch the restart banner, then the page come back.
  3. Watch Activity through both.
- **Judge:** C1 17: the restart and disconnected banners show and clear, and the console stays quiet. Nothing the person opened closes or moves. Activity never shows "thread:undefined", nor "restarting…" when only the app ended.
- **Surfaces:** `apps/page/src/shell/restarted-banner.tsx`, `apps/page/src/shell/bench-connection.ts`, `apps/page/src/shell/use-bench-connection.ts`, `apps/page/src/shell/use-restart-seen.ts`, `apps/page/src/shell/activity-panel.tsx`, `apps/page/src/shell/use-live-seq.ts`, `apps/gbench/src/instance/lifetime.ts`, `apps/gbench/src/runs/followed-runs.ts`
- **Scripted:** none.

## F-record-server: record a served graph

- **Covers:** `record --ok '<words>' -- <serve>`, `record off`, the page's Record switch and its line; a Python graph's store.
- **Env:** prepared · **Fixtures:** store-record, store-py.
- **Steps:**
  1. `gbench record` alone: its line. Then on the page: the switch and its line.
  2. Turn recording off and on from the CLI, then from the page; watch each side from the other.
  3. `gbench show <store-py> --store`, `doctor` and `gbench record` on the Python server serving `dev_store_py`.
- **Judge:** C1 2, 12, 13: the words are shown; the switch shows the CLI's line (rec, since, by, "(no hooked app running)") and its POST answers 200; a change on one side shows on the other within a poll, never one poll of disagreement. `dev_store_py` proves the Python gap is said: store capture is the Node hook's alone, so `doctor`, `record` and `show --store` say plainly that a Python graph's store is not captured, never an empty store view as if nothing was read.
- **Surfaces:** `apps/gbench/src/recording/**`, `apps/gbench/src/capture/**`, `apps/gbench/capture/**`, `apps/gbench/src/records/recordings-records.ts`, `apps/gbench/src/records/hook-statuses.ts`, `apps/gbench/src/instance/control-api.ts`, `apps/page/src/recording/**`, `examples/py-graph/src/dev/store.py`
- **Scripted:** `tests/regression-flow/r02-record-words.test.ts`

## F-record-app: an app-hosted graph under record

- **Covers:** `record --ok … -- <app>` with the intake app; the app ending; its restart; the page's runs of the app.
- **Env:** prepared · **Fixtures:** app-intake.
- **Steps:**
  1. Bare `gbench` and `show <app-intake>`: the record wrapper, the pure graph called from a node, put then get.
  2. Ask the setup seat to end the app: on CLI and page.
  3. Ask it to start the app again.
- **Judge:** C1 2: after the app ends recording stays on, said "(no hooked app running)"; a restart needs no new yes; `record off` withdraws the words. Activity does not say "restarting…" when the app ends.
- **Surfaces:** `apps/gbench/src/capture/app-*.ts`, `apps/gbench/src/runs/app-runs.ts`, `apps/gbench/src/recording/**`, `apps/gbench/capture/**`, `examples/js-graph/scripts/intake-app.ts`, `apps/page/src/recording/**`
- **Scripted:** `tests/regression-flow/r02-record-words.test.ts`

## F-seeded-run: runs from a store seed

- **Covers:** `run <graph> --seed …`, `--thread <uuid>`, a seed that fails, a seed refused, the did-you-mean of a seed not there.
- **Env:** prepared · **Fixtures:** store-seeded, store-seeded-thread, store-seed-fails, store-seed-refused.
- **Steps:**
  1. `show` each fixture.
  2. `gbench run intake_js --input-file <the env's input> --seed intake_js/r99` (a seed not there); run its did-you-mean as printed. Again with `--input`, and with `--thread`.
  3. `--thread not-a-uuid`.
  4. Each of these seeds in a seed file: a dotted label, `["langgraph","x"]`, `["","x"]`, a null value.
- **Judge:** C1 3: a seeded run with `--thread <uuid>` runs; a non-UUID thread is refused before anything is sent; a seeded run that fails is failed at every level and never kept. The did-you-mean keeps every flag of the line and changes only the seed (c1v1-1). Each bad seed is refused with its right form, null as the store accepts it (m5).
- **Surfaces:** `apps/gbench/src/runs/seeded-run.ts`, `apps/gbench/src/runs/node-seed.ts`, `apps/gbench/src/runs/run-verbs.ts`, `apps/gbench/src/runs/next-lines.ts`, `apps/gbench/src/records/seed*.ts`, `apps/gbench/src/records/hermetic-from-seeds.ts`, `apps/gbench/src/cases/seed-placeholders.ts`, `packages/contracts/store.ts`
- **Scripted:** none.

## F-store-view: the store of a run

- **Covers:** `show <run> --store` (the recorded and the replay views); the page's Store tool.
- **Env:** prepared · **Fixtures:** store-record, store-seeded.
- **Steps:**
  1. `gbench show <store-record> --store`; the same with `--json`.
  2. On the page, the same run's Store tool: numbering, changes, the delete, the pills.
  3. Open several runs one after another in the Store tool.
- **Judge:** C1 3, 16: the seed, the calls, the changes and the misses are listed. "Searched outside the seed" is apart from the misses (its own pill, never a miss), in both views, and never said for a declared prefix that held items (m4). The configurable keys left out are named. The page numbers the calls and shows the delete as the CLI does (V2-8). "Resolved to nothing in N runs" counts only runs that read nothing under the prefix (m1). While runs load the tool says so, never "No run … yet" (V2-27). Each count of the pair says what it counts. Prototype: `2026-12-21-store-view.prototype.html`.
- **Surfaces:** `apps/gbench/src/compare/store-view.ts`, `apps/gbench/src/runs/run-store.ts`, `apps/gbench/src/records/seeds-from-reads.ts`, `apps/gbench/src/records/store-purge.ts`, `apps/gbench/capture/**`, `apps/gbench/src/calls/capture-*.ts`, `packages/contracts/store.ts`, `apps/page/src/store/**`
- **Scripted:** none.

## F-experiment-whole: a whole-graph experiment

- **Covers:** `start` → `--dry-run` → `start` → `try` → `finish`, `judge`, `show <version>`, `why`; the page's Experiments list, `#exp:<n>`, compare, a version, a case.
- **Env:** prepared · **Fixtures:** exp-judging, exp-finished.
- **Steps:**
  1. Bare `gbench` and `show <exp-judging>`: the judge files waiting. Answer them as the judging agent (`gbench judge` until nothing is left), with the page held on the experiment.
  2. `show <exp-finished>`, a version, `compare`, a case; the same on the page.
  3. Ask the setup seat for the stand-in's `[slow]` mode; `try <version> --wait 2`.
  4. `finish` with no version on `exp-finished`; then `start` on it again.
  5. T141: in a scratch copy of its project, a commit on HEAD, then `start <its file> --dry-run`, then `start`.
- **Judge:** C1 4, 14, 15: each line prints the judging-agent line once; `judge` waits and never ends early, and once every file is answered says `nothing left to judge`, exit 0, even after a line stopped on its judge files (V5-1); a line stopped on its judge files reads `exp:<n> stopped: …` in show's head and `experiment exp:<n> stopped: …` in bare `gbench`, never `running`, its halt on the version it tried (D1-2); the held-back count is one number in one unit in every verb and on the page (m2, m11). The page's stage, words and figures are the CLI's: the original's replays as the CLI counts them (V2-28), the waiting judge files and their `gbench judge` line during finish (V2-29), "can't tell" (V2-30), and a finished stage shown done (V2-20). `try --wait 2` prints a progress line each minute, then exits 3 with its follow line when the wait runs out (T116b). An ended experiment stays ended (m7): with nothing committed since, `start --dry-run` says `started now it is refused` in start's own words. Once finish ended it, its pin goes with it (T141): after a commit the dry run says `exp:<n> ended; the original is HEAD <sha> now (set original: to choose)`, never "pinned when it started", and `start` begins a new experiment measured from that commit. `finish` with no version says what was learnt (m6). At 1920 the results and the first cases are in view. Prototype: `2026-12-19-experiment-results.prototype.html`; design: `2026-12-19-evaluations.brainstorm.md`.
- **Surfaces:** `apps/gbench/src/experiment/**`, `apps/gbench/src/compare/**`, `apps/gbench/src/replay/**`, `apps/gbench/src/versions/**`, `apps/gbench/src/cases/**`, `apps/gbench/src/records/experiments-records.ts`, `apps/gbench/src/records/comparisons-records.ts`, `apps/gbench/src/instance/experiments-route.ts`, `apps/gbench/src/instance/comparison-route.ts`, `apps/gbench/src/instance/judge-watch.ts`, `packages/contracts/experiment*.ts`, `packages/contracts/comparison*.ts`, `apps/page/src/experiment/**`
- **Scripted:** none.

## F-experiment-app: an experiment on recorded app conversations

- **Covers:** the client's real shape: `profile_reading_js` called from a node of the intake app under `record`, several conversations recorded, then `start --dry-run`, `start`, `try`, `finish`; the store view of a root run.
- **Env:** prepared · **Fixtures:** app-conversations, app-intake.
- **Steps:**
  1. `gbench start <file> --dry-run` on an experiment of `profile_reading_js` over the recorded conversations; then with no balance tag that fits.
  2. Change the tags script; the dry run again.
  3. `start`, then `try`, then `finish`, as the lines print them.
  4. `show <a root run of app-conversations> --store`; the same on the page.
- **Judge:** the conversations are counted right, and the pick spreads round-robin when no balance tag fits. A changed tags script re-tags and says "re-tagged N". The reader is checked on the recorded nested output (T134). "Wrote only what its seed already held" and "checked on replays only" appear where they apply. A root's store view shows its nested writes (T130). Try and finish end with a verdict as F-experiment-whole judges it.
- **Surfaces:** `apps/gbench/src/experiment/**`, `apps/gbench/src/cases/**`, `apps/gbench/src/recording/pool-tags.ts`, `apps/gbench/src/runs/app-runs.ts`, `apps/gbench/src/runs/run-nesting.ts`, `apps/gbench/src/compare/store-view.ts`, `examples/js-graph/scripts/intake-app.ts`, `examples/js-graph/src/intake/**`
- **Scripted:** none.

## F-experiment-call: a call experiment

- **Covers:** an experiment on one call; its versions and verdicts on CLI and page.
- **Env:** prepared · **Fixtures:** exp-call.
- **Steps:**
  1. `gbench show <exp-call>`, its versions, a case; the same on the page.
  2. `try` it once more; follow it live on the page.
- **Judge:** as F-experiment-whole, for one step. A reader that gives nothing on every recorded output is a fault (N of N, with its first case and why). The verdict words and figures are the CLI's. Prototype: `2026-12-19-experiment-results.prototype.html`.
- **Surfaces:** `apps/gbench/src/experiment/**`, `apps/gbench/src/replay/**`, `apps/gbench/src/lab/**`, `apps/page/src/experiment/**`
- **Scripted:** none.

## F-reader-reask: a reader change re-asks without replays

- **Covers:** a reader changed in the experiment's file, then the line it prints, on `exp-finished`.
- **Env:** prepared · **Fixtures:** exp-finished.
- **Steps:**
  1. Count the stand-in's requests (`ports.stub`).
  2. Change one reader of the experiment's file as the agent would; `gbench start <file> --dry-run`, then the line it prints.
  3. Count the requests again.
- **Judge:** C1 4: a reader change re-asks with 0 replays, so the stand-in gets 0 new requests. The re-ask is one count in every line (m2).
- **Surfaces:** `apps/gbench/src/experiment/question-programs.ts`, `apps/gbench/src/experiment/replay-pairs.ts`, `apps/gbench/src/experiment/held-replays.ts`, `apps/gbench/src/compare/**`, `apps/gbench/src/replay/**`
- **Scripted:** none.

## F-labs: call labs

- **Covers:** `lab`, `lab --new`, `lab --from-request`, `resend` (`--dry`, `--n`, `--patch`, `--set`, `--ask`), `show lab:<n>`, `v:<variant>`; the page's call labs.
- **Env:** prepared · **Fixtures:** lab.
- **Steps:**
  1. `gbench show lab:<lab>`; `gbench lab --new <name>`; `resend <name> --dry`, then `resend`.
  2. `resend <lab> --dry` from a shell with no `GBENCH_ANTHROPIC_API_KEY`.
  3. `show lab:<n>` and a variant on the page.
  4. The detail checks of [checks.md](checks.md) "Sprint 5", as the scope needs.
- **Judge:** C1 6. A dry run with no key exits 0, says what would be sent and "no key: a real send needs GBENCH_ANTHROPIC_API_KEY" (c2v1-2). The match and byte checks of checks.md hold.
- **Surfaces:** `apps/gbench/src/lab/**`, `apps/gbench/src/records/labs-records.ts`, `packages/anthropic/**`, `apps/page/src/lab/**`
- **Scripted:** none.

## F-budget-cap: the project's spending cap

- **Covers:** `budget <dollars> --ok '<words>'`, a send over the cap refused, the page's cap line.
- **Env:** prepared · **Fixtures:** exp-judging, lab.
- **Steps:**
  1. `gbench budget`; then a `resend` or `try` whose estimate is over what is left.
  2. The `next: gbench budget …` line as printed, then the refused line again.
  3. The page's cap line beside the CLI's.
- **Judge:** over the cap: exit 2, nothing sent (the stand-in's requests counted), the budget line as `next:`. After it, the same line goes on. The page's figure is the CLI's.
- **Surfaces:** `apps/gbench/src/cost/**`, `apps/gbench/src/lab/send-room.ts`, `apps/gbench/src/lab/free-sends.ts`, `apps/gbench/src/experiment/rate-limit-room.ts`, `apps/page/src/cost/spending-cap-line.tsx`
- **Scripted:** none.

## F-429: rate limits

- **Covers:** a 429 with retry-after, a slow call, during `try` and `resend`.
- **Env:** prepared, the stand-in's `[rate-limit]`, `[rate-limit-once]` and `[slow]` modes (T136b) · **Fixtures:** exp-judging, lab.
- **Steps:**
  1. Ask the setup seat for the 429 mode; `try` a version; `resend` a lab.
  2. Then the slow mode: a `resend` past 90 s.
- **Judge:** C1 5: retry-after is honoured; a try gives up after 3; no cost is charged. Past 90 s the verb exits 3 with the line that follows it.
- **Surfaces:** `apps/gbench/src/lib/rate-limit.ts`, `apps/gbench/src/experiment/rate-limit-room.ts`, `apps/gbench/src/lab/lab-sending.ts`, `packages/anthropic/**`, `examples/anthropic-stub/**`
- **Scripted:** none.

## F-purge: every purge form

- **Covers:** `purge` of a run, a thread, a graph, `--older-than`, `exp:<n>`, `--versions`, `--all`, `--stop`; `projects`; the page through it.
- **Env:** prepared, walked last (it destroys fixtures) or on an env of its own · **Fixtures:** all.
- **Steps:**
  1. `gbench projects`; each purge form once, with the page held.
  2. `purge thread:` with no id; `purge --all`, then bare `gbench` and the store.
  3. `purge --stop`, then the app's server.
- **Judge:** C1 7, 13: `projects` shows the size split; every form works; a blank `thread:` is refused; the store tables are at 0 after `--all`; `--all` keeps "recording stays on"; `--stop` leaves the app's server answering. The page shows 0 runs live, and a purged experiment gone with a next step, with no console 404 after.
- **Surfaces:** `apps/gbench/src/instance/purge-verb.ts`, `apps/gbench/src/records/purge-before.ts`, `apps/gbench/src/records/store-purge.ts`, `apps/gbench/src/experiment/purge-experiment.ts`, `apps/gbench/src/lib/older-than.ts`, `apps/gbench/src/hub/projects*.ts`, `apps/page/src/hub/purge-*.tsx`
- **Scripted:** `tests/regression-flow/r07-purge.test.ts`

## F-projects-gather: gather two checkouts

- **Covers:** `projects` and the gather on a synthetic two-checkout home.
- **Env:** prepared, plus a second home the setup seat makes, both holding `judges/<hash>` · **Fixtures:** none.
- **Steps:**
  1. `gbench projects` on the two-checkout home; gather.
  2. Interrupt the gather after its move; run it again.
- **Judge:** C1 8: the spend is summed exactly; the judges' folders are placed right; interrupted after the move it pauses (exit 3), then resumes to the exact sum.
- **Surfaces:** `apps/gbench/src/records/gather-checkouts.ts`, `apps/gbench/src/records/checkout-records.ts`, `apps/gbench/src/instance/checkouts.ts`, `apps/gbench/src/hub/projects*.ts`, `apps/page/src/shell/gathered-banner.tsx`, `apps/page/src/shell/activity-panel.tsx`, `apps/page/src/lib/line-with-links.tsx`
- **Scripted:** none.

## F-hub-index: the projects index on an own-home hub

- **Covers:** the hub on its own port (never 4174), its index page, the hub button.
- **Env:** prepared, with the env's own-home hub (GBENCH_NO_HUB unset for it alone) · **Fixtures:** none.
- **Steps:**
  1. Open the hub's index at its own port at 1920, 1536, 820 and 390.
  2. On the NO_HUB bench: look for the hub button.
- **Judge:** C1 18, 19: the hub button shows only for this home's own hub, never on a NO_HUB bench; the index shows the size split and what goes when. Nothing overlaps at 820 and 390 (V2-33). A row's tooltip never reads "running: " with nothing after. The `/open/<id>` link says it leaves the port. The index refreshes on change or says its age. Prototype: `2026-12-21-index-opening.prototype.html`.
- **Surfaces:** `apps/gbench/src/hub/**`, `apps/gbench/src/lib/home-hub.ts`, `apps/page/src/hub/**`
- **Scripted:** none.

## F-http-guards: 415 and 405

- **Covers:** the instance's API and `/` against simple cross-site posts; the hub's API.
- **Env:** prepared · **Fixtures:** none.
- **Steps:**
  1. `curl -X POST -H 'content-type: text/plain'` to the instance's API, then to `/`; a method a GET route does not take.
  2. The same on the own-home hub.
- **Judge:** C1 9: 415 on the API and 405 on `/`, recording unchanged; the hub answers 415.
- **Surfaces:** `apps/gbench/src/lib/json-post-only.ts`, `apps/gbench/src/lib/allowed-methods.ts`, `apps/gbench/src/instance/page-server.ts`, `apps/gbench/src/instance/control-api.ts`, `apps/gbench/src/instance/verb-routes.ts`, `apps/gbench/src/hub/hub-server.ts`
- **Scripted:** `tests/regression-flow/r09-posts-refused.test.ts`

## F-no-key: no key in any home

- **Covers:** every file under the env's home and the folders the walk wrote.
- **Env:** prepared, fresh, upgrade · **Fixtures:** all.
- **Steps:**
  1. At the walk's end: `grep -rlE 'stub-not-a-key|sk-ant-[A-Za-z0-9]|x-api-key'` over the home and every folder the walk wrote.
- **Judge:** C1 11, AGENTS.md rule 7: nothing is found. A key found is a blocker.
- **Surfaces:** `apps/gbench/src/lib/send-key.ts`, `apps/gbench/src/records/**`, `apps/gbench/capture/**`, `packages/anthropic/**`
- **Scripted:** `tests/regression-flow/r11-no-key-in-home.test.ts`

## F-next-lines: every next line runs

- **Covers:** every `next:`, `ask:` and `fill:` line the walked flows print; exit codes; `--help`.
- **Env:** prepared · **Fixtures:** all.
- **Steps:**
  1. In each flow walked, run each `next:` line as printed, in the other shell too.
  2. `gbench <verb> --help` for each verb a flow used.
- **Judge:** C1 10: each line runs as printed and never into a refusal for its own words. Exit codes follow 0 done · 1 failed · 2 refused · 3 not finished · 4 no progress · 5 unreachable · 6 interrupted, and `--help` agrees. `show exp:1` and `show v1` never point at each other (m10). `show v1/intake-u3` gives a did-you-mean (m9).
- **Surfaces:** `apps/gbench/src/**/next-lines.ts`, `apps/gbench/src/lib/verb-*.ts`, `apps/gbench/src/lib/cli-output.ts`, `apps/gbench/src/lib/command-lines.ts`, `apps/gbench/src/runs/find-verb.ts`, `apps/gbench/src/main.ts`
- **Scripted:** `tests/regression-flow/r10-next-lines.test.ts`

## F-shells: sh and PowerShell

- **Covers:** each walked flow's CLI steps in Git Bash and Windows PowerShell 5.1 (PowerShell 7 when installed).
- **Env:** prepared · **Fixtures:** all.
- **Steps:**
  1. Every CLI step of the flows walked, typed again in the other shell.
- **Judge:** the same output and exit in both. Quoting as the CLI skill's Gotchas say: `'@last'`, block addresses single-quoted, no inline JSON.
- **Surfaces:** `apps/gbench/src/lib/command-lines.ts`, `apps/gbench/src/lib/ends-with-its-shell.ts`, `apps/gbench/src/lib/given-text.ts`, `apps/gbench/src/lib/json-fault-line.ts`
- **Scripted:** none.

## F-page-sizes-themes: sizes and themes

- **Covers:** every page view the walked flows opened, at 1920 × 950, 1536 × 730, 820 and 390; light and dark.
- **Env:** prepared · **Fixtures:** all.
- **Steps:**
  1. Each view at each size and theme (`what-is-cut.mjs`, `frame-shots.mjs` of the GUI skill).
- **Judge:** AGENTS.md 0c, 0g, 0h; C1 20: at 1536 and 1920 nothing is cut but a long description and nothing scrolls sideways; at 820 and 390 the page is usable and nothing lies over anything else; body text at 4.5:1. Identifiers break at `_` only. The folded rail never breaks a sentence a syllable per line. The tool tabs fit at 390. Prototypes: each flow's own.
- **Surfaces:** `apps/page/src/**/*.css`, `apps/page/src/theme/**`, `apps/page/src/shell/**`, `apps/page/src/lib/**`
- **Scripted:** none.

## F-keyboard: a full keyboard walk

- **Covers:** every page view by keyboard alone.
- **Env:** prepared · **Fixtures:** all.
- **Steps:**
  1. Tab, `1`–`6`, `j`/`k`, arrows, Enter, Esc, `/`, `a`, `c`, `y` through each view; each tooltip by focus.
- **Judge:** C1 20: everything is reachable with a visible focus, the budget and server tooltips included. The GUI skill's walk rules hold: the deepest closes first, focus goes back to the row.
- **Surfaces:** `apps/page/src/shell/keyboard-places.tsx`, `apps/page/src/shell/use-opened-place.ts`, `apps/page/src/lib/dismiss.ts`, `apps/page/src/lib/explained.tsx`, `apps/page/src/lib/data-grid/**`
- **Scripted:** none.
