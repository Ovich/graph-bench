# Changelog

## 0.3.0 (2026-12-22)

### Breaking

- Your records are upgraded to a new schema the first time the bench starts. After that, an older gbench refuses to open them.
- A project is now one per repository. The records of your earlier checkouts are gathered into it at the first start: their spend is carried over and a backup is kept.
- Versions are numbered from `v1`. The original keeps its name.
- An experiment that `finish` ended stays ended: `start` on it is refused, whether it ended on a decision or on a bare `finish`. One that another `start` stopped goes on as before.
- `run --thread` with an id that is not a UUID is refused before anything is sent.

### Store capture

- `gbench record <your app command>` runs your app with the capture hook. Loaders named in its env file are kept. The app's whole process tree stops when the record stops, or when the shell that launched it closes.
- Each run records what it read from the LangGraph store, as its seed. A run's own thread and run ids are kept as placeholders, so each replay reads its own.
- `store.seed` in `gbench.json` takes placeholders: `{owner.person}`, `{items.0.id}`, `{configurable.<key>}`.
- `run --seed <file|run>` runs a graph once on a seed you choose, with `--thread` to name its thread. Seeded runs are counted and kept like any other run. A seeded run that fails is failed at every level and never kept as a case.
- Whole-graph replays run on a private seeded store, never the real one. A replay that would reach the real store fails instead.
- The Store view, on a run and on the page, shows the seed, every store call, the changes and the misses. The pair page shows the store as one diff. A search outside the seed that found items is shown apart from the misses.
- A tags program (`./case-tags.mjs`) tags the cases kept.
- `dataVersion` is read from your working copy. Each run is stamped with its own checkout's value.
- A root case's store view holds its nested graphs' store calls too.
- An app entry's output is kept with its run (values, redacted, up to 1 MB). `show` says when it was cut.
- The one store capture line counts an app that `gbench record` runs, on any build's hook. The capture words are the same in bare `gbench`, `doctor` and the page: a hook loaded with no call yet says "no graph call since it started".
- A graph name used only by older runs, since renamed, is said with "(old runs only)".
- Replays and seeded runs run under the recursion limit the run was recorded with. A replay that reaches it names the limit used.
- A seeded run that ended is named by its run (`graph/rN`), its thread a fact after. Its `show` offers no `run --thread`: that thread lives on the bench's own server.
- The Store's changes are counted by kind, new items apart ("3 changes: 2 added, 1 edited"), alike in `show --store` and on the page.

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
- A whole graph's conversation is its root application entry's thread. The dry run says "from N conversations, by the application thread", and `at most` picks across conversations, within each balance value, before a second case of any.
- When `case-tags.mjs` changes, the dry run re-tags the cases kept and says how many.
- The dry run names what would break a replay before anything is spent:
  - a value dropped at capture because it was a function is a likely blocker, said first ("input.frame.endWith was a function: a replay can't call it; pass data instead"), and an early failure "is not a function" is tied to it;
  - a case that is not hermetic names the store namespace and the other writer, or says the store was used to hand back an outcome;
  - each such line ends with the skill reference that gives the fix.
- The mix says its counts plainly: "only 7 cases kept, at most: 24 asked".
- A stop on judge files no agent took is gone once no file waits.
- An earlier experiment's next lines carry its prefix (`exp:1/v1`, `exp:1/v1/r10`), and `show exp:<n>/<version>` reads in that experiment, its answer headed with the prefix.
- The brief writes the running experiment in its own numbering, as `show` does.
- A count of one sample says "1 sample".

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
- A server restart is shown calmly. A graph marked down while its server was silent is cleared when the server is back up.
- The experiments list's Results column shows a running experiment's stage whole, with its waiting judge files and the `gbench judge` line.
- An experiment's results read in the CLI's words: "no loss seen", and "can't tell · not judged yet" for one not judged yet.
- At a phone's width a tool's bar and the header wrap, never drawn over each other nor cut. The rail's project name and the footer wrap whole at 1920 and 1536.
- No console error after a purge while an experiment is open.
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

### For contributors

- A verifier kit under `verifier/` (never in the npm package): a prepared environment (`env/up.ts`, `health.ts`, `restart.ts --code`, `down.ts`) with both example servers, an app under `gbench record`, recorded store runs and experiments in every state; a fresh-install environment (`env/fresh.ts`, `--from <version>` for an upgrade); the flow catalogue `FLOWS.md`, and `select.ts` for the flows a change touched. Everything runs in a temp home against the stand-in model, at $0.
- A Python store graph (`dev_store_py`), and the stand-in model's `[rate-limit]`, `[rate-limit-once]` and `[slow]` modes.
- The regression checklist runs as flow tests and one Playwright spec.
