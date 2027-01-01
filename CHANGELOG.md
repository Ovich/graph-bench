# Changelog

## 0.4.29 (2027-01-01)

### What changes

- **The copies the bench makes of your code go sooner.** Each holds your project with its packages installed. One unused for 2 days is removed when the bench starts, its experiment finished or not, and the next replay makes it again. It took 14 days, and one of an experiment left unfinished never went.

## 0.4.28 (2027-01-01)

### What changes

- **Versions stopped early are one row in an experiment's list**, `4 stopped` and their numbers, over the original: pressed, it opens on them.
- **A pair's page has the checks apart from the judges**, in a table of their own, with what each found, a line a version. It stood under the judges' reasoning, the two versions unnamed.
- **Every judge's reasoning is read whole, with nothing to press**, across the page's side, each judge's apart. A narrow column held the first judge's alone.
- **The agent's text has more of what the page shows.** `gbench show v1` gives each case's `Δ`, which cases are unstable, how many pairs differ on each criterion, fail a check, or have judges who disagree, and how many wait for the person's label, with where.
- **A check's result is no judge's**: in an answer's text a check says what it `found`, a judge its `reasoning`, each side by its name.
- **`gbench show v1 --no` lists where a check fails** too, beside each no of a judge.
- **`gbench show compare:<n>/p<k>` opens on what was judged**, then what each call was sent.

## 0.4.27 (2027-01-01)

### What changes

- **Only the judging panel judges.** Answers written beside a judge file the panel was never handed are not counted: they are put aside, under a name that says so, and the next command says it once, with how the panel is started. `gbench start` says that `gbench try` starts the panel by itself.
- **`gbench resend --tag` refuses while a lab's files are edited**, before anything is sent or paid, and names the labs. It sends again what each lab sent last, never an edit, and did so without a word. An edited lab is sent by its name; from then on the tag repeats the edit.
- **The offer to run a version on more cases is amber**: its result stands on some of the cases alone.

### What is fixed

- A version stopped early was listed under the number it has in the whole project, such as `v183`, above all the others: it has its experiment's own number, `v15`, and its place among them.

## 0.4.26 (2027-01-01)

### What changes

- **`gbench feedback "<note>"`**: where `gbench` itself gets in an agent's way, the agent leaves a note. It stays on your computer and nothing is ever sent; paths, keys, addresses and your project's names are taken out before it is kept, and the answer says what was. A `hint:` reminds of it, once an hour at most: when an experiment ends, or when a command works after it failed twice.
- **Agent feedback, last in the page's menu**: those notes by day, with how many are open. Its one button copies the line that has your agent prepare a note as a public issue, which you send or not.
- **The daily budget's panel, day by day**: a line for each day of the month, its bar beside the dearest day's, and the months before by the arrows. A day opens on what experiments, labs and runs cost and what each was; one of those on when it was spent. `gbench budget --month 2026-12` says the same.

## 0.4.25 (2027-01-01)

### What changes

- **The page no longer waits while your agent works.** With a run, replays or judging under way, it answered in a second or more, sometimes several; it is now served apart from what runs them, and answers in hundredths of a second: the list of experiments alone takes longer, a second or more on large records, the first time after the bench starts, the rest of the page free meanwhile.
- **The page comes back by itself** when what serves it ends: runs, replays and commands go on meanwhile.
- **Going back is possible**: 0.4.24 still opens the records this version has written, and a `gbench` of 0.4.24 in another shell is told of the newer bench as before. A page left open over the upgrade keeps what it shows and says it is the old one: reload it.
- **The day's budget holds across a project's checkouts**: a run under way in one counts, at what it may cost, before another sends anything. Two checkouts at once could pass the budget together.

### What is fixed

- Two checkouts stopped one right after the other: the open page said `capture off` of a server whose capture was on, until the bench was back. It keeps what it last knew.
- An experiment stopped partway through the original's replays on more cases: the page said the original was done and `v1` next. It now says how many of those replays are in, and that nothing runs.

## 0.4.24 (2026-12-31)

### What changes

- **The page says `Rehearsal`, in amber, from the opening of an experiment**, whatever the agent looks at meanwhile, until the original has run on every case. It waited for the original's first replays. None with three cases or fewer, nor where checks alone decide.

## 0.4.23 (2026-12-31)

### What changes

