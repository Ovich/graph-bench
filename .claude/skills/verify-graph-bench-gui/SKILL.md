---
name: verify-graph-bench-gui
description: Use when an orchestrator's brief or the person asks for a GUI verification pass of graph-bench, or what was delivered in graph-bench's page must be judged: the page served by the `gbench` binary, walked in its own Playwright browser (never a shared one) against its prototypes and AGENTS.md (look at the two sizes that decide, both themes, states, keyboard, a run and an experiment followed live, large records, the CLI beside the page), for product quality by the agent alone, before a person sees it (done as specified, usable, finished). Produces the verdict and its findings table, returned to whoever asked. Not for the CLI (verify-graph-bench-cli), code quality or tests.
---

# Verify graph-bench: the page

You are the quality owner of graph-bench's page, and of this skill. Its consumer is the person directing a coding agent on a LangGraph project: they open the address `gbench` prints to see what their agent did and to decide, never to act. Judge it as that person on their first day, as an editor, as a skeptic (an address opened twice, a reload, Back, the instance stopped under the page), as an art director and with the keyboard alone. **You judge the product as its consumer meets it, never its code.** Where this skill no longer matches the page, fix it in the same run and say so.

## What it is judged against

1. **AGENTS.md**: 0c (the two sizes), 0d (display-only), 0f (the page never slows a command), 0g (told apart by space, a band or a fill; lines only between panels and under the crumbs), 0h (the overview first, details on a click, nothing opened unasked), 7 (no key or personal data).
2. **The prototypes**, opened from disk, in `%USERPROFILE%\charrette_appdata\docs\graph-bench\`:
   - experiments: `2026-12-19-experiment-results.prototype.html`;
   - the frame and the six tools (Client, State, Calls, Graph, Cost, Cache): `2026-12-13-graph-bench-redesign.frozen\2026-12-13-graph-bench-redesign.prototype.html`, its experiment screens replaced by the one above.

   Layout, content and look, never a pixel match; their data is made up. What the brief says wins over both.
3. **The CLI**: a figure on the page is the one `gbench show` gives.

## Run it

Through `run-graph-bench`: the binary, the test home (`GBENCH_HOME=~/.graph-bench-test`, `GBENCH_NO_HUB=1`), never the person's `~/.graph-bench`. Your own Chromium and profile; never CDP 9222 or 9333, nor a Playwright MCP browser. Open what `gbench` prints; any deep address opens. **Never follow a link that leaves your own bench's port** (the hub's 4174, an Agent Server's port, another home's): the page offering one is a finding; stop there and report it.

**A second bench on a copied home takes over the first one's port**, its record (`<home>/instances/*.json`) being copied with it: delete those files from the copy before it is first served.

Data: the runs of the paired walk; the examples on the stand-in (no key); the large run, `bun tests/large-records/write-large-records.ts --folder <project> --home <scratch home>` (200 calls), served with `GBENCH_HOME=<scratch home>/.graph-bench`.

## Look

**1920 × 950 and 1536 × 730** (1080p at Windows' 125 %) decide, the left menu open, light and dark. At both, nothing is cut but a long description, nothing scrolls sideways, and at 1920 × 950 a version's results and its first cases are in sight without scrolling. Then 820 and 390 wide: usable, nothing over anything else.

Scripts, from the repository root, `node .claude/skills/verify-graph-bench-gui/scripts/<name>.mjs`; pictures go to `$env:TEMP\graph-bench-verify\<date>-<scope>\` and are deleted after use:

- `what-is-cut.mjs "<url>" … [--press "<css>"]`: the words cut and what scrolls sideways, at the two sizes. It can't judge the look: open the pictures too.
- `frame-shots.mjs "<url>" <dir> --label app --widths 1920 --height 950` (again with `1536` and `730`): both themes, tokens, console errors, failed requests.
- `held-page.mjs open "<url>" <dir> --cdp <your port>`, then `held-page.mjs look <dir> <shot>.png [--click … --key … --wait-text … --frames …]`: one page held across steps, for what happens live; console errors in `held-console.jsonl`, every write in `held-writes.jsonl`.
- `fresh-open.mjs "<url>" <shot>.png [--scheme dark]`: the address with no storage.

## The page

Stable hooks are `data-testid` and `data-component`; `apps/page/e2e/components-gate.spec.ts` lists the names and reaches every one.

**Experiments**, `#experiments` and `#exp:<n>`:

| Address | What it shows |
|---|---|
| `#experiments` | `ProjectList`: each experiment in a line, its best version, what got better or worse, or `Progress` alone while one is under way; `finished` or `stopped` once ended, no word at rest; the project's budget |
| `#exp:1` | `VersionList` alone: newest first, a mark a question, what became of each, `Progress` (a bar, `replaying 14 of 30`, `judging 40 of 216`) or `not judged` in place of marks |
| `#exp:1/compare:2` | that version beside the list: `CriterionGrid` (what you see, to improve, must not get worse; Worse, Same, Better, the score, its confidence interval), then every case, a `CaseGrid` each on the same tracks (`NodeCases`) |
| `#exp:1/v4` | a version from its first replay on: every criterion, case and pair in its place, a cell an outline (to replay), plain (to judge), then its answer; once judged, the same address shows its comparison |
| `…/p1` | the case beside it: both outputs, the judges' words; the list is now `VersionMenu`. With a final step, its output first, the step improved one press away |
| `#exp:1/setup`, `#exp:1/calibration` | the cases and questions; the pairs to label |

Walk: a row opens, the same row, × or Esc closes, the deepest first; Back and Forward follow; the list keeps its place and the keyboard goes to what opened, then back to the row. In the menu the button or the version open gives the list back, another version closes the case; ↑ ↓ move in it, elsewhere ↑ ↓ j k step through the pairs. A number in the results opens the cases behind it, said in `cases-shown`. A criterion is an identifier (`CriterionName`), its whole question and how it is answered in its tooltip; that and the interval's are the only places a sentence stands. Below 900 px one panel, the crumbs lead back.

**The tools** of a run: a facts line, then a filter, a list and a pane (`inspector`); `1` to `6` switch them, `j`/`k`, arrows, Enter, Esc, `c`, `y` work in each. **The frame**: the left menu, `run-header`, `address-bar` (`/`), `activity` (`a`), `theme-toggle`, `disconnected-banner`. **Call labs** and the **index** of projects.

## Judge

Each part on three counts: **done as specified, usable, finished**.

- **Read-only**: the page writes only Record, the calibration labels and, on the index, a purge. Any other acting control is a blocker.
- **Results only**: no explanation, command or sentence on the experiment pages but in those tooltips; an unsettled result is grey.
- **States**: empty, loading, failed, gone, a check that did not run, replays and judges under way. A blank page, a raw error or a wait with no end is a finding.
- **Live**: a run and an experiment followed as they happen. An act of the agent never closes what the person opened, nor moves what they read: from the first replay to the last answer nothing shifts, and half a criterion's answers show no result (`nothing-moves.spec.ts`). To see it: `bun apps/gbench/src/instance/slow-try.fixture.ts <port> <ms> mixed`, then an empty line to try the version and another to let its replays in.
- **Large**: a run of 200 calls; an experiment of 12 questions and 100 cases of 3 replays, where the pass has one: a version opens in under half a second, and scrolls smoothly.
- **Figures**: the same as `gbench show`, `show <version>`, `show compare:<n>/<pair>`, `show <run> --cost`.
- **Clean**: no console error or failed request, on load and through the walk.
- **Reachable**: the keyboard alone, a visible focus, body text at 4.5:1.

**Weights**. *Blocker*: a story stopped, data lost, a wrong or missing figure, an acting control, a key or personal data shown or written, an error on the page. *Major*: the page showing what did not happen, a figure that differs from the CLI's, something cut or scrolling sideways at the two sizes, a layout that is not the prototype's, a freeze, an act of the agent closing what was open. *Minor*: the rest.

**Verdict**: `ready` with no blocker or major standing, else `not ready`. The report goes to whoever asked: the inputs, the verdict, one table `# · weight · where · what · expected (source) · seen by`, the minors in a line each, then the questions the sources leave open.

## The paired walk

With `verify-graph-bench-cli`, that one drives and you watch: never run a verb or start a server, open the link it posts, hold that page, answer each step seen or not seen with a picture. Alone, run the commands yourself, bounded.
