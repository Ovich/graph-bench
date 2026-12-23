# graph-bench: product vision

_This document sets direction. How each step is built is decided in its own plan, when real work calls for it._

## The problem

On deterministic code, a coding agent can check its own work: a test passes or fails. On an LLM application it cannot. Behaviour varies from run to run. Quality is a judgement. And a prompt change that looks better on one run can be worse across twenty. Seeing an execution is not the gap: LangSmith, LangGraph Studio and tracing tools show it well, and eval frameworks score outputs. The gap is an agent that can **change an LLM application and know, with evidence, whether it got better**, on its own for as long as it takes, while the person who owns the application says what they want to see and what it may cost.

## What graph-bench is

graph-bench is a **local, agent-first bench for making LangGraph applications better**. It is driven by a coding agent through a CLI and a skill. **The agent gets a goal and works until it has an answer or the project's budget is spent; it never waits for the person**, who can look at a page in their browser, steer or step in at any moment, and leave again. It needs no account and no hosted service, and nothing leaves the machine except the model calls the budget pays for.

No change is kept on impression: every one is a version of the code, measured on the application's own recorded conversations, and good only when the evidence says so. It turns improvement into a loop:

- **Observe:** a summary of what ran (cost, failures, variance) first, then targeted drill-down to the step, call or block that matters. Every answer is bounded and every item is addressable, so the agent pays only for the context it needs.
- **Hypothesise:** the agent reads where the outputs fail, and forms one change.
- **Try:** the change is a commit. The bench replays the conversations on it and has them judged until it can say, question by question, better, worse, or that it can't tell, and how much could still hide. The bench judges significance; the agent does not eyeball it.
- **Finish:** the best version is confirmed on recorded conversations no version had run on, and where the person finally sees the result.
- **Learn:** what was proven, and what failed, becomes knowledge for the next loop.

**The bench doesn't forbid, it tells the truth.** It refuses two things: going over the budget, and anything that would make a result false (a conversation that can't be replayed as it was, files that are no commit, a judge told which side is new). Everything else it says, and the agent decides.

## How an experiment works

**An experiment is one file.** The person's lines come first: what they want to see, the step whose output they finally see, the step to improve. The rest is the agent's: the conversations, the questions a version must win, those that must not get worse, when to stop. Who decided a line is where it stands. To change the experiment, the agent edits the file.

A question is asked in one of four ways: which of two outputs is better, yes or no, a grade from 1 to 5 that says what each means, or a check, a program. It is asked at the step being improved, or at the final one.

Five commands run it:

1. **`start`** checks the file against what was recorded and opens the experiment; nothing is replayed yet. It also counts the cases where the final step uses something the improved step wrote: improving a step nobody sees the result of is the costliest mistake there is.
2. **`try`** makes a folder's last commit the next version, replays it on as many of the recorded cases as asked, more when typed again with more, has it judged against the original (or another version), and gives the verdict.
3. **`show`** and **`why`** go into it: a verdict, one case whole, the model asked why it answered so.
4. **`finish`** confirms a version on recorded conversations no version ran on, and writes the report.

The same line again continues, whatever interrupted it, and every answer ends with the next line to run.

**The evidence is per question**: how many cases went up and down, read as better, worse, can't tell, or, for what must not get worse, no loss seen. There is no overall winner. A case counts once, as the average of its replays, and the turns of one conversation count as one.

**Nobody judges their own work.** Fresh judges, one for each file, read the outputs without knowing which side is new. The person can label some pairs on the page when they have time, and the bench then says how far each judge agrees with them; nothing waits for it.

**An agent that writes both the versions and the questions could improve the score instead of the product.** What guards against it: the judges are blind; the result is confirmed on conversations never worked on; each further look at them asks for stronger evidence; a question changed on the way counts as another try, and the result is also given under the first questions; and everything decided without the person is marked so, its outputs kept to be judged again.

## How the work is shared

**The person gives the goal and the budget, and decides what goes into their code.** The budget is the project's, set once in their words; what is left pays for any experiment without asking again. A version is a commit beside their code, so an experiment that ends overnight waits for nothing.

**The agent does everything else**, and asks once, at the start, for what only the person can give. How to go on is its own to settle. What is right is not: a case where it is unclear is marked disputed, and the results are given with and without it.

**Working closely is an instruction, not a mode.** "Show me each version before you run it": the agent does so for as long as the person says, and the bench behaves the same.

**The page shows results; doubts are for the agent.** It opens on an overview, and each detail comes on a click. A result that isn't settled is grey, not a sentence.

## Building a graph from scratch

A core workload, for any project: an agent builds a new LangGraph graph, and the person shapes it with it. The loop is the one above, run from the first line of code: see one run, record some conversations, replay each many times, look at what the calls did, change a prompt or the code, try again. A new graph's first runs must be recorded; what is missing for this is built when real use asks (rule 0).

What it does not become: a test suite, CI, a dataset manager, a general-purpose eval framework detached from the application's own conversations, or a project scaffolder. It stays a bench, kept as simple as the work allows.

## Principles

1. **The agent never waits.** The measure of every feature is whether it makes the agent's work faster, surer or cheaper, alone for as long as a night.
2. **Bounded, targeted context.** Overview first, detail on demand, every answer capped and every item addressable. Context is the agent's scarcest resource.
3. **Evidence decides.** Results are measured, compared under the same conditions (each version at its commit, each conversation with the config it ran with), and judged by the bench. "Can't tell" is an honest answer.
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
4. **Experiments that run on their own:** a goal, a budget, one file, and an answer in the morning, for a step or a whole graph. _(In use: `start`, `try`, `show`, `why` and `finish`; blind judges and checks; waves of cases; every project's experiments on one page to come.)_
5. **A bench that learns:** each project keeps a local knowledge base drawn from its own experiments, positive and negative, from research-proven techniques, and from how the person works. The agent draws on it to propose the next experiment. A question that keeps coming back becomes an evaluation the project keeps, once the person says so and has labelled some answers.

Throughout, releases stay verifiable end to end, and the skill always matches the bench it drives.

## What it will not be

- **Not an observability platform.** Seeing is a means; improving with evidence is the end.
- **Not an optimiser of scores.** The agent works on its own, but toward what the person said they want to see, within their budget, and the outcome is theirs to take.
- **Not a framework.** It adapts to the application, never the other way round.
- **Not a hosted service.** It runs where the code runs.