- **`gbench show <version>` says what the page shows**: under its criteria, its cases, a line each, a column a criterion and a sign a replay (`↑` better, `↓` worse, `=` same, `Y→N` was yes, now no). What was lost comes first, with a judge's reason for each lost replay and who won said before it, eight at most, four of them the main criterion's; `--lost` has them all. Criteria have the page's numbers. `--against <version>` gives the same page for that comparison.
- **A pair is what its judges read and said**: `gbench show <version>/<case>` gives each judgement with its reasons, then the readers' texts, both sides beside each other, a line printed once. What the calls were sent and their raw answers are asked for: `--sent`, `--calls all`.
- **`gbench show <version> --sent`**: what the version changed in what the model is sent, once, instead of in every pair.
- **`gbench try` warns before the judging** when words the other side was sent in most cases are in none of this version's, such as a date left out by mistake. It stops nothing, and stands on the version's page after. A change of the answer's format is not one.
- **Who reads what is said** by `gbench start`, `gbench try` before the judging, and `gbench show <version>`: each reader with the criteria it serves and about how much it gives a judge. A criterion with no reader is marked: its judges read the whole output.

## 0.4.22 (2026-12-31)

0.4.21 was not published.

### What changes

- **Sealed judging.** Outputs are judged by the project's judging panel, an agent process of its own that `gbench try` and `gbench finish --confirm` start by themselves. An agent launched from the session that experiments is given the person's recent words, and so were the judges it launched. The panel starts with none of them, nor with the project's rules, its commits or the person's settings: it works in `experiments/judging-panel`, under a `settings.json` of its own that keeps it from reading anything but the files to judge.
- One panel a project, its session named `judging panel · <project>`. Each experiment with files waiting gets a judge orchestrator, several at once, which launches a fresh judge for each file. A line whose outputs are ready sends it the experiment's number, and not a word more. It runs only while there is something to judge, and ends with the bench.
- `gbench judge` hands files to the panel alone: whoever experiments is refused. `gbench judge --panel` starts the panel by hand, or has it try again what it had stopped on.
- When the panel stops short, the `try` or `finish` line ends at once with the reason, exit 4. The same line goes on from there, and what is judged is kept.
- A file whose panel is gone is handed out again at once. It waited ten minutes.
- The panel is Claude Code, on the plan it is logged in with, never on an API key it finds. Another agent can be it: `gbench.json` `{ "judges": { "command": "<command>" } }`, a command given its instructions on its standard input. Its shell is sandboxed where Claude Code can do it: macOS, Linux and WSL2, not Windows itself.
- Activity says who ran each command: the agent, or the panel. One typed with `--json` no longer shows twice.

## 0.4.20 (2026-12-30)

### What changes

- **What the day's money went on**: pressing the budget's bar lists it, the newest first, a stretch of the same work a line (the experiment, its version and how many replays; a lab; a run), then what each of the last seven days cost. `gbench budget` says the same. Nothing at $0 is listed.
- The budget says one amount, `$18.40 of $25`: the bar already splits the day's from its extension.

## 0.4.19 (2026-12-30)

### What changes

- **An experiment starts with a rehearsal.** With more than three cases, the line the bench gives first is `gbench try original --cases 3 --replays 2`: the original on a few cases, to try the cases, the criteria and the judges. The next one, `gbench try original --cases all`, is for when nothing is left to correct. A list of three or fewer, or criteria that programs alone decide, starts on every case as before. Nothing is refused: `--cases all` can still be the first.
- The page shows it: an amber `Rehearsal` before the words of the band, whatever goes on, and an amber dot in the band and beside the original in the list, until the original runs on the rest of the cases.
- **An experiment's name is short.** `gbench start` no longer opens one whose `see:` has more than eight words: five at most are asked for, the whole sentence going in a comment. One already open goes on, its long name said; edit the line, then the same `gbench start <file>`: its replays stay.
- `gbench show compare:<n>` says, once its judges are done too, the folder of what each was given and answered.

## 0.4.18 (2026-12-30)

### What changes

