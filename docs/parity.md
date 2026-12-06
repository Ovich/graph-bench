# Parity: what the page shows, what the CLI gives

The page and the CLI read the same records, so an agent reads everything a person sees (one-design#D6, #D16). One row per component of the views prototype (91 names; the prototype's own `prototype-bar` and `components-legend` are not built). **Chrome** (bars, headers, banners, tabs, toolbars) shows no data of its own: `—`, "no data (chrome)".

Reading a row: the command prints the data as text; with `--json` it prints one envelope `{kind, address, data, truncated, next, text, exit}`, and the last column is the path into it. `gbench show --help` lists every form.

`tests/conventions/parity.test.ts` checks this file: every `data-component` name in `apps/page/src` is a row, and every row that is not chrome names a command whose verb and flags `gbench <verb> --help` lists.

| Component | What data | CLI command | `--json` path |
| --- | --- | --- | --- |
| `graph-header` | no data (chrome) | — | — |
| `graph-bar` | no data (chrome) | — | — |
| `cost-header` | no data (chrome) | — | — |
| `cost-bar` | no data (chrome) | — | — |
| `cache-header` | no data (chrome) | — | — |
| `cache-bar` | no data (chrome) | — | — |
| `experiments-header` | no data (chrome) | — | — |
| `experiments-bar` | no data (chrome) | — | — |
| `top-bar` | no data (chrome) | — | — |
| `instance-switcher` | the folder's instance: port, running | `gbench doctor` | `data.instance` |
| `graph-switcher` | the attached graphs | `gbench doctor` | `data.servers` |
| `tool-tabs` | no data (chrome) | — | — |
| `run-picker` | a graph's runs, newest first | `gbench show <graph_id>` | `data.runs` |
| `address-bar` | no data (chrome) | — | — |
| `sidebar-servers` | the attached servers, their graphs and capture | `gbench doctor` | `data.servers` |
| `experiments-nav` | every experiment: state, spend, rounds, kept | `gbench experiment --list` | `data.experiments` |
| `server-row` | one server: url, language, state, capture | `gbench doctor` | `data.servers[]` |
| `graph-row` | one graph: server, language, state | `gbench show <graph_id>` | `data.graph` |
| `sources-status` | where the run's calls come from (stream, state, hook) | `gbench show <graph_id>/<run>` | `data.run`, `data.calls[].capture` |
| `activity-bar` | no data (chrome) | — | — |
| `run-header` | the run: status, thread, who started it, duration, interrupt, error | `gbench show <graph_id>/<run>` | `data.run` |
| `client-tool` | the Client tool: input, custom stream events, output | `gbench show <graph_id>/<run> --client` | `data` |
| `client-header` | no data (chrome) | — | — |
| `client-bar` | no data (chrome) | — | — |
| `kind-chips` | the kinds of the custom events and their counts | `gbench show <graph_id>/<run> --client --kind <k,…>` | `data.out[].kind` |
| `client-in` | what the run was given, as the records hold it | `gbench show <graph_id>/<run> --client` | `data.in` |
| `client-out` | the custom stream events in order: time, node@step, kind, summary | `gbench show <graph_id>/<run> --client` | `data.out` |
| `client-output` | the run's final values on the output channels | `gbench show <graph_id>/<run> --client` | `data.output` |
| `client-row` | one custom event, whole | `gbench show <graph_id>/<run>/client/out/<n>` | `data.payload` |
| `mismatch-row` | a `change` with no state write | `gbench show <graph_id>/<run> --client` | `data.out[].mismatch` |
| `json-viewer` | any payload as JSON | `gbench show <graph_id>/<run>/client/out/<n> --json` | `data.payload` |
| `json-toolbar` | no data (chrome) | — | — |
| `state-bar` | no data (chrome) | — | — |
| `state-snapshot` | the state at a step | `gbench show <graph_id>/<run>/state@<step>` | `data.items` |
| `state-changes` | the channels the run changed, ranked | `gbench show <graph_id>/<run> --state` | `data.changed`, `data.otherChanged` |
| `channel-index` | the channels, ranked, with what each step wrote | `gbench show <graph_id>/<run> --state --all` | `data.changed`, `data.otherChanged` |
| `channel-mini-index` | the channels the run changed | `gbench show <graph_id>/<run> --state` | `data.changed` |
| `channel-diff` | every step that changed a path, shaped by its values | `gbench show <graph_id>/<run> --changed <path>` | `data.items` |
| `run-steps` | one line per step, a node's input and result | `gbench show <graph_id>/<run> --state --steps` | `data.items` |
| `thread-timeline` | the runs of a thread, each its ranked changes | `gbench show <graph_id>/thread:<id>` | `data.items` |
| `channel-log` | a channel's log: every write, run, writer@step, change | `gbench show <graph_id>/thread:<id> --channel <c>` | `data.items` |
| `calls-trace` | the run's model calls and tools, in order | `gbench show <graph_id>/<run>` | `data.calls` |
| `calls-header` | no data (chrome) | — | — |
| `calls-bar` | no data (chrome) | — | — |
| `call-row` | one model call or tool: time, path, model, tokens, tags | `gbench show <graph_id>/<run>` | `data.calls[]` |
| `call-view` | one model call whole | `gbench show <graph_id>/<run>/<call>` | `data` |
| `call-request` | the request's blocks, in the cache prefix's order | `gbench show <graph_id>/<run>/<call>` | `data.context` |
| `call-reply` | the reply's blocks | `gbench show <graph_id>/<run>/<call>` | `data.response` |
| `reply-footer` | stop reason, usage, timing | `gbench show <graph_id>/<run>/<call> --read usage` | `data.stopReason`, `data.timing`, `data.usage` |
| `graph-tool` | the graph: nodes and edges | `gbench show <graph_id>` | `data.structure` |
| `graph-canvas` | the graph's nodes and edges | `gbench show <graph_id>` | `data.structure` |
| `zoom-controls` | no data (chrome) | — | — |
| `minimap` | the graph's nodes and edges | `gbench show <graph_id>` | `data.structure` |
| `graph-timeline` | the run's steps, the nodes each ran | `gbench show <graph_id>/<run> --state --steps` | `data.items` |
| `graph-playback` | no data (chrome) | — | — |
| `cost-stats` | the run's cost, tokens, cache read share, per node costliest first | `gbench show <graph_id>/<run> --cost` | `data` |
| `cache-tool` | the run's cache: each call's outcome and cause | `gbench show <graph_id>/<run> --cache` | `data` |
| `cache-stats` | read, written, plain tokens, read share, cost | `gbench show <graph_id>/<run> --cache` | `data.share`, `data.read`, `data.written`, `data.plain`, `data.cost` |
| `cache-node-filter` | the calls of one node | `gbench show <graph_id>/<run> --cache --node <name>` | `data.calls` |
| `cache-legend` | no data (chrome) | — | — |
| `cache-calls` | each call's outcome and cause | `gbench show <graph_id>/<run> --cache` | `data.calls` |
| `cache-request-bar` | a call's request blocks and its markers | `gbench show <graph_id>/<run> --cache` | `data.calls[].blocks`, `data.calls[].markers` |
| `cache-timeline` | when each call was sent, read, answered | `gbench show <graph_id>/<run> --cache` | `data.calls[].timing` |
| `experiments-tool` | the open experiment: mandate, state, spend, rounds, verdicts | `gbench show '@exp'` | `data` |
| `experiment-head` | the experiment's question and state | `gbench show '@exp'` | `data` |
| `pause-toggle` | whether the person paused the experiment | `gbench show '@exp'` | `data.pause` |
| `experiment-picker` | an experiment by number | `gbench show exp:<n>` | `data` |
| `experiment-budget` | the spend against the budget | `gbench show '@exp'` | `data` |
| `experiment-state` | proposed, agreed, paused, ended | `gbench show '@exp'` | `data` |
| `experiment-mandate` | what the person agreed | `gbench show '@exp'` | `data.mandate` |
| `experiment-steps` | the rounds, by the call they ran on | `gbench show '@exp'` | `data.calls` |
| `experiment-decision` | the verdicts | `gbench show '@exp'` | `data.verdicts` |
| `experiment-peers` | the peers' verdicts, blind by `--by` | `gbench show '@exp' --by <peer>` | `data.verdicts` |
| `lab-mode` | a lab: its call, match, spend, files | `gbench show lab:<name>` | `data` |
| `lab-rounds` | a variant and its tries | `gbench show v:<variant>` | `data` |
| `lab-round-call` | a try's reply, usage and timing | `gbench show v:<variant>/t:<n>` | `data` |
| `lab-round-parent` | what changed and why, its replies beside its parent's | `gbench show v:<variant> --brief` | `data` |
| `lab-round-context` | the variant's files against its parent's | `gbench show v:<variant> --diff` | `data` |
| `call-model` | the call's model | `gbench show <graph_id>/<run>/<call>` | `data.row.model` |
| `call-parameters` | max_tokens, temperature, tool_choice, thinking | `gbench show <graph_id>/<run>/<call>` | `data.parameters` |
| `call-block` | one block of a call | `gbench show <graph_id>/<run>/<call>:<block>` | `data` |
| `call-context` | the call's messages | `gbench show <graph_id>/<run>/<call> --context-diff` | `data` |
| `empty-state` | no data (chrome) | — | — |
| `no-graph-yet` | no graph attached: the project's graphs and the command that serves them | `gbench` | `data` |
| `start-command` | the command that starts the project's server | `gbench` | `next` |
| `proxy-status` | the capture state of each server | `gbench doctor` | `data.servers` |
| `server-down-banner` | no data (chrome) | — | — |
| `not-served-banner` | no data (chrome) | — | — |
| `run-failed-banner` | no data (chrome) | — | — |
| `interrupt-pill` | the threads waiting on a resume | `gbench show '@interrupted'` | `data.threads` |
| `from-client` | no data (chrome) | — | — |
