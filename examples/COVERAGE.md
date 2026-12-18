# What the dev loop's data shows

`bun run dev:field --examples`, then `bun run dev:field feed all`. One row per component name of the prototype's legend (`aiview components` on `2026-12-03-graph-bench-views.prototype.html`, the `page` array, 94 names) and per verb, with the scenario that shows it. Graph ids end in `_py`; the workflows live in `py-graph/src/dev/`.

How to read it: a scenario named here puts the data that screen reads into the records; the rows were mapped from the page's behaviour and the CLI's output, not checked by eye in a browser. "any" means every scenario does. A row marked *prototype only* names the prototype's own chrome, which the product does not have.

Scenarios: `agent`, `thread`, `steps` (with thinking and an effort), `state`, `client` (an interrupt, then a resume), `fail`, `nested`, `wide`, `lab`, `refusal`, `capture-off`, `down`, `notserved`. Calls are `exact` because `--examples` turns capture on for the example project.

## The legend, name by name

| Name | Scenario |
| --- | --- |
| prototype-bar | prototype only (the page has its own dev bar instead) |
| components-legend | prototype only |
| graph-header, graph-bar, graph-tool | any (a run on a graph opens the graph tool) |
| graph-canvas | `wide` (overflowing), `nested`, `steps` |
| zoom-controls, minimap | `wide` (27 nodes: the drawing overflows) |
| graph-timeline, graph-playback | `steps`, `state`, `wide` (a run's steps in order) |
| cost-header, cost-bar, cost-stats | `agent`, `thread`, `steps` |
| cache-header, cache-bar, cache-tool, cache-stats | `agent` (run 2 reads what run 1 wrote), `thread` |
| cache-node-filter, cache-legend, cache-calls, cache-request-bar, cache-timeline | `agent`, `thread` (5m and 1h markers, a write then reads) |
| experiments-nav | any (the rail's entry) |
| the Experiments screens (node-replay: `Overview`, `StartWizard`, `ComparisonDetail`, `PairView`, `RunPage`, `CalibrationScreen`) | no scenario: each screen's states are in the page's unit tests (`apps/page/src/experiment/*.test.tsx`); a live walk fills them on `js-graph` and the stand-in with `lab --from-runs <graph_id> --node <node> --tag <t>`, `version pin`, `version add`, `experiment`, `budget`, `resend --tag <t> --versions original,<v>`, `compare` |
| lab-mode, lab-round-context | `lab` |
| call-model, call-parameters, call-block, call-context | `agent`, `steps` (parameters `thinking` and `effort`, kept because capture is exact) |
| top-bar, tool-tabs, address-bar | any |
| instance-switcher | any (one instance in the dev loop) |
| graph-switcher, graph-row | any (the example graphs: `agent_py`, `research_py`, `review_py`, `nested_py`, the six `dev_*_py`) |
| run-picker, run-header | any |
| sidebar-servers, server-row | any; `down` adds a server that does not answer |
| sources-status | any; `down` for a source that is not reachable |
| activity-bar | any |
| client-tool, client-header, client-bar, client-in, client-out, client-output, client-row, from-client | `client` (the input the client gave, the events it got back) |
| kind-chips | `client` (`text`, `step`, `change`, `desk`) |
| mismatch-row | `client` (the `change` that writes no state channel) |
| json-viewer, json-toolbar | `state`, `client` (payloads, values) |
| cell-overflow | `state` (the long `draft` text), `client` (payloads) |
| state-bar, state-snapshot, state-changes | `state`, `steps` |
| channel-index, channel-mini-index, channel-diff, channel-log | `state` (keyed list, long text, object keys, scalar, an internal channel) |
| run-steps | `steps`, `state`, `wide` |
| thread-timeline | `thread` (three turns on one thread) |
| calls-trace, calls-header, calls-bar, call-row | `agent` (model, tool, model), `steps`, `thread` |
| call-view, call-request, call-reply, reply-footer | `agent`, `steps` (a streamed and an unstreamed call, a thinking block) |
| empty-state | before the first feed, and `viewer` on an empty folder |
| no-graph-yet, start-command | right after `--examples` starts, until the server attaches |
| server-down-banner | `down` |
| not-served-banner | `notserved` (a graph re-pointed to a server that does not list it) |
| run-failed-banner | `fail` |
| call-stops, run-header (`stop ⚠`) | `refusal` (a call cut by `stop_reason: refusal` part-way through its JSON; the stand-in's `[refuse]` trigger, workflow `dev_refusal_py`) |
| capture-off, capture-status | `capture-off` (workflow `dev_capture_off_py`: a call the hook does not see, so `capture: exact 0/1`, from the stream; a lab from it is `assembled from the stream`) |
| attach-source | any (the server was attached by `gbench attach`; a `resend` carries the stand-in's placeholder key from the feed's shell, key-per-send#1251) |
| interrupt-pill | `client` (the run waits on a resume, then `resume` clears it) |
| proxy-status | `--examples` (it runs `capture on`): the shell's capture-state indicator, the server row's `capture on` / `loaded` / `bypass` / `off` from `doctor`'s state |

## Verbs

| Verb | Scenario |
| --- | --- |
| `attach`, `brief`, `doctor` | `--examples` attaches the server at start; `down` attaches a dead URL; `notserved` re-points a graph |
| `run`, `wait`, `resume` | `agent`, `thread` (`--thread`), `client` (`resume`) |
| `show` (graph, run, call, `--state`, `--client`, `--cost`, `--cache`, `--changed`, `--check`) | after any scenario |
| `lab`, `resend` | `lab` |
| `version`, `replay`, `experiment`, `human`, `note`, `notes`, `compare`, `decide`, `confirm`, `calibrate`, `golden`, `export`, `budget` | no scenario: their own tests (`apps/gbench/src/{versions,replay,experiment,compare,cost}/*.test.ts`) and the live walk above |
| `capture` | `--examples` runs `capture on` for the example project and `capture off` at Ctrl+C |
| `purge` | not scripted: it deletes the records the page shows |