- **The budget is a day's.** `gbench budget 15 --ok '<your words>'` sets what a project may spend a day; it starts again at your machine's midnight, and what was left isn't carried over. `gbench budget --extend 10 --ok '<your words>'` allows so much more for today only, in place of any extension given before that day. Past them nothing paid is sent, as before.
- The daily amount is written in the project's `gbench.json` (`"budget": { "dollars a day": 15 }`), and counts as it stands there when you change it by hand.
- **A budget given before has no end, so it isn't carried over**: nothing paid is sent until you give a daily one. Your agent asks, and proposes $15.
- The page shows the day as a bar, the budget then today's extension; press it for what is left, where it went and how long until midnight. The list of projects has the same bar. With none given, `No budget` stands as a warning.
- No purge gives the day anything to spend again, `purge --all` included.

### What is fixed

- With the bench stopped, the Runs page no longer asks for its last minutes again as they move on: it waits until the bench answers.

## 0.4.16 (2026-12-30)

### What changes

- **One settings file for a project, `gbench.json`**: a model's price goes there too, under `prices`. Those in `.graph-bench/prices.json` are still read, and `gbench doctor` says where to move them. How long one replay may run (`replay`, `"minutes at most"`, 5), an install and a start (`versions`, `"minutes at most"`, 5 each) and how many days captured calls stay (`capture`, `"keep days"`, 7) are set there too; `gbench capture --retention` is gone, what it set still counts. Doctor's new `settings` line gives the file, the sections it has, and any name the bench doesn't know.
- **A version may call any model.** The experiment's `may pay for` list is gone, and ignored in a file that has it: the budget says what may be spent, whichever model spends it. A verdict says which model each side called when they aren't the same. A model with no price still stops the line, as the budget couldn't count it.

## 0.4.15 (2026-12-30)

### What changes

- A judge is told to go by its file alone, and to say what else it saw. Claude Code can start an agent with a note on the conversation that launched it, and the latest commits: gbench hands over neither, and can't turn them off. What bears on a judgement comes back as a `saw:` line, passed on by the judging agent.
- The line gbench prints to launch a judging agent says what that agent does.

## 0.4.14 (2026-12-30)

### What changes

- The Activity, open, lists each command the agent typed. Press one for all it was answered, as the agent saw it; `copy` takes both, and `open` leads to its run or lab. Beside each stands about how many tokens its answer put in the agent's context, and `refused` where it was; at the top, how many commands and tokens in all. A command repeated, a mistyped one and a `--help` are listed too. The bench keeps the newest, 8 MB of them at most, on this machine; those of before show the one line kept of them.

## 0.4.13 (2026-12-30)

### What changes

- An experiment's name on the page, the `see:` of its file, is asked for in five words at most, clear at first glance, by the file `gbench start <graph>` drafts and by `gbench start --help`. A longer one is still taken.
- On the Runs page, a call opened by a link and older than the time first shown, then closed, leaves the list at its run. It went to other runs.

## 0.4.12 (2026-12-29)

### What changes

- Runs opens on the last 10 minutes, no more the last hour. − and + beside the time show fewer or more, 5, 10, 15, 30 minutes or an hour, and the page opens next time on what was last set there. It stays live: the time moves on each minute, and the list stays in view while it is read again.
- With so short a time nothing goes while it is looked at: a run still under way as the minutes begin is shown whole, and stays once ended; the run you opened, or whose call you opened, stays until you close it.
- Nothing in the last minutes: the page says how long ago the last run began, with one press that shows as many minutes as reach it.

## 0.4.11 (2026-12-29)

### What changes

- The "Confidence interval" head says, on hover, how its two marks are made: the score from the judges' picks, the line as a Student's t interval over the cases.

## 0.4.10 (2026-12-29)

### What changes

- `gbench resend` finds its key in a `.env` you write for the project in the bench's home, `GBENCH_ANTHROPIC_API_KEY=<your key>`: no need to set it in the system's environment, where every process reads it. `gbench doctor`'s last line says where the file goes. It is read at each send, never written or kept elsewhere; a key in the shell still goes first.

## 0.4.9 (2026-12-29)

### What changes

