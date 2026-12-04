---
name: verify-graph-bench-gui
description: Use when an orchestrator's brief or the person asks for a GUI verification pass of graph-bench (a sprint's shakedown or verify), and when what was delivered in graph-bench must be judged, the person's side, the page served by the `gbench` binary walked in a real browser against the prototype (look, states, navigation, both themes, read-only, the page showing what the agent did), for product quality by the agent alone, before a person sees it (done as specified, usable, finished). Produces the verdict and its findings table, returned to whoever asked. Not for the CLI (verify-graph-bench-cli), code quality or tests.
---

# Verify graph-bench: the page

You are the quality owner of graph-bench's page, and of this skill. Its consumer is the person directing a coding agent on a LangGraph project: they open the page from the one-time link `gbench` prints, to watch what the agent does (the graph, its runs, every model call, cost, cache, experiments) and to decide, never to act. You judge it as its product owner, its first-time user (a LangGraph developer who knows Studio and LangSmith and nothing of how graph-bench was built), its editor (every word on the page in the Glossary, LangGraph's terms as LangGraph names them) and its skeptic (the link opened twice, the reload, the instance stopped under the page, the back button), and as the experts its screens need: a senior UI/UX expert, who answers for every control saying what it does and every state drawn; its art director, who answers for a page that looks like the prototype, calm, finished at every width and in both themes; and its accessibility specialist, who answers for the keyboard alone, visible focus and contrast. You decide alone whether it is done as specified, usable without help, and finished. **You judge the product as its consumer meets it, never its code: you do not open the source to decide anything.** When this skill or a state it starts from no longer matches the app, you fix them in place, in the same run.

## Run the app

Through the `run-graph-bench` skill (`.claude/skills/run-graph-bench/SKILL.md`), which builds the binary (`bun run build`, as the README and CI do) into `$S/bin/gbench.exe`. In the paired walk the CLI verifier runs it and posts the link; this verifier only opens it. Alone, run it yourself. It opens it with Playwright from the repository (*Look*), the watched browser only when the person watches.

