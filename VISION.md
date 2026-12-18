# graph-bench: product vision

_This document sets direction. How each step is built is decided in its own plan, when real work calls for it._

## The problem

On deterministic code, a coding agent can check its own work: a test passes or fails. On an LLM application it cannot. Behaviour varies from run to run. Quality is a judgement. And a prompt change that looks better on one run can be worse across twenty. Seeing an execution is not the gap: LangSmith, LangGraph Studio and tracing tools show it well, and eval frameworks score outputs. The gap is an agent that can **change an LLM application and know, with evidence, whether it got better**, while the person who owns the application stays in command of what "better" means and what it may cost.

## What graph-bench is

graph-bench is a **local, agent-first bench for eval-driven development of LangGraph applications, with the person in command**. It is driven by a coding agent through a CLI and a skill. The person watches and decides on a page in their browser. It needs no account and no hosted service, and nothing leaves the machine except the model calls the person has agreed to.

Eval-driven development means no prompt change is kept on impression: every change is an experiment, measured on the application's own recorded cases against a rubric the person approved, and kept only when the evidence says it is better. It turns improvement into a disciplined loop:

- **Observe:** a summary of what ran (cost, failures, variance) first, then targeted drill-down to the node, call or block that matters. Every answer is bounded and every item is addressable, so the agent pays only for the context it needs.
- **Hypothesise:** the agent isolates the behaviour in question, down to a single model call, and forms a change.
- **Experiment:** the change is tried against a measure of "better" the person agreed to, repeated until the bench can say, criterion by criterion, **better, worse or the same**, at a stated sample size and cost. The bench judges significance; the agent does not eyeball it. A win at one call is confirmed on the whole graph before it counts.
- **Decide:** the person keeps a result, or rejects it, from a decision record the bench assembles: the change, the measured effect, its confidence, the cost.
- **Learn:** what was proven, and what failed, becomes knowledge for the next loop.

## How an experiment works

An experiment answers one question about one call, such as "do the summary's lines read clearer, with no claim the source doesn't back?". The agent sets it up one step at a time, and the person reviews each step on the page and gives their ok:

1. **Cases:** recorded calls from the real application, split into **tuning cases**, which the agent works on, and **test cases**, kept aside and used once at the end.
2. **Rubric:** what "better" means, as criteria the person approves. Each criterion names its grader: the **AI judge** (blind, pairwise, a pick per criterion), a **single grader** (one criterion, each answer graded alone against its sources, with the claims it flags), or a **code check** (a deterministic script). Any criterion can be a **guardrail**: the version must not be clearly worse on it. Grades are 1–10, or 1–5 against anchors written in the rubric.
3. **Mandate:** the budget, and when the agent must ask.
4. **Start:** the person's yes. The bench draws the **baseline** (today's prompt, sampled on every tuning case) and runs a **self-check** (the baseline against itself, each pair in both orders) to show the judges are consistent before any version counts.
5. **Calibration:** the person labels 30 baseline pairs once per rubric, blind, A / tie / B on each criterion (`gbench calibrate`). Each criterion's grader is then **trusted** when its agreement with the person (Cohen's κ) reaches 0.6, **not trusted** below, or **not calibrated** when the person skips it. Where they disagree, the agent asks the person why, proposes a rubric fix, and verifies it on 20 fresh pairs. A change to the rubric, the judge model or its brief asks for calibration again.

Then the loop runs. The agent writes a version, the bench samples it, fresh judges compare its answers with the baseline's case by case without knowing which is which, and the bench gives the **evidence per criterion**: on each, the version's win rate over the cases with its 95 % confidence interval, read as better, worse or the same, beside the grader's trust. There is no overall winner: the version's own targets come first, and each guardrail reads **held**, **breached** (clearly worse, case by case) or **not checked**. Code checks can be dry-run on existing answers for free before anything is judged. The person keeps a version or not; a keep counts only once fresh samples confirm it (its targets hold up and every guardrail is read and held), and a rubric change undoes confirmations still pending. The test cases then show whether the gain holds on cases the agent never tuned on.

Runs are never self-judged: the evidence comes from fresh judges and scripts under the person's rubric, never from the agent that wrote the version. The person can read every pair, see each criterion's pick and the judge's reason, and the flags; calibration is how they check a judge.