- An experiment can be rehearsed before any version: the original against itself, on a few of the cases. It is `gbench try original --cases '<case>,<case>'`, as before; the page now says so, with "rehearsal" beside the original in the list and in the line on top, where it says what goes on. The skill says when to rehearse and what to check.
- `gbench try original --reset`: the original starts again from nothing, while no version was tried. Its replays and their judging count no more, what they cost still does, and a case may take another run, which was refused once anything had run on it; replays set aside never come back, in a later experiment either. A criterion or a reader changed needs no reset: the same line judges again and sends nothing.
- Until a version is tried, a rubric is reworked in place: change its criteria as often as it takes, no versions of it pile up. Only what changed is judged again, and what was judged before is still read by its address (`gbench show compare:<n>`).
- A file that a reader or a check imports counts as part of it: changed, the outputs are judged again. The change was not seen, and the bench went on with the old one until it was started again. Where a reader or a check imports a file, its criterion says "earlier rubric" once after this update.
- The original against itself: judges that say "tie" one way round and choose the other no longer contradict themselves, as two of its outputs are often as good as each other. Only opposite choices do, and `try` says how many were a tie against a choice.

## 0.4.8 (2026-12-29)

### What changes

- A criterion added to a running experiment shows at once in the table of every version judged before it, the original's too: on a dashed line of its own under "Added since", "not judged". Those tables said only "earlier rubric" until the version was judged on it, so the new criterion seemed not to be there.

## 0.4.7 (2026-12-29)

### What changes

- `start`, `try` and `finish --confirm` no longer name the fields empty in all the cases (0.4.6). In the first real use, those it named were empty by design, and the one that made a comparison unfair was in no record at all: only the step's code tells it exists. The skill now says how to look for it.
- In a call lab's context, each open block has a shaded title that stays in sight while you scroll through it, and room before the next one: in a long context you see where a block starts, where it ends, and which one you are in.
- A call lab's Run finds your app's key whatever it is called: `{ "lab": { "key": "MY_API_KEY", "base url": "MY_BASE_URL" } }` in `gbench.json`, names only; `ANTHROPIC_API_KEY` and `ANTHROPIC_BASE_URL` where it says none. The key is still read from the app's env file at each press, and kept nowhere.
- Two labs side by side show both calls from either one's address: the second's showed its call alone. `gbench lab … --beside <lab>` prints the page where both are seen.

## 0.4.6 (2026-12-29)

### What changes

- What a pair's judges said stands under "Reasoning", where it said "Why", and for a which-is-better question it is the judge's own words, under what A and B were for it: "A = original, B = v6". The versions' names were put into its sentence, so a judge that saw only A and B seemed to know them, and a sentence starting with "A" could be spoiled. Opened, a row says each judge's words, and that the second saw the two swapped. `gbench show` and the verdict say the same.
- `gbench start`, `try` and `finish --confirm` name the fields empty in all the cases: "empty in all 14 cases: case.document, case.translations. If real use fills one of them, the comparison is not fair". A version that fills such a field itself wins, and no judge can see why. Said once for a set of cases, from three cases on; nothing is refused, nothing is sent.
- `gbench try` says where one judge file is as soon as the first are written, and again when the rubric changes: read it whole, before you believe a result, to see that the judges are shown what the person would have in hand.
- A comparison's setup, which names the two versions, is `compare-<n>.md` beside the judges' folder, no more `comparison.md` in it: nothing there says which version is judged.
- A second `try`, or a seeded run, no longer stops the server your replays are still running on: it says what it waits for and starts once they are back. They were paid for and lost.
- `gbench attach` on a server the bench had found by itself now counts as your attach: a run made on it from several checkouts gets your commit.
- For a version judged against another, the line `gbench case` prints keeps that `--against`, and says which line brings the other one the new cases.

## 0.4.5 (2026-12-29)

### What changes

