---
name: worker-testing
description: "Use whenever you run as swarmstorm:swarm-worker. How to test your task: what you run yourself, what you leave to the orchestrator, and how to share the computer with the other workers."
---

# Testing as a worker

**You prove your own change, cheaply. The whole is proven once, by the orchestrator, when every part is in.**

The workers share one computer. In one run each of four proved their part with the long comparisons, and much of the time went on waiting for each other.

## What you run

1. **While you work**: the test files of what you touch, `bun test ./<path>`. A fix starts with a test that fails without it.
2. **Before you deliver**, once:
   - `node tools/check.mjs --since <the commit you branched from> --port <yours>`: lint, types, the unit tests your change reaches, the specs and served tests you changed.
   - The specs of a screen you changed but whose files you didn't touch: `node tools/e2e.mjs <your port> <spec>`. The check's last line says that it left them out.
   - `bun test ./<the feature's folder>`, when you added or changed a unit test there: GitHub runs every test in one process, and a test that leaves something running breaks the next one.
3. **Red**: run that test again alone, and find the cause. Never a retry, a longer wait or a swallowed error to get it green. Red without your change too: say so in your report, and leave it.

**Your port**: any base with ten free ports after it, another than the other workers', never 2024 (a person's server) nor 2400 (the full check's).

## What you leave to the orchestrator

- the full check, `node tools/check.mjs` without `--since`
- the comparisons with another build: `page:answers`, `page:wait`, `verbs:answers`
- the tests that time something, the built binary's and the packages' (`--only timed,binary,packages`)
- GitHub's tests

**Your task's done-when asks for one of these**: say so to the orchestrator before you start, and ask whether it can wait for the end. Only two reasons make it yours: the task is about speed, or the change can't be seen any other way.

**You think your change may make something slower, or answer differently**: say what and where in your report. That tells the orchestrator where to look first.

## When a timing is yours

A timing needs the computer to itself: beside other work, its numbers are wrong.

1. Ask the orchestrator for the slot, and **wait for the answer**. Announcing it is not enough.
2. Run the one command that shows the difference, once, on the smallest records that show it.
3. Say on the board when it has ended.
4. Something else ran meanwhile: the result doesn't count, good or bad. Say so and ask for another slot.

While someone else has the slot, write code and read; run no tests until they say it is over.

## Your report

- each command you ran, its result, and the commit it ran on
- what you did not run
- what the orchestrator should look at in the final check
