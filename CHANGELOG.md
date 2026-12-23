# Changelog

## 0.3.0 (2026-12-23)

### Breaking

- Your records are upgraded to a new schema the first time the bench starts. After that, an older gbench refuses to open them.
- A project is now one per repository. The records of your earlier checkouts are gathered into it at the first start: their spend is carried over and a backup is kept.
- Versions are numbered from `v1`. The original keeps its name.
- An experiment that `finish` ended stays ended: `start` on it is refused, whether it ended on a decision or on a bare `finish`. One that another `start` stopped goes on as before.
- `run --input @example` or `@last` that still holds a skeleton's placeholder (`<write the message>`) is refused, exit 2, instead of sent. The answer names the field to fill and the file it is in.
- The original's own spread (the A/A noise band) is now centred on no change, from how far the original's replays differ from each other: it was the interval of the A/A's chance mean and could sit off zero (e.g. +2 to +75), demoting real results or missing others; existing experiments' bands are recomputed.
- A version an experiment only looked at (`--only`) takes no number: it is shown and read by its short commit, and a full `try` then gives it the next `v<n>`. Looks in earlier records lose the `v<n>` they were shown with, so `try v3` no longer reaches a look.
- A version's address carries its experiment: `gbench://<project>/exp:<n>/v<n>`, in `--json` and on the page, and reads back to it.
- A version's server logs are named by its short commit (`<commit7>.log`, the original's `original.log`), not by its version name. The lines that point to a log give its path.
- `start --check` is now `start --dry-run`. `--check` is refused, exit 2, naming the new flag.

### Changed

- A hook folder no live process marks (an older build marks none) is kept 24 hours after its last change, then pruned. A folder any live process loaded or holds is never pruned.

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
- A call made inside a LangChain map is named by its node, in the stream and both hooks, never by the map's own tag.
- The one store capture line counts an app that `gbench record` runs, on any build's hook. The capture words are the same in bare `gbench`, `doctor` and the page: a hook loaded with no call yet says "no graph call since it started".
- A graph name used only by older runs, since renamed, is said with "(old runs only)".
- Replays and seeded runs run under the recursion limit the run was recorded with. A replay that reaches it names the limit used.
- A seeded run that ended is named by its run (`graph/rN`), its thread a fact after. Its `show` offers no `run --thread`: that thread lives on the bench's own server.
- The Store's changes are counted by kind, new items apart ("3 changes: 2 added, 1 edited"), alike in `show --store` and on the page.
- The seed lists every namespace its items sit in, so the list adds up to the count. A delete of an item the store did not hold is one kind in both views.
- A `--seed` item of the wrong shape is named with its number and why.
- A Python graph's store gap is said by `doctor`, `record`, `show --store` and the page.
- "capture on" is said only once the server's process loaded the hook. A server set for capture that never loaded it says so and how to restart it; where that can't be seen (Python, a 0.2.x hook), it says it can't tell.
- A server on an older build's hook is named with one restart line, in bare `gbench`, `doctor` and the page.
- With recording off, the page says the CLI's recording line. The page's switch says what it does.
- `gbench record` and the processes it starts work when gbench itself ran under `npx`.
- The first intake after the upgrade completes the calls an earlier intake cut short. An intake now checks that a capture file's process is gone before it reads the file.
- On Windows, a process id given again to a later hooked process no longer mixes the two processes' calls.

### Experiments

