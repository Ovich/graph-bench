# Changelog

## Unreleased

- An experiment's file lists its cases by name, each with what it should show, before anything runs (`cases: refund-refused: { shows: "…" }`). `gbench case <name> <graph>/<run>` says which run is that case, and only a run named so counts: other runs are kept, and never join an experiment. `gbench case` alone lists them, with those that have no run yet.
- `cases: { from: recording:<n> }` is gone: `gbench start` refuses it, and prints the list of cases to write instead for an experiment opened with it. Its results stay as they were.
- The bench always records while it runs: the Record switch, `gbench record on` and `gbench record off` are gone, and with the switch the numbered recordings; `gbench show '@today'` lists a day's runs.
- `gbench purge --older-than` goes by each run's own age, where it went by the recording that held it; a run that fills a case stays, and the answer says how many did.
- The capture hook deletes the files no bench read for 90 days, so an app that runs for months without one doesn't fill the disk. The first bare `gbench` in a project says that its runs are kept, where, and how to remove them.
- An app started with the capture hook keeps its runs whether the bench runs or not: the bench reads them at its next start, with their own times. A run whose app died says `cut`.
- `gbench find --in` and `gbench lab --from-runs` take a time (`@today`, `@2026-12-24T14:00..15:30`) where they took a recording's number.
- A tags program that fails, is missing or answers something other than a list of `key:value` is now said once, with what to repair, instead of leaving the runs without tags in silence.
- `gbench record <your app's command>` now says when nothing of a Python app is captured, and which line would capture it; a script started through `npm` that runs Python is still not noticed.
- When a version's server starts but can't load its graph, `gbench try` stops within seconds and says the error, instead of waiting for minutes.
- On Windows, a Python module reported missing because its path is too long is now said as that, with what to do.
- `gbench start` on a graph whose only runs failed before their first step says so in a full sentence.
- When you try a version from inside its own git worktree, gbench no longer tells you to go on in another folder.
- What `start`, `try`, `finish` and `show` add to an answer is indented under its first line, like the rest of it.

## 0.3.0 (2026-12-24)

An experiment no longer has a size to agree on before it starts. You open it on a goal, try a change on one conversation or on twenty, and add more when the answer is worth more.

### What breaks

**Your records**

- The first start of 0.3.0 upgrades a project's records, and an older gbench then refuses to open them.
- Experiments made with an earlier version, and their drafts, are removed by that upgrade; runs, calls, recordings and labs stay, and what the experiments cost still counts on the budget.
- Before that, the whole records are copied and the copy is read back; if it can't be made, nothing is changed.
- The copy is `records-schema<n>.sqlite` (`10` from 0.2.3), beside the records in `~/.graph-bench/projects/<project>/`, and is deleted after 90 days.
- Records that earlier versions kept apart for several checkouts or subfolders of one repository are gathered into one project: the last one used is kept, and the others remain only as copies, in `checkout-copies/` there, for 30 days.

**Your servers**

- A server started with an earlier version's capture hook should be restarted, to load the new hook; `gbench doctor` names it.

**Commands**

- `gbench start <file>` only opens the experiment: it no longer replays the original or tries the judges, and it sends nothing.
- `start --check` is gone: `start` lists the file's faults, and `try` runs your readers and checks on what the cases recorded before it sends anything.
- `gbench finish <version>` needs `--confirm --cases <n>`, and the experiment goes on after it; `gbench finish` alone ends the experiment.
- `gbench why` is gone: `gbench show <version>/<case>/<replay>/<call>` shows what the call was sent and what it answered.
- `gbench set-aside` is gone: a changed question, reader or check is asked of a version only when you try that version again.
- `try --until` is gone, and a version is no longer judged against the one it was built on unless you name it with `--against`.
- The person's yes is always `--ok '<their words>'`: the other flags `capture`, `run` and `resend` took for it are refused, with the line to type instead.
- Your first version is `v1`, no longer `v2`.
- `gbench record on|off` is one switch for the whole project, no longer one per checkout.
- `gbench run --input @example` or `@last` is refused while the input still holds a placeholder to fill.

**The experiment's file**

- `cases: { recording: <n> }` and `cases: { threads: [<id>] }` are now `cases: { from: recording:<n> }` and `cases: { from: thread:<id> }`; the refusal prints the line to write.
- No conversations are held back at the start any more: `finish <version> --confirm` takes those that no version has run on.

### What is new

**Open and play**

- A goal and a graph, or one of its steps, are enough to open an experiment; the questions can wait until you have read some answers.
- `work_on` takes a whole graph as well as a step.
- `gbench start <graph>` drafts the file for you, with each value to write marked.
- With recording on, what you play after opening becomes the experiment's cases, one per conversation.

**Try a change**

- `gbench try original` replays the original alone, so you can read its answers before changing anything.
- `gbench try <folder> --cases <n>` runs a version on that many conversations, the same ones for every version.
- Ask for more later, with `--cases` or `--replays`, and only what is missing is sent and judged; the result is over all of it.
- `--cases` also takes the names of cases, so a fix can be checked on the one conversation that was broken.
- When every conversation has been used, play new ones and run the same line again: it takes them.
- A second `try` starts at once instead of waiting for the first, which `gbench try <its version>` picks up again.
- `start`, `try` and `finish` wait up to 8 minutes and say each minute where the work is; `--wait <minutes>` changes it.
- When the model's API limits the rate, replays wait and go on, fewer at a time.

**Read the result**

- Under six conversations a version says how its replays went; from the sixth, each question says better, worse, no loss seen or can't tell.
- From the sixth conversation the original is also judged against itself, which shows how far it moves by chance; this decides no result.
- `gbench show <version> --diff` prints only the lines that changed, before any judging too.
- An answer counts only if its judge read the whole file; otherwise the item is handed out again in a smaller one.
- `start`, `try` and `finish` stop with exit 4 when no judging agent asks for the files.

**Confirm and finish**

- `gbench finish <version> --confirm --cases <n>` checks a version on conversations no version of the experiment has run on; run it again with more and they add up.
- `gbench finish` writes the report beside the experiment's file, sends nothing and costs nothing.

**The page**

- An experiment shows its conversations as they come in, then the original's answers side by side, before there is any version.
- A version's cases are grouped by the line that asked for them, each saying whose conversation it is, how long, and at which turn it was taken.
- Beside each question's score and interval, two marks show how far the original moves by chance.
- Each stage says how long it took, or about how long is left.

**Apps and the store**

- `gbench record <your app's command>` runs a Node app that calls its graphs itself and records each call to a graph as a run.
- For JavaScript graphs, a recorded run now keeps what it read and wrote in the LangGraph store; `gbench show <run> --store` and the page's Store view show it.
- A replay of a whole graph starts on that recorded store, in a private copy, and never touches the real one.
- `gbench run <graph> --seed <file or run>` runs a graph once on a store you give it.
- What looks like a secret in a run's configuration or output (a token, a password, an API key) is left out of what is kept; its input and the store's values are kept as they are.

**Budget and disk**

- A run holds its estimated cost on the budget until its real cost is known, so two runs started together can't pass it.
- `gbench purge exp:<n>` removes one ended experiment, and `gbench purge --versions` removes the worktrees made for versions.
- `gbench projects` says what each project's space is made of and what is deleted on its own, and `--forget <key>` removes a project whose folder is gone.