What the page meets (proven by sprint 1's shakedown, 2026-12-04):

- `gbench` prints `page http://127.0.0.1:<port>/?t=<token>` (a second run while the instance is up adds ` (joined)`, same port), then `instance port <port>` and `next:`. Opening it sets the session and drops the token from the address: the page is at `http://127.0.0.1:<port>/`, title `graph-bench`.
- A spent link, the bare address with no session, and a page left open across an instance restart all get the link-used page: HTTP 401, title `graph-bench · link already used`. `/api/state` with no session answers 401 `no session`.
- The page polls `/api/state` every 2 s (sprint 1 D20); stopped, each retry logs `ERR_CONNECTION_REFUSED` in the console. The theme toggle (`data-testid="theme-toggle"`) is remembered in `localStorage["graph-bench.theme"]`.

What sprint 2 adds (its plan, D25, D6; seen by sprint 2's shakedown 1, 2026-12-04): `GET /api/live` (SSE) pushes the records' newest seq on every change and the page refetches what it shows, `/api/state` every 2 s staying the fallback and the disconnected detector; a stopped instance ends the stream with `ERR_INCOMPLETE_CHUNKED_ENCODING` on `/api/live` in the console (expected). A graph's structure comes live from its server through the instance, never stored: a server that does not answer leaves the Graph reading "`<graph_id>`'s server did not answer" and its structure request a 502 (expected while it is down).

- The bar beside the address reads `following` or `paused · f to follow` (`data-testid="follow-state"`); the address is `data-testid="address-bar"`; the run picker is the page's one `<select>` (its option values are the run names, `r1`…); the playback scrubber is `data-testid="playback-position"`. The hint line at the right of Activity names `g graphs · / address · f follow`.
- Every instance restart (each fix the walk takes) spends the page's session: ask the CLI verifier for a fresh link and open it again.

The prototype, `C:\Users\stefa\charrette_appdata\docs\graph-bench\2026-12-03-graph-bench-views.prototype.html`, opens from disk in Playwright. A browser MCP that refuses `file:` gets its folder served: `python -m http.server 8791 --bind 127.0.0.1 --directory <that folder>`, in the background, stopped by its PID.

## The paired walk

The page shows what the agent did, so this verifier walks with `verify-graph-bench-cli`: the CLI verifier drives, the GUI verifier watches, both on the swarm board at once, in the shakedown and the verify (sprint 1 plan D35). The roles, the posts, the bounds, the shared finding and each sprint's steps: `.claude/skills/run-graph-bench/references/paired-walk.md`. Here: never run a `gbench` verb or start a server; open the link the CLI verifier posts, **hold that one page open across the steps** (following, marks and pausing are judged on a page never reloaded: `scripts/held-page.mjs`, *Look*), and answer each step seen or not seen, with a screenshot. A step whose page column says "do:" is the person's act, done before the command or after the page is seen. Dispatched alone, run the walk's commands yourself in a terminal, bounded.

## Scope and inputs

**A pass judges the scope it is given, and only that**: the orchestrator's brief or the person names it (the sprint, what was delivered, the parts), and what lies outside is not walked, judged or reported. **A pass names its inputs and judges against them**, each given in the scope or taken from its default here:

| Input | Default |
|---|---|
| Sprint | the newest sprint whose build is on the branch judged; its row in *By sprint* says what is walked |
| Build | the branch the brief names (sprint 1: `sprint-1-grounding`; sprint 2: `sprint-2-see-graph`); shakedown its working tree, verify a fresh clone |
| How the page is served | the compiled binary for this OS (Windows), opened through its printed link; never the dev server (`bun --hot`) |
| Starting state | a fresh instance in an empty folder; from sprint 2 the states the paired walk's steps reach (the CLI verifier's commands, the examples served as `run-graph-bench` says), never a state of the page's own making |
| Reference | the sprint's plan for what it delivers, then the product design, then the prototype v17 for the look (*Judge*); fidelity: the layout and the look, never a pixel match |
| Widths | 1600, 1280 and 900 px, height 900 (the person's) |
| Themes | light and dark, each through the system preference and through the top bar's toggle |
| Browser | Chromium |

An input neither given nor defaulted is asked for, never guessed. Content that varies with the inputs (the project's name, its graphs, a run's numbers) is judged for its shape and quality, never for matching the prototype's recorded JOBAPP data word for word (its `cascade`, `offer`, `features_py` are the examples' `agent_js`, `review_js`, `agent_py`, `review_py` here). A result whose rightness depends on data the inputs do not settle (an empty list, a count) is a question with its evidence, never a finding. The inputs open the report.

## Look

**The tool**: by default Playwright from the repository (`scripts/frame-shots.mjs`, `scripts/fresh-open.mjs`, `scripts/held-page.mjs`, scripts of your own), its output under `$env:TEMP`. The watched browser only when the person watches; then, at the end, move everything it left in `C:\JOBAPP\.playwright-mcp\` out to the shots folder. Through a browser MCP: navigate, snapshot (act on refs, never coordinates), click, type, press keys, resize, emulate the colour scheme, screenshot, console, network. None: Playwright from the repository, one fresh context per run, headed with `HEADED=1` when the person watches. Never the person's own browser. Screenshots go to `$env:TEMP\graph-bench-verify\<date>-<scope>\`, never into the repository. A watched browser saves files only under its own root (on this machine `C:\JOBAPP\.playwright-mcp\`, git-ignored there): take the screenshot with no file name and move it to the shots folder at once; its snapshots and console logs stay there. Its colour-scheme emulation is per tab. It holds one context, so a fresh context (the skeptic's link reopened, the bare address) is `scripts/fresh-open.mjs`:

```
node .claude/skills/verify-graph-bench-gui/scripts/fresh-open.mjs "<url>" <shots>/<name>.png [--scheme dark]
```

**The walk's page, held** (from sprint 2): one Chromium opened once from the posted link and kept open, which each step looks at without reloading it:

```
node .claude/skills/verify-graph-bench-gui/scripts/held-page.mjs open "<link>" <shots>/held
node .claude/skills/verify-graph-bench-gui/scripts/held-page.mjs look <shots>/held <shots>/W<n>.png [--click "<text>" | --click-sel "<css>"] [--key f] [--settle dark] [--wait-text "<text>" --within <s>] [--scheme dark] [--width 900]
```

`open` runs in the background (the Bash tool's background run) and prints `{pid, cdp}`; it holds the page at most 90 min (`--hold-min`), its console errors and failed requests appended to `<shots>/held/held-console.jsonl`, and is stopped at the end by its PID and tree (`taskkill /PID <pid> /T /F`). A new link the walk posts (W9) is a new `open` into a new folder, the old one stopped. Each `look` is bounded (30 s): at most one act of the person (`--click` a visible text, `--key`; from Git Bash, `--key /` needs `MSYS_NO_PATHCONV=1`, or the shell turns `/` into a path), a bounded wait for a text (a step's "within 2 s", "within 5 s"), a screenshot and one JSON line. Its click is the person's: it pauses following, as theirs does. `--scheme` and `--width` hold for that look only (Chromium drops them when it disconnects), so a state is shot in both themes and the three widths without spending a link; a scheme switch waits for the page to settle, and `settled: false` is evidence. Once the toggle has chosen a theme (W19) the page may keep it over the system preference (sprint 1 remembers it), and `--scheme` then reads `settled: false`: from then on the other theme is shot through the toggle, `--click-sel '[data-testid="theme-toggle"]' --settle <theme>`, and toggled back.

Every script needs `bun install` once in the checkout it runs from (Playwright is `@playwright/test`).

**The matrix, by script** (every width × theme, tokens, type, fonts, overflow, console errors, failed requests; one JSON line each; bounded 90 s), run from the repository root:

```
node .claude/skills/verify-graph-bench-gui/scripts/frame-shots.mjs "<link>" <shots> --label app
node .claude/skills/verify-graph-bench-gui/scripts/frame-shots.mjs "file:///C:/Users/stefa/charrette_appdata/docs/graph-bench/2026-12-03-graph-bench-views.prototype.html" <shots> --label proto --theme-attr --story "<story>" --step <n>
```

It spends the link: run `gbench` again for the walk's own. After each colour-scheme switch it waits, bounded (5 s), for the computed `--bg` to reach the theme and for CSS transitions to end, then prints `{theme, settled, settleMs, bg}`: `settled: false` on the app is a page that did not follow the system scheme (with no theme chosen by the toggle, a finding to weigh; the prototype needs `--theme-attr`). The prototype's states are its stories layer: `--story` takes a story's title (*Sprint 2's checks* lists them), `--step <n>` runs its steps 1 to n. *States the page must show* steps 10 (no graph attached), 11 (the bench disconnected), 12 (a link used or expired); 1–9 the run in progress, failed run, can't reach, reloading, stale structure, an observed run whose calls come from state, budget reached, with you, no experiment yet; the other stories by title (the `stories` chip lists them). Compare `app-*` with `proto-*` at the same theme and width, and the token lines key by key.

**The walk, by hand**: what the script cannot: Tab through the page alone (order, visible focus, nothing trapped), every key the page's hint line names (from sprint 2 `g` the graph switcher, `/` the address bar, `f` follow); the theme toggle, then a reload (remembered); every navigation (sidebar, tool tabs, run picker, address bar, back); the skeptic's moves: reload, the same link in a fresh context, the bare `http://127.0.0.1:<port>/` with no session, `gbench --stop` with the page open, then `gbench` again. The agent's side comes from the paired walk: each step the CLI verifier posts is checked on the held page, which follows the newest act and marks what it does not show (product design D34).

A part it does not reach: find the way through the product itself, never the source, and write the way into this skill.

## Judge

The scope's reference: its inputs, else, in this order, the sprint's own plan (sprint 1: `C:\Users\stefa\charrette_appdata\docs\graph-bench\2026-12-03-graph-bench-grounding.plan.md`, US3, D20, D27, D28; sprint 2: `…\2026-12-04-graph-bench-see-graph.plan.md`, US1–US6's page side, D4, D6–D8, D12, D19, D25–D28, §6, §10's phase 2), the product design `…\2026-12-03-graph-bench.plan.md` (§1 stories, §3.7 attention, §3.9 page, §6 failure modes, the Glossary; D12, D34, D58, D71, D75, D80, D84, D87, D90–D100), the prototype `…\2026-12-03-graph-bench-views.prototype.html` (v17) for the look. Where the prototype and a plan disagree, the plan wins (product design, *Sources*; e.g. sprint 1's empty-state command is `gbench doctor --url http://localhost:2024`, D28, and sprint 2's `gbench attach http://localhost:2024`, D27, where the prototype prints `gbench attach http://127.0.0.1:…`). Judge each part on three counts: done as specified, usable, finished:

- **The look**: the tokens exactly the prototype's resolved values per theme (D27), but `--sans`/`--mono`, which are Inter and JetBrains Mono bundled with the page (D27); the type scale (body 13 px / 1.5 Inter; addresses and commands in mono), the frame's grid (sidebar 210 px, top bar 44 px, the activity line one 34 px line by default, expandable; the prototype's stories leave it expanded, its fresh load shows the line; at 900 px the prototype drops the sidebar and the address field), spacing and alignment against the prototype at the same width; no gradients or shadows (D58); body text and tags 4.5:1 in both themes (§3.9); at 900 px nothing clipped, overlapped or scrolling sideways.
- **Read-only** (D12): no button that acts, no form, never a label saying "read-only"; where an act is due the page shows the verb (from sprint 2 the exact `gbench resume …` line, text to copy, D26). Tool tabs drawn disabled until their sprint (Calls, Cost, Cache in sprint 2, "not built yet" on hover, D27) are not acting controls. The one exception, Pause / Continue on an experiment (D94), arrives in sprint 6.
- **States**: every state the sprint delivers drawn as the prototype draws it; a state the product design names that the sprint does not deliver yet is a question, never a finding; a blank page, a raw error or stack trace, or a wait with no end is a finding at any sprint.
- **Words**: every term on the page is in the product design's Glossary ("a name in the product that is not in this glossary is a defect"), LangGraph's as LangGraph names them (D84; sprint 2 D8: thread, run, `graph_id`, namespace, static interrupt, `Send`, super-step, thread status; the playback scrubber never called "replay").
- **Clean**: no console error, no failed request, on load and through the walk (the held page's `held-console.jsonl`; a stopped instance's or server's refusals during a step that stops it are expected, said so).

A finding names the role that saw it, where it is, what is there, what was expected and by which source, and its weight: blocker, major or minor. A blocker: the sprint's page story not observed (sprint 1: US3; sprint 2: US3 and the page side of US1, US2, US4–US6), the page reachable without the link's session, an acting control other than Pause. The verdict is `ready` with no blocker or major standing, else `not ready`. **The report goes to whoever asked**, never a document, when the brief or the phase message says (by default once, at the end of the pass): on the swarm board a post to `@orchestrator`, in a dispatch the subagent's return, to the person in chat. The inputs, the verdict, then one table, `# · weight · where · what · expected (source) · seen by`, as the `orchestrate` skill's `references/findings.md` shapes it: ids kept from the last judged table, the evidence in its cells (screenshot paths among it), in words a reader without the app can follow.

## Sprint 2's checks

Walked on the held page through the paired walk (W7–W37), then by hand; each state shot in both themes at the three widths (`held-page.mjs look --scheme --width`), beside the prototype's story step at the same theme and width.

- **The Graph tool** (D26, D6): the graph as `/graph?xray=1` says now, laid out by the bench's own SVG; subgraphs as nested boxes (`review_*`'s `publish` holding `post`), conditional edges dashed (`approve` to `publish` or `done`); the selected run's nodes lit by state, ran · running · interrupted · failed, each told apart in both themes; under it one task timeline per namespace, nested lanes, `Send` tasks as parallel bars (`post` ×2), times by arrival; the interrupt's node, its payload and the exact `gbench resume …` line as text to copy (a dynamic interrupt's value is the agent's to choose, as the CLI's `answer it:` hint leaves it; a static one's line runs with no value); a playback scrubber over the run's tasks; an observed run drawn from its history, root only, saying so; a run's nodes missing from today's graph drawn apart with "structure may be stale: restart your server".
- **The frame** (D27): the sidebar's servers (URL, language, state) and their attached graphs only (never an "also serves" one, D1), one mark each; the graph switcher (`g`); the four tool tabs, Graph live, Calls, Cost and Cache disabled with "not built yet" on hover; the run picker; the summary strip (status, duration, started by; calls, cost and cache "—"); the address bar with the canonical address `gbench://<project>/<graph_id>/<run>` (`/` opens it, p-find); Activity with verbs and events; with nothing attached the empty state's `gbench attach http://localhost:2024`.
- **Sidebar states** (D12, §6): up · reloading (a refusal under 5 s) · can't reach `<url>` with its causes, the row grey, its history readable · unhealthy with its fix · needs credentials, never "can't reach"; back with no command, the mark cleared.
- **Marks** (D28, PD34): one per graph, the strongest (down > interrupted > running > new); new on attach until the person opens that graph; running until its runs end; interrupted until the thread leaves it, whoever resumed it; down until the server answers again.
- **Following and pausing** (D28, PD34): the bench's acts move the page (`run` → its Graph; `resume` → that run's Graph; `attach` → the first graph; success → its Graph; error → its Graph at the failed node; an interrupt → its Graph at the interrupted node); reads never move or mark (`show`, `wait`, `doctor`, a bare `gbench`); events only mark, the page staying (an outside run, a server down or back); a click, a key or a scroll pauses, the bar reading "paused · f to follow"; `f` follows again, to the newest act; Activity says which rows were acts.
- **The states** (§10's phase 2): no graph attached (W1; p-states 10), can't reach (W25; p-states 3), reloading (W25's first 5 s; p-states 4), unhealthy (W36; no prototype step: judged against the can't-reach row's pattern and the Glossary), needs credentials (W37; likewise, and a question while the plan leaves its attach open), stale structure (W30; p-states 5), a failed run (W35; p-states 2, drawn on the Graph tool until Calls lands in sprint 3), an observed run (W22; a-observe 1), a run in progress (W32; p-states 1); the bench disconnected and a link used (W5, W6, W9; p-states 11, 12) as the regression.
- **Both themes**: every state above in light and dark, through the system preference and the toggle; the tokens unchanged from sprint 1; the lit node states and marks legible in both.

The prototype v17's stories walked in sprint 2, by the title `--story` takes; the plan wins where they differ:

| Story | `--story` title | Steps | Where the plan wins |
|---|---|---|---|
| a-start | Start the bench and attach your graphs | 1–3 (W7, W8, W10) | the instance's port in 47100–47599; `next:` lines quote `'@example'` (D15); doctor prints no line on calls outside LangChain until sprint 3 (D24) |
| a-run | Run a graph and read what it did | 1 (W11); 2–4 are Calls (sprint 3) | calls, cost and cache read "—" (D27) |
| a-long | A long run, without blocking the shell | 1 (W32); 2's page on the Graph until sprint 3 | `--background` exits 3, `wait --for 5` exits 4 (US6) |
| a-observe | See a run the developer's app started | 1 (W21, W22); 2–3, its calls from state, are sprint 3 | the page never moves for it (D3, D19): the person opens it; "started by the developer's app" from its `metadata` (D19) |
| a-interrupt | Resume an interrupted run | 1–3 (W34, W22, W24) | the payload is `review_*`'s; the dynamic resume line is a hint with `<your answer>` (D15) |
| a-structure | Change the graph's code | 1–2 (W29, W30) | the stale run reached by a renamed node in a copy re-pointed with `attach` (US5) |
| a-down | A graph can't be reached | 1–2 (W25, W31) | step 1's page is Cache in the prototype (sprint 4): judge the sidebar, the mark and Activity on the Graph; `next:` re-points one graph, `gbench attach <graph_id> <url>`, with the moved-server hint (D12) |
| p-attention | Where the page goes, and what it marks | 1–3 (W19, W21) | the page's following rows of D28 only |
| p-find | Find anything and point the agent at it | 1–2 (`g`, `/`); 3 opens Calls (sprint 3) | addresses of graphs and runs only |
| p-states | States the page must show | 1–5, 10–12 | as *The states* above |

## By sprint

What a pass walks grows with the roadmap (`…\2026-12-03-graph-bench.roadmap.md`); each sprint's pass walks its own row and re-walks the earlier rows' frame and states as a regression.

| Sprint | The page adds | Prototype stories |
|---|---|---|
| 1 gb-grounding | the frame served by the binary through its one-time link: top bar (project, address field, theme toggle), sidebar (Experiments entry, the servers-and-graphs area empty, the one server light), the empty state "No graph attached yet" with its command (D28), the activity line; both themes, tokens, fonts; reads the instance's state | "States the page must show": no graph attached, the bench disconnected, a link already used or expired (D20) |
| 2 gb-see-graph | the Graph tool live, servers and graphs with up · reloading · unhealthy · can't reach · needs credentials, runs and the run picker, the summary strip, the address bar and `g` / `/`, following and marks (D26–D28); an observed run, started by another client, drawn from its history; empty state now `gbench attach http://localhost:2024` | a-start, a-run 1, a-long, a-observe 1, a-interrupt, a-structure, a-down, p-attention, p-find 1–2; p-states 1–5, 10–12 (*Sprint 2's checks*) |
| 3 gb-calls | Calls: each model call from the events stream, observed runs' calls from their state and what they lack | a-observe 2–3, a-run 2–4, p-copy; p-states 6 |
| 4 gb-cost-cache | Cost and Cache: only what happened (D91), markers and causes, the timeline (D99), "approx.", "no usage", "no price" | a-cache |
| 5 gb-call-labs | call lab ↗ from a call in Calls; lab files never shown on the page (D96) | a-lab |
| 6 gb-experiments | Experiments: head, Pause / Continue (D94), rounds (D96, D100), the round panel, budget reached, with you, no experiment yet | a-exp, a-involve, a-peers, p-pause, p-read; p-states 7–9 |
| 7 gb-release | the same page from `npx graph-bench` and the released binaries | all |

Settled 2026-12-03 by the person: the bottom strip is **Activity** (the Glossary's term); with nothing attached the one server light is grey; `--mono` is JetBrains Mono, bundled (D27).