- `start <graph>` drafts the experiment file beside your `gbench.json`.
- The dry run runs your readers and checks on the cases kept, and says where one gives nothing.
- Judges' answers count only when the judge read its file whole. A part-read item is handed out again in a smaller file, with the store items its pair read.
- After a reader changes, the questions are asked again on the replays kept, with 0 new replays.
- Replays sent at once adapt to the provider: 4 at first, halved on a rate limit, one more after each 10 clean, up to `replay."at once"` (8 when not set). The dry run says it, and the line under way names the number once it changed. Rate limits are waited out.
- A failure on one side only is retried once, live, before it counts.
- "Confirmed" rests on the aim questions only.
- A result inside the original's own spread says "can't tell", with the figure and the spread it sits in ("+16 is inside the −30 to +30 the original scores against itself"). So does a breached guardrail inside it. `show` and the page say it alike.
- A result on too few cases says "can't tell · too few cases", once every answer is in.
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
- Only what changed is asked again. A judgment handed out exactly as one already answered in the same experiment (same question, case, outputs, order and round) takes that answer, answers from before this release included where everything they were drawn from was recorded. After a reader changes, only the items whose output changed are asked again. The dry run, `start`, `try` and `finish` say it as one count: "reader changed: N judgments asked again on the kept replays, M replays". A reader changed alone that asks nothing again keeps the set of questions; a changed check is a new set.
- Every stage under way says its time left, from the records: replays from their pace, judging from its rate over the last minutes ("about 6 min left"). A stage that stalls says so in its own words, "no progress for 16 min · its server's log: <path>" for replays or "stalled 6 min on the judging agent: gbench judge", in bare `gbench` and on the page alike. A time left that went stale is dropped, never left frozen. Replays count those back, and "N in flight for M min" counts from the last one in. A count's rate is its own line's, never an earlier line's. The stall clock and a stage's start come from the records, so a restart of the bench does not reset them.
- A stage never goes backwards: a version all in stays at its last stage ("v2 judged"). A version not in the line under way keeps where its records stand.
- A version mid-replay is named one way in bare `gbench`, `show exp:<n>`, a held line and the page.
- A version's head says "judges asked <when>" until every judge file is answered. `show exp:<n>` puts judge files waiting, and `gbench judge`, first. One line judging several versions heads its stage with every judgment it asked.
- Pairs whose two judgments (one per order) disagreed say "judgments disagreed: v2 and a tie", and each question counts them ("the two judgments disagreed on 3 of 20 pairs"), in `show` and on the page.
- A verdict says on how many cases the version's outputs are the original's: the change did not reach the output.
- After `finish` ended an experiment, a new `start` of its file is measured from its `original:`, else HEAD, and the dry run says so. Setting up an ended experiment's file says it is a new experiment from it, `(exp:N ended)`.
- A `try` stopped on judge files stands on the version it tried. The experiment's state is one word, "stopped", in `show`, the brief and the page.
- `gbench judge` after every file is answered says nothing is left, exit 0. So does a judge whose line was refused, with the refusal's own next line.
- A bare version (`v2`) is the running experiment's own in every verb, flags included. One it doesn't hold is answered in its own numbering, never another experiment's `v2`. The report and `comparison.md` name versions the same way.
- A tags program changed is said re-tagged by the next dry run, beside the mix.
- One cost for one try in every view: a send billed but never answered is counted at its estimate, "by estimate".
- A printed line that would echo inline JSON gives it from a file instead (`--input-file`, `--value-file`), a `fill:` line naming it.
- `show <call>:response` shows the answer whatever its kind: its text and the tool calls it asked for.
- The dry run's output size says what it means for the judges, who read a pair whole.
- Judge files asked for and never answered say why: a judging agent launched inside another agent can't launch judges. The hint gives the prompt for the main session.
- A first run under a cap says it has no price yet, so the cap counts it after it runs.
- `start` with no kept run says whether recording is on, and offers the run the graph's input takes first. With recording off, its lines ask `record on --ok`, then `record -- <app>`.
- `gbench show` with no experiment yet is a plain read, exit 0, with the start line. Strategic verbs end on what comes next. A JS project not installed is told its install.
- `start` after an ended experiment reads that experiment alone, not every experiment of the project.
- Bare `start` drafts its proposal from the graphs only when `gbench.json` is refused. Any other failure is said, never passed over.
- A judge file, the smaller file it is handed out again in, and its fingerprint show the judges the same lines.
- Smaller words: "1 answered sample", "2 faults on 1 line", one name for a draw's new cases, bare `gbench` says "stopped" once, and `start --help` shows `final` and `work_on` under `agent:`.
- A question not judged yet reads "to judge", never a verdict word, in `show v<n>`, `show exp:<n>` and the page. `show v<n>` on a stopped line says the stop and the judge files waiting, with `gbench judge` next.
- The original's own spread and a result's interval read one way, with a real minus, in `show`, `compare` and the page. `show v<n>`'s better row carries its score and interval, and `show <version> --against` gives each question its reason.
- `finish`'s headline agrees with its rows: a guard a row reads "can't tell" is never called held. What reads worse names its versions, never an internal comparison id, in `finish` and the report.
- `show original` reads like a version: its replays, cases and those held back. A case's outputs are shown whole; a long answer is cut only beside the line that shows it whole.
- Re-asked judgments are said in plain words, new replays apart. The report's header carries its `exp:<n>`. A pair whose two judgments disagreed says the two picks once.
- A version server busy answering its health check is waited on, never started again. A line whose version server had to be restarted twice in a row stops, exit 4, naming that server's log and its last lines. The check before any replay says which case it is on.
- A version server always starts on this build's hook, even when another build's gbench in the same home pruned it meanwhile.
- The judging agent never stalls a line. An agent heard during the line gets the full answer window (25 min), never "no judging agent asked". A file counts as taken only while its lease is live (10 min), so a dead agent's files go to the next. `gbench judge` says files all given up, exit 1, and on a line that has not moved for 10 min with nothing in flight it says its server is failing, with `gbench doctor`, exit 1.
- An experiment's versions are named as it calls them on every line: `show original`'s next lines, another experiment's sample (`from exp:1 start …`), hints that keep `exp:<n>/`, and a next-version hint that names the `try` line it means.
- A look tried in full nowhere is named by its short commit from its first line; once tried in full, its commit is pointed to its `v<n>` ("<commit> is now v<n>"). `show <commit>` reads a look with no replay kept.
- A version server that ends while loading fails the line, exit 1, quoting the error its log ends on; the next line says to fix the code, and a look typed by its commit is tried again from its folder.
- `show <version> --against` reads a pair judged against each other either way round, counts and reasons included, with a qualified address (`exp:<n>/v<n>`) as with a bare one; its `--json` carries the verdicts. Every replay address a pair prints reads back in `show`.
- A version server left running by an earlier bench (one killed mid-line) is taken over: stopped and started anew, never reused. The next bench goes on with the replays already in. The check reads a server's graphs within its own bound, not the short health-check wait.
- A replay stage with nothing back for 5 min (or three times its pace) says "no progress for N min · its server's log: <path>", those still out counted. A version server that takes a request and answers nothing in time stops the line, exit 4, naming its log, never exit 1 with a stack trace. Replays held before a version server's restart stay counted after it.
- `try --replays N` counts every stage as N per case from the line's first replay.
- `show` says "now: nothing under way" while the experiment runs and no line is at work. While another line takes over and names no version yet, a version stopped mid-replays reads stopped, never replaying with a time left.
- Judge files of several versions waiting say how many each: "95 judge files waiting (92 of v2, 3 of v1)", in the CLI and on the page.
- A server that ends while loading quotes its error line once, and the answer ends on `next:` with the fix as a hint over the `try` line. Bare `gbench` with a server not answering ends on `next: gbench doctor --url …`, and `doctor` on its start hint.
- A search under a prefix the seed in force declares is told to record again, never to declare it.
- A version past its replays whose judges have yet to answer keeps its judging stage and its files waiting, the line under way or not.
- Scores round away float noise: never "−0" or "-2e-16". The dry run names which finish took the held-back confirmation ("taken by exp:3's finish: none left") and how many more conversations would refresh it, or read smaller changes.

