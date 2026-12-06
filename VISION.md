# graph-bench: product vision

*Chief architect, December 2026. This document sets direction. How each step is built is decided in its own plan, when real work calls for it.*

## The problem

Coding agents have become reliable on deterministic software, where a change either passes or fails. On LLM applications they are not, and the reason is structural. Behaviour is probabilistic, quality is a judgement, and a change that reads as an improvement can make the system worse in ways that only show across many runs. Seeing an execution is not the hard part: tracing tools and LangGraph Studio already do it well. What is missing is a way for an agent to **reason about an LLM application with evidence**, and for the person who owns it to stay in command of what "better" means.

## What graph-bench is

graph-bench is an **AI-native development bench for LangGraph applications: agent first, human involved**.

It turns improvement of an LLM application into a disciplined loop:
- **Observe:** the agent targets exactly the part of an execution it needs, such as a node, a call, a block or a measure, and leaves the rest. Visibility is precise and on demand, never a flood of context.
- **Hypothesise:** the agent isolates the behaviour in question and forms a change.
- **Experiment:** it tests the change against actual results, repeated until the difference is real or ruled out.
- **Decide:** the person agrees to what is tried and what is kept.
- **Learn:** what was proven becomes knowledge for the next loop.

## Two roles

**The agent does the work.** The bench exists to make it effective: every interaction is designed to move the agent's work forward with the least friction and the least context. The agent never has to guess, wade through noise, or work around the tool.

**The person steers.** They do not operate the bench; they direct and judge. The bench gives them:
- **Intent:** a clear statement of the goal, the limits and the spend.
- **Observability:** of the process and its quality, as it happens.
- **Decisions:** at the moments that are theirs, each backed by evidence.

## Principles

1. **Agent effectiveness is the measure.** A feature that does not make the agent's work faster, surer or cheaper does not belong.
2. **Precision over volume.** The bench answers the question asked, at the depth asked. Context is the agent's scarcest resource.
3. **Evidence over impression.** Non-determinism is met with repetition and measurement, never with a single good-looking result.
4. **Human authority where it matters.** Spending, keeping a result, and changing the person's project are always the person's call, made with the evidence in front of them.
5. **Works with any LangGraph project, gets in the way of none.** The bench finds what it can on its own, proposes what it cannot do alone, and changes nothing without consent.
6. **No weak links.** It depends only on stable interfaces: LangGraph's API, files it reads, its own process. What it cannot know reliably, it says plainly.
7. **Leaves no trace.** It runs only while it is useful and keeps its knowledge on disk, not in a process.
8. **Knowledge earned and confirmed.** What the bench learns is proven in the project's own work and accepted by the person before it is kept.

## Direction

Each stage answers one question: what stands between the next team and value?

1. **Foundation:** the bench, its loop and its distribution, so it is available to any agent through a skill and a single command. *(Done.)*
2. **Effortless adoption:** connecting any LangGraph project with no setup knowledge, and operating cleanly on the person's machine.
3. **Real applications:** the shapes production systems take, such as multi-turn conversations and their configuration, worked as naturally as a single run.
4. **Frictionless delivery:** releases that are verifiable end to end, and a skill that always matches the bench it drives.
5. **A bench that learns:** each project builds its own knowledge base from what was proven, from research-proven patterns, and from how the person works. The agent draws on it to propose the next experiment, and every entry is confirmed by the person before it is kept.

Beyond these, the trajectory holds: more of the work moves to the agent, every step stays visible and accountable, and the bench remains a guest in the person's project.

## What it will not be

- **Not an observability platform.** Seeing is a means here; improving with evidence is the end.
- **Not an autonomous optimiser.** The person keeps authority over intent, spend and outcome.
- **Not a framework.** It adapts to the application, never the other way round.