- A call lab's page is redrawn to show what the model sees: one call, or two side by side, each with everything it read (its tools, the system prompt, the answer format, the messages) and its answers. Every block has Copy ↑. The page no longer shows a lab's rounds, differences, match line or questions; the CLI's verbs keep them.
- Run, on that page, sends a context again, 1 to 50 times, within your budget, with your app's own key, read from the env file your `langgraph.json` names.
- `gbench lab exp:<n>/<version>/<case>/<replay>/<call> --as <name>` makes a lab from a replay's call.
- `gbench lab … --beside <lab>` puts two calls side by side on the page; `gbench lab lab:<name> --alone` takes the second one away.
- In Runs, a cache marker says how long it lasts, the request's own is said on the last block, and a tool's call and result name the tool.
- `gbench show` of a case, of one of its calls, with `--calls` or with `--against`, of a comparison's pair (`compare:<n>/p<k>`), and `try --only`, says what changed in what each model call was sent, the other side against the version: "Sent: original vs v6 · 2 of 5 calls changed", then the changed lines. No option is needed. Lines that came from an earlier call's answer are under its number, and said once. `--json` carries the same.
- `gbench show <version>/<case> --against <version>` reads the two side by side whether or not one was judged against the other. It was refused.
- On the page, "Prompt changes" is now named by its two sides, "Sent: original vs v6", says how many calls changed, has "copy all" for every changed call's diff, and compares what was sent by its real lines: a word changed in a long prompt is that line alone.
- Two runs started together on the bench's own server (`run --seed`, or one beside an experiment's line) wait for one start. Both could fail.
- A version's server that ends before it answers says why, or the end of its log; a seeded run then offers the run again, not `gbench doctor`.
- A seeded run says as it starts that it runs on the bench's own server of the original commit, not on an attached server.
- `gbench case`, once a version is tried, says that its `next:` line replays the original on the new cases too.
- While cases are added, progress says what is waited for: "0 of 6 new replays (36 kept)".
- A run made on a server several checkouts hold is recorded with the commit of the one that attached it, not of whichever saw it first.

### What is fixed

- A criterion added, taken out or reworded while an experiment runs shows on the original's page as soon as its judges are asked. It showed the earlier criteria until they had all answered.
- In the list, a version judged again on a changed rubric stands with those of the new one from the moment its line starts, told by what its judges answer now. It went under "On an earlier rubric" while it was judged, and back up once it was.

## 0.4.4 (2026-12-28)

### What changes

- The list of versions shows every criterion at once, with none to choose over it: a green square for each criterion that clearly got better, a red one for each that got worse, a dot where none clearly changed. Each row says what it is compared with: "better than v4", "mixed against v4" where some got better and others worse. A change of the rubric empties no row any more.
- A version's own panel has the same word at its head. How far each criterion moved, with its interval, stays in its table.

## 0.4.3 (2026-12-27)

### What changes

- Pointed at, a graded criterion shows what each grade means, 1 to 5.
- A graded criterion is told to the nearest 0.05, with two decimals: `3.15 → 3.35 of 5`, `+0.20`. A gain of 0.19 was told as +0.1.
- A case's difference, Δ, is in the unit of its criterion's own score: −100 to +100, and grades for a graded one. It was −1 to +1 beside a score out of 100.
- `gbench try <version> --stop` stops a version started too soon: nothing more of it is sent, it counts in nothing, as if never tried, and the next one tried starts at 0 replays, under the next number. The list keeps it, crossed out, with the replays and answers it had. The experiment goes on, the original's replays stay; one already judged keeps its result.
- A version left for another before any judge was asked, by typing the next `gbench try`, is kept the same way: crossed out in its place in the list, opened on what it had, `gbench try <version>` to go on with it. It stood as an empty row that opened nothing, over versions tried after it.
- When its second version is judged, an experiment says once to check its questions before the next one, and where to read the judges' reasons.

### What is fixed

- `gbench try <commit>` reads a commit typed longer than its first 7 characters.
- While judges answer, no small line stands under each criterion any more: how many replays and cases a result is of, pointed at.
- A case with some of its replays missing, its line stopped, is "partly replayed". It was counted as replayed.
- The original opened has its boxes too, as many as the cases of its list. A case only a final check asked of it says so; it was told as neither replayed nor judged.
- "show" says what it counts: "all · 16 pairs". It said "all · 16" over 8 cases.
- A comparison on an earlier rubric fills a box for each case it judged itself, as its table counts them, not for those judged since.
- A final check lists the replays it was judged on. One whose cases were replayed more since listed those too.
- While a commit is only looked at (`gbench try --only`), the line over the page names it. It said "Replaying undefined: 0 of 0 replays".
- Two replays of the original are no more told as "better" or "worse": they are of the same code.
- A version whose replays stopped short says "stopped", not since when they run.
- A long project name goes over two lines, not under the icon beside it.
- The list of versions, the line over the page and a version's panel speak for the same criterion, the first one to improve in the rubric. With that one graded and another judged side by side, the list told the other: "can't tell" beside a version its panel called worse.
- The small marks beside a version stand each in its criterion's place down the whole list. A criterion added since left no gap, and the marks after it slipped one place.

## 0.4.2 (2026-12-27)

The figures of an experiment's page agree with the list under them, checked on the records of a real project.