### Stability and speed

- Long lines answer with progress, never a timeout.
- Nothing is left running after a stop or a kill.
- The bench answers within a second, even under load.
- On Linux, listening servers are found without `lsof`. Node 26 is supported, and so are interrupts in LangGraph Python graphs.
- `gbench` alone is the one status: hook build, instance busy or idle, pool, experiment stage, judge files and budget.
- Recording consent stays until `record off`. The person's words, and since when, are shown by `record`, the brief and doctor.
- A gather stopped partway, for example by a file in use, pauses with exit 3 and the same line, then finishes.
- A bench server's missing key or variable is named, with the ways to give it.
- A run that fails on its server's missing model key names it, and says to put it in `.env` and restart. `doctor` says it too.
- `run --thread` with an id that is not a UUID is refused before anything is sent, with `show <graph>` next. The server refused it before.
- A notice said once (a gather, a version server, disk freed…) is said by the first bare `gbench` or `doctor`, and kept as an Activity row.
- A one-time notice is never lost when two readers take it at once: the CLI's line, its Activity row and the banner each keep it.
- After an upgrade, a down mark an older build left is cleared once its server answers.
- A busy bench never marks an answering server down.
- A newer build replaces an instance whose version server loops: the old instance's stop ends its version servers first and exits within 20 s. One that won't stop even then is named, "the previous instance (pid N, build B) won't stop", with the platform's kill line next.
- Bare `gbench --json` carries `data.servers`, each server not up with when it was last seen answering.
- `attach` takes `localhost`, `127.0.0.1` and `[::1]` on the same port as one server.
- Command lines the bench prints are in the form gbench was invoked with (`npx …` or `gbench`), on the page too.
- The budget line says "counted from $0 since purge --all" after a reset, else "kept after purges".
- The page's polls read process state and Activity only when they change, so a long-lived page stays light.

### The page

