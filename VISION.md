# graph-bench: product vision

*Written by the chief architect, December 2026. It sets direction, not features: each step is still planned on its own.*

## What graph-bench is

graph-bench is a local development bench for LangGraph projects, **driven by a coding agent and watched by a person**. The agent runs the graph, reads every model call, its cost and its prompt cache, and works on one call's prompt as plain text in a lab. The person watches the same work on a read-only page and keeps the decisions that cost money or change their project.

Seeing a graph's execution is not new: tracing tools and LangGraph Studio show it well. What graph-bench adds is that it is **AI-native: agent first, with the human involved**.

Coding agents are already autonomous on deterministic code, where a test passes or fails. On LLM applications their autonomy is sharply limited, because outcomes are not deterministic and "better" is not certain. A change to a prompt can look right and still be worse, and only results measured over several tries show the difference. graph-bench exists to give the agent that ground to stand on: an experimentation loop driven by actual results, guided by human feedback, and confirmed by human decisions. Over time, the loop improves itself from what was proven.

## Who it serves, and how

graph-bench serves two users with two different jobs, and it is designed for both.

**The agent does the work.** graph-bench exists to make a coding agent effective at improving an LLM application: running graphs, reading calls, measuring cost and cache, and experimenting until a change is proven. Every part of the tool is judged by one question: does it help the agent get the work done, with no friction it does not need? Answers are compact and exact. The next step is always named. Failures say what to do. Nothing makes the agent guess, repeat itself or work around the tool.

**The person steers.** The person does not operate the bench; they direct the work and judge it. graph-bench gives them three things:
- **Vision:** a way to state what good means and what the agent may spend, in their own words, before work begins.
- **Observability:** the process and its quality, live and after the fact, on a page that shows exactly what the agent did and what it cost.
- **Decisions:** clear choices at the moments that are theirs, such as agreeing to an experiment, keeping a result, or approving a change to their project, each backed by its evidence.

**Any LangGraph project, in JavaScript or Python.** No project is special. A customer's request is taken for what it reveals about every project, never as a one-off.

## Principles

These hold across every version. A change that breaks one of them needs a decision recorded in its plan.

1. **Non-intrusive, and it just works.** gbench finds what it can on its own: the project's `langgraph.json`, the server on its default port, the graphs. It never writes into a person's project and never starts their server. When a change is needed, the agent proposes it and the person confirms.
2. **No weak links.** gbench relies only on the LangGraph Agent Server's API and streams, files it reads, and its own process. It never scrapes a console, a log or a UI. What it cannot know reliably, it says plainly instead of guessing.
3. **Attach by URL, couple to nothing.** graph-bench attaches to a project the way LangGraph Studio does. Nothing in the bench imports a project, and the examples import nothing of the bench.
4. **Clean on the machine.** One background instance per project folder. It stops itself when unused, so nothing is left behind. Records live on disk, so stopping loses nothing.
5. **The person keeps the money and the keys.** Only an explicit resend spends, inside an experiment the person agreed to, with their words recorded verbatim. The bench's key is its own variable. An agent's shell never holds a model key.
6. **A contract an agent can trust.** Every verb answers in text or `--json`, with a `next:` line runnable as printed and a stable exit code. The CLI's `--help` is the source of truth. The skill points at it, never copies it.
7. **Light and targeted tests.** Tests prove behaviour that matters and stay fast. Product quality is judged by verifiers walking the real product: the CLI against real Agent Servers, the page in a browser.
8. **Knowledge confirmed by the person.** Nothing enters a project's knowledge unseen. Each entry is proposed and confirmed, and kept for its evidence.
9. **Slow, plain versions.** Versions move only at a release the person chooses, one patch step at a time unless they say otherwise. The skill pins the exact bench version it was written for.

## The shape of the system

```
the person ── page (read-only, plus Pause) ──┐
                                             ├── instance (one per folder) ── Agent Server API ── the project's graphs
the agent ── skill ── gbench CLI ────────────┘          │
                                                        └── records (SQLite, per folder, on disk)
```

- **The CLI** is short-lived: one verb, one answer.
- **The instance** watches attached servers, records runs and calls, serves the page and answers the CLI.
- **The page** is a React view of the instance's read API.
- **`packages/langgraph`** speaks LangGraph's API in LangGraph's words; **`packages/anthropic`** is the bench's own client for resends.
- **Distribution.** One compiled binary per OS, on npm (`npx graph-bench`), released from CI with provenance. The skill ships separately as a Claude Code plugin marketplace (`Ovich/graph-bench-skills`), in the open Agent Skills format, and is the product's entry point for agents.

## How it evolves

Each stage is one plan, run and verified before the next is written. The order follows one question: what stops the next newcomer from getting value?

1. **The bench (0.1).** Runs, calls, cost, cache, labs and experiments, through the CLI and the page. Published on npm and installable as a skill. Done.
2. **Connect and operate.** A newcomer runs `gbench` in any LangGraph project and is told exactly how to serve it. The bench attaches as soon as the server answers, checks the project's config, and stops itself when unused. A CLI of another version never talks to a stale instance. The README covers the serving pitfalls of real projects.
3. **Conversations.** Most LangGraph applications are chat graphs that never pause. A new run on an existing thread and run config (the recursion limit, configurable values) let an agent drive a real multi-turn conversation and read each turn's calls and cost.
4. **Releases without friction.** Publishing from CI with provenance, the skill's pin and the plugin moving together at each release, and the plugin in Anthropic's directory.
5. **Deeper work on calls.** Comparing runs and turns, experiments that span several calls, and the cache read across a whole conversation. All of it stays text-first for the agent and visible to the person.

6. **A bench that learns.** Each project builds a knowledge base the agent draws on when it proposes the next experiment:
   - **proven recipes**: results its own experiments proved and the person agreed to;
   - **research-proven patterns**: known techniques worth trying;
   - **the person's mindset and way of working**.

   Each entry is proposed to the person before it is written. The shape is decided when real work calls for it, not before.

Beyond these, the direction holds: more of what the person would otherwise do by hand moves to the agent, every step stays visible and confirmable, and the bench stays a guest in the person's project.

## What it will not be

- **Not a tracing or hosting platform.** It does not deploy graphs and does not replace LangSmith or LangGraph Studio.
- **Not a process manager.** It does not start, supervise or read the output of the person's servers.
- **Not tied to one customer's architecture.** A customer's request is taken for its general need, or declined with the reason.
