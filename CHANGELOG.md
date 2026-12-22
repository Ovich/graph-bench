# Changelog

## 0.3.0 (2026-12-22)

### Store capture and whole-graph replays

- Graphs that read outside data through the LangGraph store can now be experimented on. `gbench record <your app command>` runs your app with the hook. Each served graph's invocation is kept as a case, with the store items it read as its seed. Nested graphs are kept too.
- `work_on: <graph>` experiments replay the whole graph on a private store seeded from the case. The real store is never touched, and judges read what the run changed. A replay that would reach the real store fails instead.
- `gbench.json` `store.seed` declares what to take whole. Placeholders such as `{configurable.thread_id}` and `{userId}` make each replay read its own thread's items.
- `run --seed <file|run>` runs a graph once on a seed of your choosing. The run is kept in the pool, and your project and its store are left untouched.
- `show <run> --store` and the page's Store tool show the seed, every store call, the changes and the misses. A search outside the seed that found items is shown apart from the misses.
- The pool is one per repository, for every checkout. It has tags (`./case-tags.mjs`), stale cases by `dataVersion`, and one case per input and seed.

### Experiments and judges

- `start <graph>` drafts `experiments/<graph>.yaml` from the cases kept. `start <file> --dry-run` shows the exact cases, what can't be replayed and why, what each reader and check gives, and the cost.
- The first version tried is `v1`. A reader or check that gives nothing on the first replays stops `start` before more is spent.
- Judge hand-outs are files a judge reads whole. A large pair is split into parts. An answer read only in part is handed out again in a smaller file, with the store items the pair read.
- Verdicts are held to the original's own spread. A result inside it reads "can't tell", and so does a breached guardrail inside it.
- `show <version>` lists the replays `finish` made. It says so when none were held back.
- A seeded run that fails is failed at every level and never kept as a case.

### Money and data safety

- Every paid run, `resume` included, holds its estimate against the spending cap until its cost is in. Two runs started at once can never pass the cap together.
- A graph's first run with no price goes only on the person's `--ok`, or under a cap.
- A purge counts what it removes before deleting. Purges by run, thread, graph or experiment take seeded runs and stored data too.
- When the checkouts' records are gathered into one project, no data and no spend are lost. A gather stopped partway finishes at the next start.
- The bench's own worktrees, seeds and checkout copies are bounded, and their sizes are said. `purge --versions` removes the version worktrees.

### Security and privacy

- Recorded config never keeps secrets: token, key, password, cookie and auth-named keys are dropped, and JWT, bearer and long opaque values are redacted.
- The server's forwarded headers and auth user are never recorded.
- The hub and the instance take POSTs only as `application/json`, so no website can drive the bench. No GET starts anything. A route answers only its own methods.
- The opening page reads the hub's own address, never the request's Host. Version servers are stopped only by their own process, never by a command line.

### Agent ergonomics

- `gbench` alone gives the whole status: hook build, instance busy or idle, pool, experiment stage, judge files and budget.
- `start`, `try` and `finish` hold their long work in one call with `--wait <minutes>` (8 when not given, 0 for 90 s). They print where the work is each minute, and exit 3 only past the bound.
- Recording consent is sticky: it stays on when the app ends. The person's words, and since when, are shown by `record`, the brief and doctor.
- Consent is one spelling, `--ok '<the person's words>'`. A line that needs the person is printed as `ask:`, never `next:`. `next:` lines run as printed, and exit 3 always means "run the `next:` line".
- A missing key or variable on a bench server is named, with the ways to give it.

### Fixes

- Windows: `gbench record` passes your app's command through as typed, and its whole process tree ends with the record.
- Linux reads listeners from `/proc`, with no `lsof` needed. On macOS, doctor says when the tool to list listeners is missing.
- The Node hook works on Node 26's fetch.
- Each capture file is one UTC day. Retention and purge never cut a running process's file of today.
- Many smaller fixes to wording, `show` and the page, from the verification rounds.