- Each version has a readable verdict.
- The experiment's story is told live, stage by stage.
- A server restart is shown calmly. A graph marked down while its server was silent is cleared when the server is back up.
- The experiments list's Results column shows a running experiment's stage whole, with its waiting judge files and the `gbench judge` line.
- An experiment's results read in the CLI's words: "no loss seen", and "to judge" for a question not judged yet.
- At a phone's width a tool's bar and the header wrap, never drawn over each other nor cut. The rail's project name and the footer wrap whole at 1920 and 1536.
- No console error after a purge while an experiment is open.
- Nothing is cut off or moves at 1536 or 1920 px wide.
- The Store view.
- One loader everywhere a pane reads: the graph mark after 150 ms, and one line at 10 s ("this is taking long: `gbench` shows why"). Cells and menus keep a dash.
- Each stage box of an experiment's track has a quiet time line: how long it took, or its time left, shorter in a narrow box. Its tip, on hover, Tab or tap, says how the time left is computed. A finished track shows its total. On a phone the stages are rows. Nothing moves as the times change.
- The loader's mark and its 10 s line appear on time, never a moment early.
- Motion means two things only: reading (the loader) and live (the pulse). Other animations are gone.
- The gathered banner shows the last day's notices. Closing it hides them on the page alone; the CLI's line is untouched.
- The keyboard: a tip on focus, what is opened has the keys, the first `j` opens a row.
- A graph whose last run failed says "last run failed", never a bare "down" beside the CLI's "up". A graph whose server is down says "its server did not answer", and the server row says what it served when last seen ("last seen serving 5 graphs"). "not served now" is only an up server's graphs it no longer lists.
- Money columns say "< $0.0001" below a hundredth of a cent. A run with no model call says "no model call in this run". LangChain's own runnable names are never a call's label. While a run is read, the header says "reading runs…".
- A project opened from the index while an experiment runs lands on it. The experiments list says each one's number (`exp:N`).
- Long names break after an underscore, never inside a word. Setup's grids keep to the page's width.
- At a phone's width the versions' list, the overview (one card per line) and what a version changed all fit. The rail's Experiments count includes drafted ones.
- The Results column's running stage goes over two lines in the row's own height, never cut, the row never growing. Result cells hold room for their widest words from the first replay on.
- A drawing read waits up to 15 s. A hand lab says what it needs.
- Nothing moves when a version is judged, or when a pair opens, at 1536 px: the pairs to label keep their place, the question grid's header gives way in a tighter form.
- A line stopped with judge files waiting says `gbench judge` as its next at the version's head and the pair's. Its pairs say they wait to be judged.
- A criterion's result tip says the original's own spread in `show`'s words. A stopped stage box's tip says when and why it stopped; replays all reused say "reused".
- The version panel opens in place, without a slide.
- Activity says a repeated read once, and a judge that ended with nothing to do not at all.
- Every judged row's tip ends on the original's spread against itself, as `show` says it. One `record on` is one row in Activity. While judges answer, the experiments list says the line's own judging count and holds still.
- While the original's replays come in, a version's stage boxes read them from their own times, as `show`'s stage line does, never done. A version whose replays still come in opens at its replays, never at an earlier comparison's pairs.
- The guards' tip says each spread against the original in `show`'s words. A mark on too few cases gives no score or interval, only why it can't tell.
- A server last seen today says the time alone, an older day its date, in bare `gbench` and on the page. The empty-homes banner names the projects it can and counts the others, never an internal hash.

### Disk

- `gbench projects` shows each project's size split, and what goes when.
- Checkout copies are kept 30 days, upgrade copies 90 days.
- The bench cleans up its own version worktrees.
- `purge --versions` removes the version worktrees. `purge exp:<n>` removes one ended experiment.
- Store data is covered by purge and by retention. A purge by run or thread takes a seeded run's calls too.
- A gather sets a dropped checkout's judges' folder aside in its copy.
- The hub index breaks a path after its separators only, and says "no run" or "no cap" where its cells were blank.
- Purge and `finish` words say what is true: `purge` names the kept runs a case needs, a bare `purge thread:` is refused.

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
- The stand-in model's `[vary]` mode gives a better, a can't-tell and split pairs to the experiment feed and the scripted judge.
- Our tooling strips a real API key from the processes it starts.
- The page's experiment, version, Activity and state reads are measured at scale, in process.
- CI's check job has 15 min and the macOS unit step 20 min, for a suite about 700 tests larger.
- Tests and their tools never run in your bench home: each takes a scratch `GBENCH_HOME`, removed at exit, and refuses `~/.graph-bench`. A conventions test fails any test that writes into the bench home without a home of its own.
