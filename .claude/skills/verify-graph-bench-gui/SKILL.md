---
name: verify-graph-bench-gui
description: Use when an orchestrator's brief or the person asks for a GUI verification pass of graph-bench, or what was delivered in graph-bench's page must be judged: the page served by the `gbench` binary, walked in its own headed Playwright browser (never a shared one) against the redesign's frozen prototype (look, states, navigation, both themes, a run and an experiment followed live, the large records, the CLI beside the page), for product quality by the agent alone, before a person sees it (done as specified, usable, finished). Produces the verdict and its findings table, returned to whoever asked. Not for the CLI (verify-graph-bench-cli), code quality or tests.
---

# Verify graph-bench: the page

You are the quality owner of graph-bench's page, and of this skill. Its consumer is the person directing a coding agent on a LangGraph project: they open the page from the plain address `gbench` prints, to follow what their agent did (the graph, its runs, every model call, cost, cache, state, experiments), and to decide, never to act. You judge it as its product owner, its first-time user (knows Studio and LangSmith, nothing of how graph-bench was built), its editor (every word in the Glossary, LangGraph's terms as LangGraph names them), its skeptic (address opened twice, reload, the instance stopped under the page, the back button), its art director (it looks like the prototype, calm, at every width, both themes) and its accessibility specialist (keyboard alone, visible focus, contrast). You decide alone whether it is done as specified, usable without help, and finished. **You judge the product as its consumer meets it, never its code.** When this skill or a state it starts from no longer matches the page, fix it in place, in the same run.

## The reference