_Planned:_ error analysis of the baseline in the wizard, so recurring failures become criteria.

## How the work is shared

**The agent does the work, within an envelope the person sets.** The person approves a mandate once: the goal, the measure of better, the budget, what may be changed. Inside it, the agent works freely; the bench enforces the budget and pauses at its limits. The person is asked only at the edges: leaving the envelope, keeping a result, changing their project.

**The person steers and observes.** They see the process and its quality as it happens, can pause or redirect at any time, and the bench tells the agent exactly what changed when they do. They can also explore the page directly.

## Building a graph from scratch

A core workload, for any project: an agent builds a new LangGraph graph, and the person shapes it with it. The loop is the one above, run from the first line of code:

**see one run → give it cases → run each case many times → look at what the calls did → change a prompt or the code → run again → compare rates per case, across versions of the graph.**

Each item below is built when real use asks (rule 0), first for the field project's editor graph:

- **Cases:** a case is a named input, reused all along, and nothing more: no schema, no import or export, no versions. It can simply be the input file a run used, its name the case label, so there is no case store. N runs of a case is one command.
- **Labels:** runs carry labels: the case, and the graph's version (the commit, or a content hash or "dirty" marker for uncommitted edits). Counts and rates are shown per label.
- **Grades:** outside an experiment, the bench stores the grade the agent attaches to a call, a run or a try (pass or fail, or a score, with a one-line reason) and shows rates per node or label, since one run can route right and write wrong ("planner routing 9/10, headline writer 6/9"). A node reached only sometimes is rated over the runs that reached it ("6/9 reached"). Inside an experiment, grading follows the rubric the person approved (see _How an experiment works_); the person owns the rubric, and with it what "better" means.
- **Reloads:** a run that crossed a graph reload is marked and left out of rates.

Outside an experiment the bench shows counts and rates per label side by side, two versions at a time (before and after one change), never many, with no evidence line and no significance; evidence stays inside an experiment, which also confirms a call-level win on the whole graph (see _Experiment_ above). Downstream nodes are judged on a fixed upstream output, so a change upstream marks the downstream rates stale. Experiments start from a recorded call today, so a new graph's first run must be recorded.

The section's participants follow each other live (principle 9).

What it does not become: a test suite, CI, a dataset manager, a general-purpose eval framework detached from the application's own calls, a grader of the person's domain, or a project scaffolder. It stays a bench (cases, runs, rates), decided by the person, and kept as simple as the work allows.

## Principles

1. **Effectiveness under command.** The measure of every feature is whether it makes the agent's work faster, surer or cheaper, inside the authority the person keeps.
2. **Bounded, targeted context.** Overview first, detail on demand, every answer capped and every item addressable. Context is the agent's scarcest resource.
3. **Evidence decides.** Results are measured, compared under the same conditions (model and parameters pinned, the environment recorded), and judged by the bench. "The same" is an honest answer.
4. **The person's authority.** Spending beyond the mandate, keeping a result, and changing the project are always the person's call, made with the evidence in front of them.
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
3. **Real applications:** multi-turn conversations and run configuration, worked as naturally as a single run. This follows adoption immediately, because most production graphs are conversational.
4. **Rigorous experiments:** eval-driven development made first-class: the measure of better, significance and the decision record, across calls and whole graphs, including a graph built from scratch (cases, labels, rates), first from the field project's editor graph; the stage order bends to use. _(In use on calls: tuning and test cases, baseline and self-check, rubrics with AI judges, single graders, code checks and guardrails, calibration against the person's labels, evidence per criterion with confidence intervals, keeps confirmed on fresh samples.)_
5. **A bench that learns:** each project keeps a local knowledge base drawn from its own experiments, positive and negative, from research-proven techniques, and from how the person works. The agent draws on it to propose the next experiment. The person confirms what becomes established.

Throughout, releases stay verifiable end to end, and the skill always matches the bench it drives.

## What it will not be

- **Not an observability platform.** Seeing is a means; improving with evidence is the end.
- **Not an autonomous optimiser.** The person keeps authority over intent, spend and outcome.
- **Not a framework.** It adapts to the application, never the other way round.
- **Not a hosted service.** It runs where the code runs.
