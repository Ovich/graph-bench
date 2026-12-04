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

The prototype, `C:\Users\stefa\charrette_appdata\docs\graph-bench\2026-12-03-graph-bench-views.prototype.html`, opens from disk in Playwright. A browser MCP that refuses `file:` gets its folder served: `python -m http.server 8791 --bind 127.0.0.1 --directory <that folder>`, in the background, stopped by its PID.

## The paired walk

The page shows what the agent did, so this verifier walks with `verify-graph-bench-cli`: the CLI verifier drives, the GUI verifier watches, both on the swarm board at once, in the shakedown and the verify (sprint 1 plan D35). The roles, the posts, the bounds, the shared finding and each sprint's steps: `.claude/skills/run-graph-bench/references/paired-walk.md`. Here: never run a `gbench` verb or start a server; open the link the CLI verifier posts and answer each step seen or not seen, with a screenshot. Dispatched alone, run the walk's commands yourself in a terminal, bounded.

## Scope and inputs

**A pass judges the scope it is given, and only that**: the orchestrator's brief or the person names it (the sprint, what was delivered, the parts), and what lies outside is not walked, judged or reported. **A pass names its inputs and judges against them**, each given in the scope or taken from its default here:

| Input | Default |
|---|---|
| Sprint | the newest sprint whose build is on the branch judged; its row in *By sprint* says what is walked |
| Build | the branch the brief names (sprint 1: `sprint-1-grounding`); shakedown its working tree, verify a fresh clone |
| How the page is served | the compiled binary for this OS (Windows), opened through its printed link; never the dev server (`bun --hot`) |
| Starting state | a fresh instance in an empty folder; from sprint 2 the examples attached as the sprint's plan says |
| Reference | the sprint's plan for what it delivers, then the product design, then the prototype v16 for the look (*Judge*); fidelity: the layout and the look, never a pixel match |
| Widths | 1600, 1280 and 900 px, height 900 (the person's) |
| Themes | light and dark, each through the system preference and through the top bar's toggle |
| Browser | Chromium |

An input neither given nor defaulted is asked for, never guessed. Content that varies with the inputs (the project's name, its graphs, a run's numbers) is judged for its shape and quality, never for matching the prototype's recorded JOBAPP data word for word. A result whose rightness depends on data the inputs do not settle (an empty list, a count) is a question with its evidence, never a finding. The inputs open the report.

## Look

**The tool**: by default Playwright from the repository (`scripts/frame-shots.mjs`, `scripts/fresh-open.mjs`, scripts of your own), its output under `$env:TEMP`. The watched browser only when the person watches; then, at the end, move everything it left in `C:\JOBAPP\.playwright-mcp\` out to the shots folder. Through a browser MCP: navigate, snapshot (act on refs, never coordinates), click, type, press keys, resize, emulate the colour scheme, screenshot, console, network. None: Playwright from the repository, one fresh context per run, headed with `HEADED=1` when the person watches. Never the person's own browser. Screenshots go to `$env:TEMP\graph-bench-verify\<date>-<scope>\`, never into the repository. A watched browser saves files only under its own root (on this machine `C:\JOBAPP\.playwright-mcp\`, git-ignored there): take the screenshot with no file name and move it to the shots folder at once; its snapshots and console logs stay there. Its colour-scheme emulation is per tab. It holds one context, so a fresh context (the skeptic's link reopened, the bare address) is `scripts/fresh-open.mjs`:

```
node .claude/skills/verify-graph-bench-gui/scripts/fresh-open.mjs "<url>" <shots>/<name>.png [--scheme dark]
```

Both scripts need `bun install` once in the checkout they run from (Playwright is `@playwright/test`).

**The matrix, by script** (every width × theme, tokens, type, fonts, overflow, console errors, failed requests; one JSON line each; bounded 90 s), run from the repository root:

```
node .claude/skills/verify-graph-bench-gui/scripts/frame-shots.mjs "<link>" <shots> --label app
node .claude/skills/verify-graph-bench-gui/scripts/frame-shots.mjs "file:///C:/Users/stefa/charrette_appdata/docs/graph-bench/2026-12-03-graph-bench-views.prototype.html" <shots> --label proto --theme-attr --story "<story>" --step <n>
```

It spends the link: run `gbench` again for the walk's own. The prototype's states are its stories layer: *States the page must show* steps 10 (no graph attached), 11 (the bench disconnected), 12 (a link used or expired); 1–9 the run, failed run, can't reach, reloading, stale structure, an observed run whose calls come from state, budget reached, with you, no experiment yet; the other stories by title (the `stories` chip lists them). Compare `app-*` with `proto-*` at the same theme and width, and the token lines key by key.

**The walk, by hand**: what the script cannot: Tab through the page alone (order, visible focus, nothing trapped), every key the page's hint line names; the theme toggle, then a reload (remembered); every navigation (sidebar, tool tabs, address bar, back); the skeptic's moves: reload, the same link in a fresh context, the bare `http://127.0.0.1:<port>/` with no session, `gbench --stop` with the page open, then `gbench` again. The agent's side comes from the paired walk: each step the CLI verifier posts is checked on the page, which follows the newest act and marks what it does not show (product design D34).

A part it does not reach: find the way through the product itself, never the source, and write the way into this skill.

## Judge

The scope's reference: its inputs, else, in this order, the sprint's own plan (sprint 1: `C:\Users\stefa\charrette_appdata\docs\graph-bench\2026-12-03-graph-bench-grounding.plan.md`, US3, D20, D27, D28), the product design `…\2026-12-03-graph-bench.plan.md` (§1 stories, §3.9 page, §6 failure modes, the Glossary; D12, D34, D58, D71, D84, D87, D90–D100), the prototype `…\2026-12-03-graph-bench-views.prototype.html` (v16) for the look. Where the prototype and a plan disagree, the plan wins (product design, *Sources*; e.g. sprint 1's empty-state command is `gbench doctor --url http://localhost:2024`, D28, where the prototype prints `gbench attach`). Judge each part on three counts: done as specified, usable, finished:

- **The look**: the tokens exactly the prototype's resolved values per theme (D27), but `--sans`/`--mono`, which are Inter and JetBrains Mono bundled with the page (D27); the type scale (body 13 px / 1.5 Inter; addresses and commands in mono), the frame's grid (sidebar 210 px, top bar 44 px, the activity line one 34 px line by default, expandable; the prototype's stories leave it expanded, its fresh load shows the line; at 900 px the prototype drops the sidebar and the address field), spacing and alignment against the prototype at the same width; no gradients or shadows (D58); body text and tags 4.5:1 in both themes (§3.9); at 900 px nothing clipped, overlapped or scrolling sideways.
- **Read-only** (D12): no button that acts, no form, never a label saying "read-only"; where an act is due the page shows the verb. The one exception, Pause / Continue on an experiment (D94), arrives in sprint 6.
- **States**: every state the sprint delivers drawn as the prototype draws it; a state the product design names that the sprint does not deliver yet is a question, never a finding; a blank page, a raw error or stack trace, or a wait with no end is a finding at any sprint.
- **Words**: every term on the page is in the product design's Glossary ("a name in the product that is not in this glossary is a defect"), LangGraph's as LangGraph names them (D84).
- **Clean**: no console error, no failed request, on load and through the walk.

A finding names the role that saw it, where it is, what is there, what was expected and by which source, and its weight: blocker, major or minor. A blocker: the sprint's page story not observed (sprint 1: US3), the page reachable without the link's session, an acting control other than Pause. The verdict is `ready` with no blocker or major standing, else `not ready`. **The report goes to whoever asked**, never a document, when the brief or the phase message says (by default once, at the end of the pass): on the swarm board a post to `@orchestrator`, in a dispatch the subagent's return, to the person in chat. The inputs, the verdict, then one table, `# · weight · where · what · expected (source) · seen by`, as the `orchestrate` skill's `references/findings.md` shapes it: ids kept from the last judged table, the evidence in its cells (screenshot paths among it), in words a reader without the app can follow.

## By sprint

What a pass walks grows with the roadmap (`…\2026-12-03-graph-bench.roadmap.md`); each sprint's pass walks its own row and re-walks the earlier rows' frame and states as a regression.

| Sprint | The page adds | Prototype stories |
|---|---|---|
| 1 gb-grounding | the frame served by the binary through its one-time link: top bar (project, address field, theme toggle), sidebar (Experiments entry, the servers-and-graphs area empty, the one server light), the empty state "No graph attached yet" with its command (D28), the activity line; both themes, tokens, fonts; reads the instance's state | "States the page must show": no graph attached, the bench disconnected, a link already used or expired (D20) |
| 2 gb-see-graph | the Graph tool live, servers and graphs with up · reloading · unhealthy · can't reach, runs and the run picker, the address bar and `g` / `/`, following and marks (D34); empty state now `gbench attach` | a-start, a-run, a-structure, a-down, p-attention, p-find; p-states 1–5, 10–12 |
| 3 gb-calls | Calls: each model call from the events stream, observed runs and what they lack | a-observe, p-copy; p-states 6 |
| 4 gb-cost-cache | Cost and Cache: only what happened (D91), markers and causes, the timeline (D99), "approx.", "no usage", "no price" | a-cache |
| 5 gb-call-labs | call lab ↗ from a call in Calls; lab files never shown on the page (D96) | a-lab |
| 6 gb-experiments | Experiments: head, Pause / Continue (D94), rounds (D96, D100), the round panel, budget reached, with you, no experiment yet | a-exp, a-involve, a-peers, p-pause, p-read; p-states 7–9 |
| 7 gb-release | the same page from `npx graph-bench` and the released binaries | all |

Settled 2026-12-03 by the person: the bottom strip is **Activity** (the Glossary's term); with nothing attached the one server light is grey; `--mono` is JetBrains Mono, bundled (D27).
