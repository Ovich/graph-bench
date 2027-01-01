# graph-bench: product vision

_This document sets the direction: who the product is for, what it is worth to them, and what it will not become. How each step is built is decided in its own plan, when real work calls for it._

## Vision statement

**Every change to an LLM application is decided on evidence, as quickly as a change to ordinary code is decided on its tests.**

graph-bench is the local workbench for **eval-driven development** of LangGraph applications. A coding agent does the work, the person sees everything and decides, and the project's own evals grow out of the changes it makes.

## Problem

A developer changes ordinary code, runs the tests, and knows. Change a prompt, a model or a step of an LLM application, and the output differs from run to run, better is a judgement, and the example that convinced you may be the only one that improved.

**The method is known.** Eval-driven development does for LLM applications what test-driven development does for code: say what good is, evaluate early and at every change, begin with a few real failures, and keep what was learned as evals that later changes must pass.

**The work it asks for is why it is skipped.** Each step is slow by hand, and comes before the first answer:

- **Seeing what went wrong.** A run is dozens of model calls across nested graphs. What each one was sent, and where a wrong sentence came from, takes a long read.
- **Collecting the cases.** The interesting one is deep in a conversation, on a certain state, with a certain memory. Rebuilding it takes longer than the fix.
- **Writing the graders**, and knowing whether they can be believed.
- **Telling a gain from luck.** The same version answers differently twice. One run each proves nothing.
- **Keeping it alive.** An eval set written once, apart from the daily work, drifts from what the application meets.

So people change prompts on impression, and evaluate before a release, if at all. What is missing is not another place to run evals. It is a way to get them **as a by-product of the change being made today**.

## Target users

| User                               | Who they are                                                                        | What they need                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Primary user**: the coding agent | works in the developer's project, through the CLI and its skill                     | short, exact answers it can act on; the next command; no waiting                                   |
| **Customer**: the developer        | owns the application and its results, often alone, working beside the agent or away | to see what is going on at a glance, to trust a result, to stay in control of goal, spend and code |

When the two pull apart, the agent's work comes first: nothing made for the page slows a command or changes an answer.

## Jobs to be done

1. **Understand a run.** When an answer is wrong, find the call that caused it and what it was given.
2. **Judge a change.** When a prompt, a model or a step changes, know whether it is better, on what, and what it cost elsewhere.
3. **Improve a step.** When something could be better, try many ideas cheaply and keep the one that holds.
4. **Keep what was won.** When a change is proven, keep its cases and its criteria, so that no later change undoes it unseen.
5. **Build a graph.** When a graph is new, shape it from its first run with the same loop.

## Value proposition

> **For** developers of LangGraph applications **who** change prompts, models and steps every day, **graph-bench is** a local workbench **that** replays the application's own recorded cases on the code before and after a change, and has the outputs compared blind. **Unlike** evaluation done as a project of its own, it starts from one recorded run, with no eval set to prepare first, no hosted service and no change to the application, and a coding agent runs it from end to end.

### What becomes easy

| Capability                              | Before                                  | With graph-bench                                                                                                                                                       |
| --------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **See everything**                      | read traces and logs, one tool for each | one page, live: every run, subgraph, model call, tool call and state change; the context as the model received it; the cost and the cache; what the agent is doing now |
| **Find the cause**                      | read a whole trace                      | go from a wrong sentence to the call that wrote it, and to where each value came from                                                                                  |
| **Run complex cases on complex graphs** | rebuild the situation by hand           | take a case from a real run, name it, and replay it: a step at any depth of nested graphs, or a whole graph with the store it had                                      |
| **Compare versions**                    | two outputs, side by side, from memory  | many cases, several replays each, judged blind, with how sure the result is                                                                                            |
| **Try many ideas**                      | set up each one by hand                 | a few cases first, more only if the idea deserves them                                                                                                                 |
| **Work unattended**                     | sit beside it                           | the agent works within the goal and the budget, and stops with an answer                                                                                               |

Others do parts of this well: tracing platforms see, evaluation frameworks score, replay tools run again. What graph-bench stands on is the whole loop in one place, on the developer's machine, with two things held to throughout: **any step of a nested graph is run again from its recorded state**, and **a difference counts only beyond the original's own noise, as blind judges see it**.

Two need something first: the exact context needs capture turned on, and a whole graph with its store is replayed for JavaScript graphs only, today. The README says how.

## Product strategy

**Evidence in proportion to the decision** is the idea everything else follows from. Checking a fix takes the two cases that were broken. Dropping an idea takes a handful. Shipping to every user takes many, and some that nobody tuned on. Paying for the last kind of evidence to make the first kind of decision is what makes evaluation too slow to use.

So an experiment has no fixed size. It is rehearsed on a few cases, then grows by **waves**: some recorded cases, then more, if the answer is worth more. What was run stays in the result, which gets surer. It can stop anywhere, and what is in stays true.

**Every experiment leaves something behind.** This is the direction, and not built yet. An experiment already holds what an eval is made of: real cases, criteria the person agreed to, judges, a verdict. When it ends, the agent proposes which cases and criteria are worth keeping, and the person decides. What is kept joins the project's evals, and the next changes are checked against them. Two kinds, as the method has them: what the application should learn to do, and what it must never lose. An eval of a model's answers is not a unit test: it is read with its noise, never as one pass or fail.

Most ideas fail. The team that finds the good one is the team that can afford to try many, so **the cost of being wrong about an idea is the number this product works to bring down.**

### Ownership

