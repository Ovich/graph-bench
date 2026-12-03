# graph-bench

The LangGraph development tool: simple to run, on any project with LangGraph in it, with no coupling to the project.

It attaches to your running Agent Server by URL, the way LangGraph Studio does, and reads everything locally from the Agent Server's API and streams. A coding agent drives it with the `gbench` CLI; a person watches the same work on a read-only page: the graph and its runs, every model call with its context, what the calls cost and what the cache did, and experiments on any call as plain text, without changing the workflow.

Status: being built, sprint by sprint. Not usable yet.

License: MIT.

## Prerequisites

Bun ≥ 1.2, Node ≥ 20 (LangGraph's JS CLI), Python ≥ 3.11 with `uv`, git. `ANTHROPIC_API_KEY` in the environment only to run the examples' graphs or the probes, never for `bun test` or CI.

## Commands

```sh
bun install          # the workspace
bun test             # every workspace's tests
bun run typecheck    # tsc --noEmit in each workspace; bunx biome check . for lint and format
bun run build        # the page, then the gbench binary: dist/gbench (dist/gbench.exe on Windows)
```

Run it from your LangGraph project's folder: `gbench` starts (or joins) that folder's instance and prints a one-time link to the page; `gbench doctor --url http://localhost:2024` checks your Agent Server; `gbench --stop` stops the instance.
