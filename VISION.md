# graph-bench: product vision

_This document sets direction. How each step is built is decided in its own plan, when real work calls for it._

## The problem

A developer changes ordinary code, runs the tests, and knows. Change a prompt, a model or a step of an LLM application, and nobody knows. The output differs from run to run, better is a judgement, and the example that convinced you may be the only one that improved. So people ship on impression, or stop touching what works.

Tracing tools show what happened. Eval frameworks score what you prepared in advance. Neither answers the question asked twenty times a day: **I changed this, what did it do?**

## What graph-bench is

graph-bench makes that question cheap to ask and hard to get wrong. It takes what the application really received, runs the code before and the code after on it, and has the two outputs compared by judges who don't know which is which. The answer takes minutes, on the developer's own machine, with no dataset to build first.

It is a development tool. An experiment diagnoses the effect of a change, the way a profiler diagnoses a slow function: you reach for it while you work, look, and change something else. A coding agent drives it, through a CLI and a skill. The person says what better means and what it may cost.

## Evidence in proportion to the decision

This is the idea everything else follows from. Checking a fix takes the two cases that were broken. Dropping an idea takes a handful. Shipping a change to every user takes many, and some that nobody tuned on. **Paying for the last kind of evidence to make the first kind of decision is what makes evaluation too slow to use.**

So an experiment has no size. It has a goal, questions and an original, and it grows by **waves**: some recorded cases, then more, if the answer is worth more. What was run is never run again, and each wave makes the whole result surer, the noise band included. It can stop anywhere, and what is in stays true.

Most ideas fail. The team that finds the good one is the team that can afford to try many, so the cost of being wrong about an idea is the number this product works to bring down.

## Who decides what

- **The person holds the goal**: what better is, what it may cost, what goes into their code. They work as close as they like, wave by wave with the agent or away until morning. That is theirs to say in a sentence, never a mode to configure.
- **The skill holds the method**: where to look first, which ideas to try, how many cases, when to drop, repair or go on. Method improves with use, and it bends to the person's way of working, so it is written as text and not built into the program.
- **The bench holds the facts**: it runs what it is told, compares like with like, counts, and says how sure that is. It has no opinion on what to do next.

CLI and skill are one product, released together. When something is hard to use, the first question is which of the two should change.

**The bench doesn't forbid, it tells the truth.** It refuses two things: going over the budget, and what would make a result false (a case that can't be replayed as it was, files that are no commit, a judge told which side is new). Few cases are not a false result. They are a weak one, and it shows.

## Why the answer can be trusted

- **Real inputs.** Cases are recorded from the application's own use, not invented for the test.
- **The same conditions.** Each version runs from its commit, on the same cases as what it is compared with.
- **Blind judges.** A fresh one for each file, never the agent that wrote the change.
- **Noise measured, not assumed.** The original is compared with itself. A difference it could have produced alone is not a difference.
- **Question by question.** No overall score hides that kindness was traded for speed. "Can't tell" is an answer.
- **A last check on fresh cases.** An agent that writes both the versions and the questions can end up improving the score instead of the product. Before something ships, the version can be run on cases no version has touched.

**The page shows it, it doesn't explain it.** Criteria, cases, pairs, the interval against the noise band: one look says whether a change did something, one click shows the two outputs. Words that have to be read to understand a result are a fault of the page.

## Building a graph from scratch

A core workload, for any project: an agent builds a new LangGraph graph, and the person shapes it with it. The loop is the one above, run from the first line of code: see one run, record some conversations, replay each many times, look at what the calls did, change a prompt or the code, try again. A new graph's first runs must be recorded; what is missing for this is built when real use asks (rule 0).

What it does not become: a test suite, CI, a dataset manager, a general-purpose eval framework detached from the application's own conversations, or a project scaffolder. It stays a bench, kept as simple as the work allows.

## Principles

1. **Time to an answer.** The measure of every feature is whether it brings the next decision sooner, or makes it surer for the same cost. Nothing is a prerequisite that the question doesn't need.
2. **Bounded, targeted context.** Overview first, detail on demand, every answer capped and every item addressable. Context is the agent's scarcest resource.
3. **Evidence informs, people decide.** The bench says what changed and how sure it is. It never stops an experiment, demands more, or declares one finished.
4. **The person's authority.** The goal, the budget and what goes into their code are always the person's call, made with the evidence in front of them.
5. **A guest in the project.** gbench discovers what it can, proposes what it cannot do alone, and never writes into the project or starts its servers on its own. Its state lives outside the project and can be removed in one command, and it runs only while it is useful.
6. **Honest about what it knows.** Every external interface sits behind an adapter. When one changes or a fact cannot be known reliably, the bench says so in a form the agent can act on, never in a guess.
7. **Private by default.** Runs, prompts and results stay on the machine. Keys belong to the person, never to the agent's shell. The page is served on this machine by default; that is a default, not a guard (a local tool, AGENTS.md rule 0d).
8. **Knowledge with provenance.** Every piece of knowledge traces to the experiment or source it came from, with its evidence, model and date, and expires when they change.
9. **Collaborative by default.** Any participant on this machine, person or agent, follows any other agent's runs, labs and results live, as they happen; nothing one agent does is hidden from the rest.

## Scope

- **For now:** a single developer, on their own machine, working on LangGraph applications in JavaScript or Python, served by LangGraph's Agent Server.
- **Experiments:** speak the model provider's own API. Anthropic comes first; other providers are added behind the same adapter.
- **The CLI is the contract.** The Claude Code skill is its first adapter; other agents can drive the same CLI.
- **Not yet:** teams, shared results and CI gates. They come once the single-developer loop is proven.

## Direction

The product grows from use, not from anticipation: each stage starts when real work on the released version shows what it needs, and its design follows that evidence.

Each stage answers one question: what stands between the next team and value?

1. **Foundation:** the bench, its loop, and its distribution on npm with a skill. _(Released as 0.1.0.)_
2. **Effortless adoption:** any LangGraph project connects with no setup knowledge, and the bench runs cleanly on the person's machine.
3. **Real applications:** multi-turn conversations and run configuration, worked as naturally as a single run, and recording enough separate ones made easy. This follows adoption immediately, because most production graphs are conversational.
4. **Experiments as a daily tool:** a first answer in minutes, wave by wave, for a step or a whole graph, with the person beside the agent or away. _(In use: `start`, `try`, `show`, `why` and `finish`; blind judges and checks. Being built: waves of any size on any recorded case.)_
5. **A bench that learns:** each project keeps a local knowledge base drawn from its own experiments, positive and negative, from research-proven techniques, and from how the person works. The agent draws on it to propose the next experiment. A question that keeps coming back becomes an evaluation the project keeps, once the person says so and has labelled some answers.

Throughout, releases stay verifiable end to end, and the skill always matches the bench it drives.

## What it will not be

- **Not an observability platform.** Seeing is a means; improving with evidence is the end.
- **Not an optimiser of scores.** The agent works toward what the person said they want to see, within their budget, and the outcome is theirs to take.
- **Not a framework.** It adapts to the application, never the other way round.
- **Not a hosted service.** It runs where the code runs.