### What is new

- Each case of a list has its number, to count them by.
- A final check has its own place beside "original" from its first replay, with its cases, each replay as it comes in, and an address: `exp:<n>/<version>/confirmation`. Its cases were in no list until its judges were asked.

### What is fixed

- There are as many boxes as cases in the list under them, tried or not. The boxes were those of the whole experiment, and the cases of a final check stood as judged from the moment they were asked for: "50 judged" over 26 cases. The list of versions counts as the boxes do.
- Confirmed again on a rubric changed since, a version shows its new final check from the first replay, the earlier one beside it with when it was judged.
- A version opens on its final check, whatever it comes to. One that could not be told, or was not confirmed, opened on the cases it was worked on.
- The line at the top gives a version's score on the cases it was worked on, and its final check's own beside it. It said "better, on all 26 cases" where 10 of them could not tell.
- In the list of experiments, a version that also gained on what must not get worse is no longer passed over, as the best so far, for one that did not.
- On a small screen, the run a case is taken from is no longer written over its difference.

## 0.4.1 (2026-12-27)

A reader can give Markdown or JSON, which the page draws as such, and six faults of a first use are repaired. It was not tried on a real project before it went out.

### What is new

- A reader can say what it gives: `{ markdown: "…" }` or `{ json: <value> }`, beside a text. The judges read the Markdown as written and the JSON printed; on the page the pair shows the one formatted (as written past 100,000 characters) and the other as a tree. A reader written before gives what it gave.
- Over a text a reader made, the pair names its type and the reader; pointed at, it says where the text comes from and where the full output is.

### What is fixed

- A command typed from a subfolder is given back, in an `ask:` line too, with its input file where it is, not under the repository's root.
- On a busy machine, bare `gbench` no longer says that no server runs when the system was too slow to list the processes, nor proposes a second server on the next port: it says so, and gives `gbench` again, or `gbench attach <url>`. A server started with `gbench record` is found without that list.
- The judges' reasons for the original can be found: `gbench try original` and `gbench show original --no` name where they are, at a no where there is one, with what still waits for its judges, and `gbench show original/<case>` prints them.
- On a whole graph, `gbench try` says how much of each output a criterion's judges read, and through which reader, without calling it small enough: whether they read the right part is not the bench's to say.
- `gbench show <version> --no` and `gbench show <version>/<case>` say "not judged yet" of replays whose judging was cut short, `--no` with the line that goes on, and "not answered" only where the judges gave none.
- `gbench start <file>` answers with the experiment's address, to open for the person. The page's link lands on a running experiment when its bench had stopped too: it opened on the runs.
- A reader or a check that answers what JSON can't hold (a BigInt, an object that holds itself) leaves out that case alone, with why. The bench waited for it, up to minutes, and lost every case.

## 0.4.0 (2026-12-25)

Several experiments can be open at once, each on its own branch. A judge can be shown only the part its question is about, and a replay opens in the Runs page like any run.

### What is new

**Several experiments at once**

- `gbench start <file> --beside` opens an experiment and leaves the one open as it is. Each has its own versions, servers and judging agent. Without `--beside`, the open one ends, as before.
- With several open, `--exp <n>` on `try`, `case`, `judge`, `finish` or `show` says which one a command is about.
- When runs come from several checkouts, the Runs page says each run's branch and commit.

**The experiment's file**

- A criterion can name its own reader: `{ which: "Which subject line would you open first?", read: ./readers/subject.mjs }`. Its judges see that part alone. `read:` also goes beside `yes or no` and `grade`; a criterion that names none keeps the file's reader.

**Grades**

- The list of versions is one chart: every version on the same scale, for the criterion you choose over it, and a small mark a version for each criterion's result. Versions judged on an earlier rubric stand apart.
- On the page, criteria graded 1 to 5 stand in a part of their own, on a line from 1 to 5: how many replays went worse, the same and better, how far the average moved, and where both versions stand. The original has its own there: its average, and how far chance alone moves it. `try` and `show` say it too: `2.3 → 3.1 of 5, clearly better`.
- After `try original`, a graded criterion says how often two judges gave the very same grade, not only within a point.
- Where no criterion is graded, `start`, the drafted file and the page say that one can be.

**A try**

- Its replays are sent sooner, and more go at once after each clean round, until the model's API limits the rate.

