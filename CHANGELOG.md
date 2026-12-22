# Changelog

## 0.3.0 (2026-12-22)

### Breaking

- Your records are upgraded to a new schema the first time the bench starts. After that, an older gbench refuses to open them.
- A project is now one per repository. The records of your earlier checkouts are gathered into it at the first start: their spend is carried over and a backup is kept.
- Versions are numbered from `v1`. The original keeps its name.

### Store capture

- `gbench record <your app command>` runs your app with the capture hook. Loaders named in its env file are kept. The app's whole process tree stops when the record stops, or when the shell that launched it closes.
- Each run records what it read from the LangGraph store, as its seed. A run's own thread and run ids are kept as placeholders, so each replay reads its own.
- `store.seed` in `gbench.json` takes placeholders: `{owner.person}`, `{items.0.id}`, `{configurable.<key>}`.
- `run --seed <file|run>` runs a graph once on a seed you choose, with `--thread` to name its thread. Seeded runs are counted and kept like any other run. A seeded run that fails is failed at every level and never kept as a case.
- Whole-graph replays run on a private seeded store, never the real one. A replay that would reach the real store fails instead.
- The Store view, on a run and on the page, shows the seed, every store call, the changes and the misses. The pair page shows the store as one diff. A search outside the seed that found items is shown apart from the misses.
- A tags program (`./case-tags.mjs`) tags the cases kept.
- `dataVersion` is read from your working copy. Each run is stamped with its own checkout's value.

### Experiments

- `start <graph>` drafts the experiment file beside your `gbench.json`.
- The dry run runs your readers and checks on the cases kept, and says where one gives nothing.
- Judges' answers count only when the judge read its file whole. A part-read item is handed out again in a smaller file, with the store items its pair read.
- After a reader changes, the questions are asked again on the replays kept, with 0 new replays.
- Replays sent at once are capped, and rate limits are waited out.
- A failure on one side only is retried once, live, before it counts.
- "Confirmed" rests on the aim questions only.
- A result inside the original's own spread reads "not yet sure". So does a breached guardrail inside it.
- `start`, `try` and `finish` take `--wait <minutes>`: 8 when not given, 0 for 90 s. They print where the work is each minute, and exit 3 only past that bound.
- The judge waits for its line's files, up to that line's own bound. `start`, `try` and `finish` print the judging agent's line once, when they start.

### Stability and speed

- Long lines answer with progress, never a timeout.
- Nothing is left running after a stop or a kill.
- The bench answers within a second, even under load.
- On Linux, listening servers are found without `lsof`. Node 26 is supported, and so are interrupts in LangGraph Python graphs.
- `gbench` alone is the one status: hook build, instance busy or idle, pool, experiment stage, judge files and budget.
- Recording consent stays until `record off`. The person's words, and since when, are shown by `record`, the brief and doctor.
- A gather stopped partway, for example by a file in use, pauses with exit 3 and the same line, then finishes.
- A bench server's missing key or variable is named, with the ways to give it.

### The page

- Each version has a readable verdict.
- The experiment's story is told live, stage by stage.
- A server restart is shown calmly.
- Nothing is cut off or moves at 1536 or 1920 px wide.
- The Store view.

### Disk

- `gbench projects` shows each project's size split, and what goes when.
- Checkout copies are kept 30 days, upgrade copies 90 days.
- The bench cleans up its own version worktrees.
- `purge --versions` removes the version worktrees. `purge exp:<n>` removes one ended experiment.
- Store data is covered by purge and by retention. A purge by run or thread takes a seeded run's calls too.

### Safety

- Spend is never lost and never counted twice.
- Every paid run holds its estimate against the spending cap until its cost is in, so two runs started at once can never pass it together. This includes `resume`, which takes `--ok` like `run`.
- Only the store data a run read is captured.
- Auth values and secrets are kept out of captures:
  - Keys named like a token, secret, password, API key, credential, bearer, cookie, or `auth` as a word are dropped.
  - JWTs, bearer values and long opaque keys are redacted.
  - Ids are kept.
- The bench's POST routes accept only `application/json`, so no website can drive it. A route refuses other methods with 405.
