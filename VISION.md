# graph-bench: product vision

*Written by the chief architect, December 2026. It sets direction, not features: each step is still planned on its own.*

## What graph-bench is

graph-bench is a local development bench for LangGraph projects, **driven by a coding agent and watched by a person**. The agent runs the graph, reads every model call, its cost and its prompt cache, and works on one call's prompt as plain text in a lab. The person watches the same work on a read-only page and keeps the decisions that cost money or change their project.

It exists because an LLM application is made of model calls that nobody sees well. Tracing tools show them after the fact. LangGraph Studio shows a graph to a person. graph-bench gives an **agent** a precise, scriptable view of every call and a safe place to experiment, so that the work of improving an LLM application can be done by an agent under a person's eye.

## Who it serves

- **The coding agent**, its main user. It reads compact text answers, follows `next:` lines and exit codes, and never has to guess a flag.
- **The person**, who owns the project, the keys and the budget. They watch on the page, agree to experiments in their own words, and confirm every change to their project.
- **Any LangGraph project**, in JavaScript or Python. No project is special. A customer's needs are taken for what they reveal about every project, never as a one-off.

## Principles

These hold across every version. A change that breaks one of them needs a decision recorded in its plan.

1. **Non-intrusive, and it just works.** gbench finds what it can on its own: the project's `langgraph.json`, the server on its default port, the graphs. It never writes into a person's project and never starts their server. When a change is needed, the agent proposes it and the person confirms.
2. **No weak links.** gbench relies only on the LangGraph Agent Server's API and streams, files it reads, and its own process. It never scrapes a console, a log or a UI. What it cannot know reliably, it says plainly instead of guessing.
3. **Attach by URL, couple to nothing.** graph-bench attaches to a project the way LangGraph Studio does. Nothing in the bench imports a project, and the examples import nothing of the bench.
4. **Clean on the machine.** One background instance per project folder. It stops itself when unused, so nothing is left behind. Records live on disk, so stopping loses nothing.
5. **The person keeps the money and the keys.** Only an explicit resend spends, inside an experiment the person agreed to, with their words recorded verbatim. The bench's key is its own variable. An agent's shell never holds a model key.
6. **A contract an agent can trust.** Every verb answers in text or `--json`, with a `next:` line runnable as printed and a stable exit code. The CLI's `--help` is the source of truth. The skill points at it, never copies it.
7. **Light and targeted tests.** Tests prove behaviour that matters and stay fast. Product quality is judged by verifiers walking the real product: the CLI against real Agent Servers, the page in a browser.
8. **Knowledge from evidence only.** What the bench remembers across experiments comes from results proven in the project's own experiments and confirmed by the person. It is never assumed, copied from elsewhere, or written unseen.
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

6. **A bench that learns from proven work.** An experiment that ends with a verdict the person agreed to (a variant kept, with the evidence of its rounds) becomes a **recipe**: the problem it addressed, the change, the measured effect, and the conditions it held under. Each project keeps its own recipes, in its records, as a knowledge base. The next experiment starts from them: the agent proposes recipes that fit the call in front of it as ideas to try, never as answers, and each new trial adds to their evidence or retires them. A recipe is written only after the agent proposes it to the person and the person confirms it. The bench improves with the work done on it, and nothing enters the knowledge base unseen.

Beyond these, the direction holds: more of what the person would otherwise do by hand moves to the agent, every step stays visible and confirmable, and the bench stays a guest in the person's project.

## What it will not be

- **Not a tracing or hosting platform.** It does not deploy graphs and does not replace LangSmith or LangGraph Studio.
- **Not a process manager.** It does not start, supervise or read the output of the person's servers.
- **Not tied to one customer's architecture.** A customer's request is taken for its general need, or declined with the reason.