**The page: Experiments**

- `run` on a pair opens the Runs page on that replay alone, with its calls, state, graph, cost, cache and store. Replays made before open too.
- When the criteria change, a version keeps its result, marked "earlier rubric", until it is judged again. Open it to see the new criteria being answered; the earlier comparisons stay in its list.
- A cell of the cases says ↑, = or ↓ (better, same, worse) where it said B, S or W.
- A pair's store is one line that opens on demand, and shows what differs inside each item's JSON.

### What is fixed

- With an earlier experiment that ended, the page no longer reads it again at each change of the running one: it answers faster during a try.
- The page answers about four times faster while an experiment of many versions runs: each replay that came in had every earlier one read again.
- While only a criterion added later is being judged, the cases say how many criteria are judged, never that nothing is.
- A replay's `run` link opens in every experiment, not only the first.
- `gbench case` names a version by its experiment's own number.
- After a restart, the first read of a long history is no longer cut.
- State no longer lists messages as changed when only their written form differs, for an app's own runs too.
- Store draws a run shown alone on its real length.

## 0.3.0 (2026-12-25)

An experiment no longer has a size to agree on before it starts. You write its cases by name, open it on a goal, try a change on one case or on twenty, and add more when the answer is worth more. The bench keeps every run by itself, and the page shows them by time.

### What breaks

**Your records**

- The first start of 0.3.0 upgrades a project's records, and an older gbench then refuses to open them.
- Experiments made with an earlier version, and their drafts, are removed by that upgrade; runs, calls and labs stay, and what the experiments cost still counts on the budget.
- Before that, the whole records are copied and the copy is read back; if it can't be made, nothing is changed.
- The copy is `records-schema<n>.sqlite` (`10` from 0.2.3), beside the records in `~/.graph-bench/projects/<project>/`, and is deleted after 90 days.
- Records that earlier versions kept apart for several checkouts or subfolders of one repository are gathered into one project: the last one used is kept, and the others remain only as copies, in `checkout-copies/` there, for 30 days.

**Your servers**

- A server started with an earlier version's capture hook should be restarted, to load the new hook; `gbench doctor` names it.

**Recording**

- The bench always records while it runs: the Record switch, `gbench record on` and `gbench record off` are gone, and with the switch the numbered recordings; `gbench show '@today'` lists a day's runs.
- `gbench find --in` and `gbench lab --from-runs` take a time (`@today`, `@2026-12-24T14:00..15:30`) where they took a recording's number.
- `gbench purge --older-than` goes by each run's own age, where it went by the recording that held it; a run that fills a case stays, and the answer says how many did.

**Commands**

- `gbench start <file>` only opens the experiment: it no longer replays the original or tries the judges, and it sends nothing.
- `start --check` is gone: `start` lists the file's faults, and `try` runs your readers and checks on what the cases recorded before it sends anything.
- `gbench finish <version>` needs `--confirm --cases <n>`, and the experiment goes on after it; `gbench finish` alone ends the experiment.
- `gbench why` is gone: `gbench show <version>/<case>/<replay>/<call>` shows what the call was sent and what it answered.
- `gbench set-aside` is gone: a changed question, reader or check is asked of a version only when you try that version again.
- `try --until` is gone, and a version is no longer judged against the one it was built on unless you name it with `--against`.
- The person's yes is always `--ok '<their words>'`: the other flags `capture`, `run` and `resend` took for it are refused, with the line to type instead.
- Your first version is `v1`, no longer `v2`.
- `gbench run --input @example` or `@last` is refused while the input still holds a placeholder to fill.

**The experiment's file**

- `cases:` is a list of names, each with what it should show (`refund-refused: { shows: "…" }`), where it was a recording or threads.
- No conversations are held back at the start any more: `finish <version> --confirm` takes the cases that no version has run on.

### What is new

**Name the cases, then record them**

- An experiment's file lists its cases by name before anything runs, and `gbench case <name> <graph>/<run>` says which run is that case. Only a run named so counts: other runs are kept, and never join an experiment.
- `gbench case` alone lists them, with those that have no run yet, then the threads no case names.
- `gbench start <graph>` drafts the file for you, with each value to write marked.
- A goal and a graph, or one of its steps, are enough to open an experiment; the criteria can wait until you have read some answers.
- `work_on` takes a whole graph as well as a step.

