# What the dev loop's data shows

`bun run dev:field --examples`, then `bun run dev:field feed all`. One row per screen and per verb, with the scenario that shows it. Graph ids end in `_py`; the five workflows live in `py-graph/src/dev/`.

Not covered: the prototype's component legend (`aiview components` on #1108, 94 names) was not available to the author, so rows follow the page's own feature folders (`apps/page/src/*`) and the CLI's verbs. Add the missing legend names as rows.

## Screens and components

| Area | What | Scenario | Status |
| --- | --- | --- | --- |
| runs | run list, a successful run | `agent`, `steps`, `state` | shown |
| runs | a failed run (error text) | `fail` | shown |
| runs | an interrupted run, then resumed | `client` | shown |
| runs | a thread over several runs | `thread` (3 turns) | shown |
| runs | parallel fan-out | `steps` (`do` x3) | shown |
| calls | non-streamed call | `steps` (`write`, `disable_streaming`) | shown |
| calls | streamed call | `agent`, `thread` | shown |
| calls | tool call and tool result | `agent` | shown |
| calls | `capture: stream` (from stream) | every scenario | shown |
| calls | `capture: exact` | needs `gbench capture on`, which edits the example's virtual environment | not produced: not wired into the dev loop |
| calls | thinking / effort on a call | `steps` asks `thinking`; the stand-in thinks 0 tokens and the stream does not carry the parameter | not produced: only a captured call shows it |
| cost | per-node cost | `agent`, `thread` | shown |
| cache | a write, then a read | `agent` run 1 then 2; `thread` turns 2-3 | shown |
| cache | 5m and 1h TTLs | `agent` (5m), `thread` (1h) | shown |
| cache | rules broken (five markers, mixed ttl) | `agent_py` inputs `five markers`, `mixed ttl` | by hand: `gbench run agent_py --input ...` |
| state | keyed list, long text, object keys, scalar, internal channel | `state` | shown |
| state | thread view, state over turns | `thread` | shown |
| client | text, step progress and result, desk events | `client` | shown |
| client | change matching a channel; change with no state write | `client` | shown |
| graph | subgraph and its x-ray | `nested` (`nested_py`), `steps` (review) | shown |
| graph | a graph large enough to overflow (zoom, minimap) | none | not produced: no large example graph yet |
| states | server down | `down` (an attached URL nothing answers) | shown |
| states | a graph not served | none | not produced: needs a graph removed from a running server |
| labs | a lab from a call, resent to the stand-in | `lab` (a `stream` call, so its unknown parts are said) | shown |
| labs | a lab from an exact call | needs capture | not produced (see calls) |
| experiments | mandate, rounds, a verdict | none | not produced: the agreement is the person's words; do it by hand with `gbench experiment ... --mandate` |
| frame | dev bar, sidebar, theme, attention | the page itself | shown |

## Verbs

| Verb | Scenario |
| --- | --- |
| `attach`, `brief`, `doctor` | `--examples` attaches the server at start; `down` attaches a dead URL |
| `run`, `wait`, `resume` | `agent`, `thread` (`--thread`), `client` (`resume`) |
| `show` (graph, run, call, `--state`, `--client`, `--cost`, `--cache`, `--changed`, `--check`) | after any scenario |
| `lab`, `resend` | `lab` |
| `experiment`, `verdict` | not scripted (see above) |
| `capture`, `purge` | not scripted (`capture on` edits the example's environment) |
