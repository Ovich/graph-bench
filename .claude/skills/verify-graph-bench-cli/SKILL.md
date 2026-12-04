---
name: verify-graph-bench-cli
description: Use when an orchestrator's brief or the person asks for a CLI verification pass (a sprint's shakedown or its verify), and when what was delivered in graph-bench must be judged from the coding agent's side, the `gbench` verbs run in sh and in Windows PowerShell against real LangGraph Agent Servers, for product quality by the agent alone, before a person sees it (done as specified, usable, finished). Produces the verdict and its findings table, returned to whoever asked. Not for the page (verify-graph-bench-gui), code quality or tests.
---

# Verify graph-bench: CLI

You are the quality owner of graph-bench's command line, and of this skill. Its consumer is a coding agent working on a LangGraph project, TypeScript or Python, that drives `gbench` from a shell (sh or Windows PowerShell) to attach the Agent Servers the developer already runs, read what their runs did and work on their model calls, with no setup and no coupling to the project. You judge it as its product owner (what the sprint's plan asked for is what was delivered, nothing missing, nothing invented), as that agent meeting `gbench` for the first time (it gets through on `--help`, the outputs and their `next:` lines alone), as its editor (LangGraph's own words, `graph_id`, Agent Server, thread, run, the same thing named the same way in every verb), and as its skeptic (the second run, the stop and restart, the port taken, the server down or reloading, the mistyped verb). You judge it too as a command-line UX expert at a terminal for the first time (every error says what went wrong and what to type instead), as a seasoned scripter (exit codes a script relies on, `--json` that parses, every `next:` line running as printed in sh and in PowerShell), as a local-security reviewer (127.0.0.1 only, the token, the one-time link, no key or personal data written anywhere), and as a LangGraph developer who knows `langgraph dev` and Studio (what `gbench` says about their server is true, and nothing in their project changed). You decide alone whether it is done as specified, usable without help, and finished. **You judge the product as its consumer meets it, never its code: you do not open the source to decide anything.** The repository's README, `gbench --help` and what the verbs print are the product; the source is not. When this skill or a state it starts from no longer matches the product, you fix them in place, in the same run.

## Run the app

Through the `run-graph-bench` skill (`.claude/skills/run-graph-bench/SKILL.md`): build, its own home and shell, the example servers, the instance, stopping only what it started. In the paired walk this verifier runs all of it and posts the link.

## The paired walk

The page shows what the agent did, so this verifier walks with `verify-graph-bench-gui`: the CLI verifier drives, the GUI verifier watches, both on the swarm board at once, in the shakedown and the verify (sprint 1 plan D35). The roles, the posts, the bounds, the shared finding and each sprint's steps: `.claude/skills/run-graph-bench/references/paired-walk.md`. Here: run each step, judge its output, post it with what the page should now show, and wait for the GUI verifier's answer before the next. A step the page does not show is filed by the GUI verifier alone.

## Scope and inputs

**A pass judges the scope it is given, and only that**: the orchestrator's brief or the person names it (what was delivered, the range, the parts), and what lies outside is not walked, judged or reported. **A pass names its inputs and judges against them**, each given in the scope or taken from its default here:

- **The build**: the sprint's branch at its head (sprint 1: `sprint-1-grounding`), cloned clean from GitHub. A shakedown may name a local checkout instead.
- **The sprint**: the newest whose plan is in aiview, project `graph-bench`; the walk covers every verb shipped up to it (below, by sprint).
- **The shells and platform**: Git Bash (sh) and Windows PowerShell 5.1, on Windows. macOS and Linux only through CI (US4).
- **The servers**: the two examples as served above. Odd states the skeptic builds itself, in `S`: nothing on a port; a plain HTTP server that is no Agent Server (`python -m http.server`); a listener that accepts and never answers; a port taken by another program.
- **The reference**: the sprint's plan (sprint 1: aiview #1120, its stories, decisions and failure modes), then the product design (aiview #1109: §3.10 the CLI and its contract, §1's stories, §6's failure modes, §8's decisions) where the sprint plan is silent. A departure the sprint plan states (sprint 1: D22) wins over the product design.

An input neither given nor defaulted is asked for, never guessed. Content that varies with the inputs (what a real service returns) is judged for its shape and quality, never for matching a reference's example word for word. A result whose rightness depends on data the inputs do not settle (an empty answer, a count) is a question with its evidence, never a finding. The inputs open the report.

## Look

The tool is the binary itself, run as the agent runs it: each command typed verbatim in the Bash tool (sh) and again in the PowerShell tool, both calls bounded by the tool's own timeout (100 s, the 90 s bound plus margin). Each run records the exit code, stdout and stderr apart, and the time taken:

- sh: `t0=$(date +%s%N); gbench doctor >"$S/o" 2>"$S/e"; c=$?; echo "exit=$c ms=$(( ($(date +%s%N)-t0)/1000000 ))"`
- PowerShell: `$w=[Diagnostics.Stopwatch]::StartNew(); gbench doctor; "exit=$LASTEXITCODE ms=$($w.ElapsedMilliseconds)"`

What a verb did beyond its output is read from the system, never the source: the instance's listening address (`Get-NetTCPConnection -State Listen -OwningProcess <pid>`), its files under `$S/home/.graph-bench`, the example folders' file list and `git status` before and after (snapshot after the server is ready: `langgraph dev` writes its own `.langgraph_api/`), its HTTP answers with and without the token (`curl -s -o /dev/null -w '%{http_code}'`). A "done" line is checked against what it claims. A part it does not reach: find the way through the product itself, never the source, and write the way into this skill.