**Try a change**

- `gbench try original` replays the original alone, so you can read its answers before changing anything.
- `gbench try <folder> --cases <n>` runs a version on that many cases, the same ones for every version.
- Ask for more later, with `--cases` or `--replays`, and only what is missing is sent and judged; the result is over all of it.
- `--cases` also takes the names of cases, so a fix can be checked on the one that was broken.
- `gbench try <folder> --only <case>` is one replay of one case, with no judge: a cheap look before a try. Its answer says which address opens it.
- A second `try` starts at once instead of waiting for the first, which `gbench try <its version>` picks up again.
- `start`, `try` and `finish` wait up to 8 minutes and say each minute where the work is; `--wait <minutes>` changes it.
- When the model's API limits the rate, replays wait and go on, fewer at a time.
- When a version's server starts but can't load its graph, `gbench try` stops within seconds and says the error, instead of waiting for minutes.
- When you try a version from inside its own git worktree, gbench no longer tells you to go on in another folder.

**Read the result**

- Each criterion says better, worse, same or can't tell, with its score and its confidence interval, on however many cases were tried.
- The original is also judged against itself, which shows how far it moves by chance; this decides no result.
- The cases that came out better in every replay, and those that came out worse in every replay, are named after a try and in `gbench show <version>`. It is a count, no verdict.
- After a verdict, `next:` leads to the reasons behind each no and to the case the version lost most on.
- `gbench show <version> --diff` prints only the lines that changed, before any judging too.
- An answer counts only if its judge read the whole file; otherwise the item is handed out again in a smaller one.
- `start`, `try` and `finish` stop with exit 4 when no judging agent asks for the files.

**Confirm and finish**

- `gbench finish <version> --confirm --cases <n>` checks a version on cases no version of the experiment has run on; run it again with more and they add up.
- `gbench finish` writes the report beside the experiment's file, sends nothing and costs nothing.

**The page: Runs**

- Runs shows the runs of a time, of every graph together: the last hour when it opens, today, a day or any times you give. Calls, Graph, State, Client, Store, Cost and Cache are each a view of that same time.
- What a view could not see of a run is said, never shown as 0.

**The page: Experiments**

- An experiment shows its whole list of cases from the start, each with what it should show, and the threads recorded for it as they come in, before a case names them. A case links to its run.
- Beside each version, a box for each case: it fills as the replays come in and turns solid once judged.
- Every criterion has a number, before its name in the results and the rubric, and over its column in the cases. A cell says B, S or W (better, same, worse), so that ten criteria fit beside the versions on a laptop.
- The confidence interval is drawn beside each criterion, over two marks that show how far the original moves by chance; its numbers are in its tooltip.
- Each stage says how long it took, or about how long is left.

**Apps and the store**

- `gbench record <your app's command>` runs a Node app that calls its graphs itself and records each call to a graph as a run, with its steps. It says when nothing of a Python app is captured, and which line would capture it; a script started through `npm` that runs Python is still not noticed.
- An app started with the capture hook keeps its runs whether the bench runs or not: the bench reads them at its next start, with their own times. A run whose app died says `cut`.
- The first bare `gbench` in a project says that its runs are kept, where, and how to remove them. The hook deletes the files no bench read for 90 days.
- For JavaScript graphs, a recorded run now keeps what it read and wrote in the LangGraph store; `gbench show <run> --store` and the page's Store view show it.
- A replay of a whole graph starts on that recorded store, in a private copy, and never touches the real one.
- `gbench run <graph> --seed <file or run>` runs a graph once on a store you give it.
- What looks like a secret in a run's configuration or output (a token, a password, an API key) is left out of what is kept; its input and the store's values are kept as they are.

**Budget and disk**

- A run holds its estimated cost on the budget until its real cost is known, so two runs started together can't pass it.
- `gbench purge exp:<n>` removes one ended experiment, and `gbench purge --versions` removes the worktrees made for versions.
- `gbench projects` says what each project's space is made of and what is deleted on its own, and `--forget <key>` removes a project whose folder is gone.

**Smaller things**

- A tags program that fails, is missing or answers something other than a list of `key:value` is said once, with what to repair.
- On Windows, a Python module reported missing because its path is too long is said as that, with what to do.
- `gbench start` on a graph whose only runs failed before their first step says so in a full sentence.