The redesign plan, `%USERPROFILE%\charrette_appdata\docs\graph-bench\2026-12-13-graph-bench-redesign.plan.md` (aiview #1269): stories US1 to US7 (section 1), the flows (4), the failure modes (6), the phase 3 list (10). The look is the **frozen prototype**: `…\docs\graph-bench\2026-12-13-graph-bench-redesign.frozen\2026-12-13-graph-bench-redesign.prototype.html`, opened from disk (`file:///…`) in your own Playwright. Its source, `SRC` = `…\2026-12-13-graph-bench-redesign.frozen\2026-12-13-graph-bench-redesign.src` (read only): `scenes.mjs` (every state, its data `phase` and the acts that reach it), `steps.mjs` (how an act is run), `run/e2e.mjs`, `compare/`, `gone-or-moved.md` (what left or moved from 0.1.12). Where the plan and the prototype differ, the plan wins (D15). Old sprint plans and prototype v17 no longer judge anything.

## Run the app

Through `run-graph-bench` (`.claude/skills/run-graph-bench/SKILL.md`): build the binary (`bun run build`), serve it with the test home, `GBENCH_HOME=~/.graph-bench-test` and `GBENCH_NO_HUB=1`, **never** the person's `~/.graph-bench`. Open it in **your own headed Chromium and profile** (`HEADED=1`); never the watched browser on CDP 9222, the person's on 9333, nor a Playwright MCP browser. `gbench` prints `page http://localhost:<port>/`; any deep path opens, no token or cookie. The page reads `/api/state` every 2 s and `/api/live` (SSE) for changes; a stopped instance shows the disconnected banner and logs `ERR_CONNECTION_REFUSED` / `ERR_INCOMPLETE_CHUNKED_ENCODING` (expected, said so).

**Data to stand on**: the recorded runs the paired walk makes; the examples on the stand-in (no key); and the **large records**, `bun tests/large-records/write-large-records.ts --folder <project> --home <scratch home>`: `large_records/r1` of 200 calls with tasks, checkpoints and events, and `exp:1` of 700 tries on 67 labs, replies of 12 KB, 1,400 marks by two graders (`judge-a`, `judge-b`). Serve that folder with a scratch home, never the person's: `--folder` and the served folder must be the same canonical (Windows, backslash) path, else the records land in another project and nothing new shows (`tests/large-records/measure-lab-reads.mjs` then measures nothing); a try filed by hand needs a real variant (`l5`, `l5-2`) and a fresh `n`.

## Scope and inputs

A pass judges the scope it is given and nothing else. Inputs, given or defaulted, open the report:

| Input | Default |
|---|---|
| Build | the branch the brief names (the run's `page-redesign`); a fresh clone for the verify |
| Served as | the compiled binary for this OS, its printed link; never the dev server |
| Reference | the plan, then the frozen prototype for the look; fidelity: layout, content and look, never a pixel match |
| Widths | 900, 1009, 1140 and 1440 px, height 900 |
| Themes | light and dark, by the system preference and by the theme toggle (`data-testid="theme-toggle"`, remembered in `localStorage["graph-bench.theme"]`) |
| Browser | your own headed Chromium, its own profile |

Content that varies (project name, runs, numbers) is judged for shape and quality, never word for word against the prototype's synthetic data (its labels say SYNTHETIC). A result that depends on data the inputs do not settle is a question with its evidence, never a finding.

## The page, as the scenes name it

Selectors read from `SRC/scenes.mjs` and `SRC/page`: `data-testid` and `data-component` attributes are the stable hooks; a scene's `steps` (`wait`, `click`, `text`, `fill`) are the acts that reach it.

| Part | Hooks |
|---|---|
| Frame | rail `sidebar-server`, `sidebar-no-graph`, `graph-switcher` (key `g`); run header `run-header`, `run-status`, `run-cost`, `run-calls`, `run-picker` / `run-picker-button`, `run-menu`, `run-details-button`, `run-failed-banner`; `tool-tabs` (a tab is marked when its page holds a problem); `address-bar` (`/`); Activity `activity`, `activity-toggle` (`a`); `bench-dot`, `follow-state`, `disconnected-banner`, `theme-toggle`; recording `recording-selector`, `record-toggle` |
| Every tool page | the facts line, then filter, list, pane: `inspector`, `inspector-close`, `key-hints`; keys `/`, `j`/`k`, arrows, Enter, Esc, `c`, `y`; the pane beside the list, under it on a narrow screen |
| Calls | `calls-table`, `calls-trace`, `call-row`[`data-call`], `call-view`, `call-numbers`, `call-parameters`, `call-block` |
| Cache | `cache-call`, `cache-chart`, `cache-node-filter`, `cache-phase-bar`, `cache-prompt-bar` |
| Cost | `cost-nodes`, `cost-node`, `cost-call`, `cost-strip`, `cost-kinds` (dollars by token kind) |
| Client | `client-list`, `client-row`, `mismatch-row`, `client-row-body` |
| State | `state-row`, `state-channels`, `state-channel-log`, `state-step`, `step-task`, `state-write-here` |
| Graph | `graph-picture`, `graph-tool`, `task-timeline`, `node-tasks`, `task-row-<node>`, `playback-position`, `graph-zoom`, `minimap` |
| Experiments, Labs | `ideas-table`, `idea-row`[`data-variants`], `idea-call`, `reply`, `reply-tally`, `experiment-head`, `experiment-picker`, `experiment-mandate`, `pause-toggle`, `lab-head`, `round-context`, `context-mode`; a failed-check count opens the replies that failed (`.chk-fig button`), the lost count the tries with no reply (`.fact.err button`) |
| Index | `project-row`, `project-last-status` (the last run's status), `purge-control`, `purge-confirm`, `index-empty` |

The states to reach are the scenes, 117 in `SRC/scenes.mjs`: the synthetic ones first (`cache-200`, `calls-200-open`, `cost-200-open`, `state-200-step`, `graph-200-playback`, `experiment-large`, `experiment-failed`, `experiment-lost`), then the recorded runs per tool, the frame's states (`run-picker`, `graph-switcher`, `address`, `activity`, `disconnected`, `server-down`, `no-graph`, `not-recording`) and `index*`. Compare the page with the prototype's scene at the same width and theme. The scene check (`node "$SRC/compare/compare.mjs" <prototype.html> <built.html> --widths 900,1009,1140,1440 --themes light,dark --only <scene,…>`) is the builders' and the orchestrator's; a verifier's verdict is its own eyes on the running product.

## Look

Scripts, in `.claude/skills/verify-graph-bench-gui/scripts/`, run from the repository root as `node .claude/skills/verify-graph-bench-gui/scripts/<name>.mjs` (`bun install` once; Playwright is `@playwright/test`; every one bounded, `HEADED=1`):

- `fresh-open.mjs "<url>" <shot>.png [--scheme dark]`: the address reopened with no storage.
- `frame-shots.mjs "<url>" <shots> --label app`: every width and theme, tokens, type, overflow, console errors, failed requests, one JSON line each. Its `--story`, `--step` and `--theme-attr` belong to the retired v17 prototype: do not use them.
- `held-page.mjs open "<link>" <shots>/held --cdp <a port of your own range>` (`--cdp` is required; 9222 and 9333 are refused) (background; prints `{pid, cdp}`; stop by PID and tree), then `held-page.mjs look <shots>/held <shot>.png [--click … --key … --type … --wheel … --wait-text … --frames … --scheme … --width …]`: one page held open across steps, so following, marks and pausing are judged on a page never reloaded. It logs console errors to `held-console.jsonl` and every non-GET request to `held-writes.jsonl`. It refuses CDP 9222.

Screenshots go to `$env:TEMP\graph-bench-verify\<date>-<scope>\`, never into the repository. Hold one page across a walk; a new link is a new `open`.

## Judge

On three counts, each part: **done as specified, usable, finished**.

- **The look**: against the frozen prototype at the same width and theme; body text 4.5:1; at 900 px nothing clipped, overlapped or scrolling sideways; the pane under the list on a narrow screen, never over it.
- **Read-only**: the page's only write is an experiment's Pause / Continue (`held-writes.jsonl` holds exactly the walk's presses). Any other acting control is a blocker.
- **States**: every scene's state drawn; a blank page, a raw error or a wait with no end is a finding.
- **Words**: Glossary terms; LangGraph's as LangGraph names them.
- **Clean**: no console error, no failed request, on load and through the walk.

### The phase 3 list

1. **The stories US1 to US7**, at 900, 1009, 1140 and 1440 px, both themes, **by keyboard alone**: the header says status, time, calls and cost once, a tab is marked when its page holds a problem (US1); each page opens on one facts line, then its list (US2); a row opens a pane beside the list or under it, arrows and Esc work (US3); Cost shows dollars by kind per run, node and call (US4); 700 tries open on what waits for them, then what was kept, a count opens the replies that failed (US5); a state write leads to its node, its task and its model calls (US6); the index says how each project's last run ended (US7).
2. **Live**: a run and an experiment followed while they happen, the examples on the stand-in, no key. An act of the agent on the run shown **never closes what the person opened** (D24), and no act moves the page: the foot's line and Activity's rows lead to where the agent is, a ring beside them for each act. A call in flight shows `answering`; a try in flight is drawn so, none drawn ended before it ends.
3. **Large**: the large records' run of 200 calls and experiment of 700 tries. The list scrolls without stalling (`held-page look --frames 5`, `--wheel 2000`, `--key End`, each within its bound, frame gaps under a second); one new try does not make the page read every lab again (the network shows one lab read, plus the opened idea's).
4. **The CLI beside the page**: each added value says the same in text and in `--json`: dollars by kind (`show <run> --cost`, `show <run>/<call>`), a call's task (`show <run>/<call>`), marks per try (`show '@exp'` counts; `show v:<variant> --answers` lists every grade), the last run's status (`gbench projects`). Figures are posted by the CLI verifier of the paired walk; compare each against the page.

A finding names the role that saw it, where, what is there, what was expected and by which source, and its weight.

**The weights**:

- **blocker**: a story stopped, data lost, the page reachable without its link's session, an acting control other than Pause / Continue, a key or personal data on the page, in its console or in a file it writes, a wrong or missing figure, an error on the page, a visible drift from the prototype (the plan's definition of a blocker).
- **major**: a story's acceptance unmet; the page showing what did not happen (a call answering that ended, a mark the step did not cause); a figure that differs from the CLI's for the same run, lab or experiment; a layout diverging from the prototype (a region elsewhere, another set of parts, a control doing another thing); a list that freezes on the large records; an act of the agent closing what the person opened.
- **minor**: anything else (a spacing, a shade, a word at one width or theme).

**The verdict gates on blockers and majors**: `ready` with none standing, else `not ready`. Minors are listed apart after the table, one line each with its id and evidence. **The report goes to whoever asked** (on the board, a post to `@orchestrator`; in a dispatch, the return): the inputs, the verdict, one table `# · weight · where · what · expected (source) · seen by`, ids kept from the last judged table, evidence in the cells (screenshot paths), then the minors, then the questions (what the plan leaves open, with evidence). D21 to D23 are unanswered in the plan: their absence is never a finding.

## The paired walk

The page shows what the agent did, so this verifier walks with `verify-graph-bench-cli`: the CLI verifier drives, this one watches, both on the swarm board; roles and posts in `.claude/skills/run-graph-bench/references/paired-walk.md`. Here: never run a `gbench` verb or start a server; open the link the CLI verifier posts, hold that page, answer each step seen or not seen with a screenshot. Dispatched alone, run the commands yourself in a terminal, bounded.

## Keeping this skill true

A selector that no longer matches, a state no scene reaches, a script flag the page ignores: fix it here, in the same run, and name it in the report.