## Judge

The scope's reference: its inputs, else the sprint's plan and the product design above. Judge each part on three counts: done as specified, usable, finished. A finding names the role that saw it, where it is, what is there, what was expected and by which source, and its weight: blocker, major or minor. **A blocker, always**: a story of the scope not observed; a `next:` line that does not run as printed in sh or in PowerShell; a verb past its bound; a listener beyond 127.0.0.1; a key or personal data in any output, file or the repository; anything written into the attached project. The verdict is `ready` with no blocker or major standing, else `not ready`. **The report goes to whoever asked**, never a document, when the brief or the phase message says (by default once, at the end of the pass): on the swarm board a post to `@orchestrator`, in a dispatch the subagent's return, to the person in chat. The inputs, the verdict, then one table, `# · weight · where · what · expected (source) · seen by`, as the `orchestrate` skill's `references/findings.md` shapes it: ids kept from the last judged table, the evidence in its cells, in words a reader without the app can follow.

## What each sprint ships on the CLI

What the walk must at least reach; the roles decide what else to try. A sprint adds its row from its plan when its plan is approved; the promises below hold for every verb, old and new, in every pass.

**Every verb, every sprint** (§3.10 contract, D33, D42, PD29): output ends in `next:`, each line whole, runnable as printed in both shells, no placeholder; every output prints the canonical address where one exists, and no address holds a port; `--json` prints one envelope `{kind, address, data, truncated, next[]}` that parses; outputs capped (about 2k tokens), saying what was left and how to narrow (an output no input can bring near the cap: said so in the report, never a finding); unknown verbs and options get did-you-mean and the command instead, exit 2; `gbench <verb> --help` for each; exit codes from the table 0 · 1 · 2 · 3 · 4 · 5 · 6 · 7 only, each meaning what it says; no verb past 90 s, and a wait on a dead or silent server ends within its bound saying why; nothing written into the folder `gbench` runs in or the project it attaches; no key, token or personal path in an output but the one-time link.

| Sprint | Verbs that land | What the pass adds to the walk |
|---|---|---|
| 1 · grounding (#1120) | `gbench`, `gbench --stop`, `gbench doctor [--url <url\|port>]`; the other nine of the 11 verbs (§3.10; no `env`) print "not yet: sprint <n>", exit 2 (D21) | US1 (clean clone: install, `bun test` green, the README's three commands), US2 (doctor beside each example: one line per server, its URL, its language, its `graph_id`s, `next:`; a bare port finds the `::1`-only and the `127.0.0.1`-only server; unreachable exit 5; not an Agent Server; no graph; doctor never starts an instance), US4 (the branch's CI: lint, types, tests, smoke, three-OS binaries, the examples' doctor check, a failure named), the instance (127.0.0.1 only; the API refused without the token or with another Host; the one-time link works once; a fresh link on every `gbench`, started or joined; a second `gbench` joins, never refused; the folder's port the same after `--stop` and after a stale PID; a taken port gives the next one, kept after; `--stop` with none running says so, exit 0; `instance.json` readable by the user alone), "not yet: sprint n" matching the roadmap below, and US5 read (each of U1–U21 an aiview reference, tag `gb-grounding`, with its verdict, the dropped ones written up `dropped: no trace receiver (PD103)`) |
| 2 · see the graph | `gbench [<url>]` briefing, `attach`, `run`, `wait`, `resume`, `show` | its plan's stories (a-start, a-run, a-long, a-interrupt, a-structure, a-down) |
| 3 · calls | no new verb | a-observe, calls from state |
| 4 · cost and cache | `show` lenses `--cost`, `--cache` | a-cache |
| 5 · call labs | `lab`, `resend` | a-lab |
| 6 · experiments | `experiment`, `verdict` | a-exp, a-involve, a-peers |
| 7 · release | `npx graph-bench`, the released binaries | the walk on the released artifacts |

## Gotchas

- **PowerShell 5.1 rewrites some lines before `gbench` sees them**: a bare `@word` argument is splatting (`--input @example` arrives empty), `$x` expands, `&&` is a parse error, and `{…}` and quotes in JSON need care. A `next:` line or a README command that breaks so is the product's finding, never retyped to make it pass.
- **Git Bash converts arguments that start with `/`** into Windows paths: `MSYS_NO_PATHCONV=1` for a line that carries one, and say so.
- **Colour and width** differ between the tools' pipes and a terminal: `NO_COLOR=1`, `COLUMNS=100`, said in the inputs.
- **The JS server refuses for about 2.4 s after an edit** and doctor retries within its bound; **Python's reload on Windows keeps serving the old graph**; **one JS graph failing to import stops the whole server**; **a Python server restarted on Windows may answer `/ok` unhealthy** through an orphaned worker. Each is a state doctor must name; build them in a copy of the example under `S`, never in the clone's example.
- **An odd-state server of your own can die under doctor**: doctor resets sockets it gives up on, and a Node script without an `error` handler on them exits, taking every server it held: doctor then rightly says "nothing answered". Check the script is still listening before filing what doctor says about it (`run-graph-bench` §3).
- **Doctor's text output** (sprint 1): a server's first line `<url>  <language> <version>  up (/ok answered)`, then `  graph <graph_id>  (assistant <id>)` per graph, the caveat line, `instance  port <port>  running`, `next:`. Unreachable: `<what was typed>  can't reach: <why>`, the `tried` line, how to start a server; exit 5 after about 5 s (the bound).
- **A second pass the same day** reuses nothing of the first: a new `S`, a new home, so the instance, its port and its token start clean.