| Who                     | Owns                                                                                                                                                                                    |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **The person**          | the goal: what better is, what it may cost, what goes into their code, what the project's evals keep. How closely they follow is theirs to say in a sentence, never a mode to configure |
| **The project's agent** | the work, and what the results mean for the next step, with the person                                                                                                                  |
| **The skill**           | the method: where to look first, which cases, when to drop, repair or go on. It is text, because method improves with use                                                               |
| **The judging panel**   | the verdict on each pair, and nothing else. It never analyses the results or advises                                                                                                    |
| **The bench**           | the facts: it runs what it is told, compares like with like, counts, and says how sure that is                                                                                          |

**The agent sees everything the person sees, or more.** Bench and skill are one product, released together: when something is hard to use, the first question is which of the two should change.

**The bench doesn't forbid, it tells the truth.** It refuses two things: going over the budget, and what would make a result false. Few cases are not a false result. They are a weak one, and it shows.

## Quality promise

A result that can't be trusted is worth less than none. Every experiment is a paired comparison, and holds to this:

- **Real cases**, recorded from the application's own use.
- **The same conditions**: each version runs from its commit, on the same cases as its baseline.
- **Blind judges**: a fresh one for each file, apart from the agent that wrote the change, not knowing which side is new.
- **Noise measured**: the original is compared with itself. A difference it could have produced alone is not a difference.
- **Criterion by criterion**: no overall score hides that kindness was traded for speed. "Can't tell" is an answer.
- **A held-out check**: before something ships, the version can be run on cases no version has touched.

## Product principles

In order: when two conflict, the first wins.

1. **Honest about what it knows.** What cannot be known reliably is said, in a form the agent can act on, never guessed.
2. **The person's authority.** The goal, the budget and their code are always the person's call.
3. **Time to a decision.** A feature earns its place by bringing the next decision sooner, or making it surer for the same cost.
4. **Simple.** The smallest thing that answers the need. What nobody uses is removed.
5. **Overview first, detail on demand.** One look says whether a change did something, one click shows the two outputs. For the agent, every answer is capped and every item has an address.
6. **The page shows, the agent acts.** What a person must read an explanation to understand is a fault of the page.
7. **A guest in the project.** It discovers what it can and changes nothing in the project uninvited. Its state lives outside and goes in one command.
8. **Private by default.** Runs, prompts and results stay on the machine, but for what the model, the agent and the judges are sent. Keys belong to the person.
9. **Open to every participant.** A person or an agent on this machine follows any other's runs, labs and results live. Judges alone are kept blind.
10. **Knowledge with provenance.** What was learned names the experiment, the evidence, the model and the date it came from, and expires with them.

## Success measures

Nothing is sent home, so these are read on real projects, with the people who use them.

- **North star: the time from a change to a decision its owner trusts.**
- **Cost of a dropped idea**: the time and money spent before the answer is no.
- **Trust**: a verdict confirmed on held-out cases, and by the person when they read the outputs themselves.
- **Lasting gains**: how much of what was fixed is still right many changes later.
- **Autonomy**: how often the agent reaches an answer with no help beyond the goal and the budget.
- **Responsiveness**: the page and the commands answer as quickly during a run as at rest.
- **Adoption**: the time from install to the first run seen, then to the first verdict.

## Scope

- **Market segment, for now:** a single developer, on their own machine, with LangGraph applications in JavaScript or Python, served by LangGraph's Agent Server or running their graphs themselves.
- **Model providers:** Anthropic first; others behind the same adapter.
- **The CLI is the contract.** The Claude Code skill is its first adapter; other agents can drive the same CLI.
- **Later:** teams, shared results and CI gates, once the single-developer loop is proven.

**Non-goals**

- **Not an observability platform.** Seeing is a means; improving with evidence is the end.
- **Not an optimiser of scores.** The agent works toward what the person said they want to see.
- **Not a framework to adopt**, nor a project scaffolder. It adapts to the application, never the other way round.
- **Not an eval set to maintain by hand.** Evals come out of the work; one that no longer teaches anything is dropped.
- **Not a hosted service.** It runs where the code runs.

## Outcome roadmap

The product grows from use, not from anticipation: an outcome is worked on when real work on the released version shows what it needs, and its design follows that evidence.

| Horizon   | Outcome for the user                                                                                                           | State                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **Done**  | A run is understood down to each call, and a change is judged on real cases                                                    | in use: runs, recordings, call labs, experiments on a step or a whole graph                                            |
| **Now**   | An experiment is sound before it is paid for, and a result can be relied on and read at a glance                               | rehearsal, blind judging apart from the project's agent, a daily budget; a page that stays quick while the agent works |
| **Next**  | The project's evals grow with it: what an experiment proved is kept, and a later change that undoes it is seen                 | the cases, the criteria and the verdicts are recorded; keeping them from one experiment to the next is to be designed  |
| **Next**  | Any LangGraph project connects with no setup knowledge, and conversations of many turns are worked as naturally as one run     | the common cases work; the rest as real projects bring it                                                              |
| **Later** | The bench learns: each project keeps what its experiments showed, for and against, and the agent draws on it for its next idea | an idea, waiting for use to ask                                                                                        |

## Assumptions to keep testing

The vision rests on these. If real use proves one wrong, it changes first.

1. **Value:** developers want evidence for everyday changes, not only for releases.
2. **Usability:** a coding agent can run a sound experiment from a goal and a budget.
3. **Reliability:** blind model judges agree with the person often enough to decide on; the person's labels are how we know.
4. **Feasibility:** a recorded case can be replayed faithfully, whatever the graph does.
5. **Growth:** a few cases kept from each change make a better eval set than one written in advance.
6. **Viability:** an answer costs little enough to be asked for many times a day.
