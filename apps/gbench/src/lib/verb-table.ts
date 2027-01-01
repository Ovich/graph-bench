// The verbs of the product design §3.10 (#1109, PD103: no `env`), and `purge` (capture-hook#D14).
// A verb is parsed by its row (see-graph#D39): the seat that builds a verb edits only that verb's row.
import {
	COPIES_KEPT_DAYS,
	EXIT,
	type ExitCode,
	type VerbName,
} from "@graph-bench/contracts";
import { askLine, gbenchLine, runnableLine } from "./command-lines";
import { dollarsOf } from "./money-text";

/** `switch` takes no value; `text` takes the next argument; `text or none` takes it where it is no flag. */
type FlagKind = "switch" | "text" | "text or none";

interface VerbEntry {
	verb: string;
	usage: string;
	/** The flags it takes beside `--json` and `--help`, without their dashes. */
	flags: Record<string, FlagKind>;
	/** The control API's verb it is answered by (see-graph#D11); none: the CLI answers it. */
	answeredBy?: VerbName;
	/** The exit codes it gives, named in its `--help` (fixes#D6). */
	exits: ExitCode[];
	/** What to do on exit 3, where it is not the same line again. */
	onNotFinished?: string;
	/** Its first positional is a graph's or a run's address: another verb's flag typed on it keeps that address (FIX5). */
	readsAddress?: true;
	/** A first positional for which this is true, or `--`, starts a command of the person's: it and every word after it
	 * are that command's, flags included (`gbench record npm run dev`, CLI decision 1). */
	startsCommand?: (word: string) => boolean;
	/** A line that is the person's to ask for (CLI decision 2), typed without `--ok '<their words>'`: why it is refused
	 * and what to ask with; read from the line alone, so refused before any instance starts (T73). */
	withoutOk?: (args: string[], flags: TypedFlags) => OkRefusal | undefined;
}

type TypedFlags = Record<string, string | boolean>;

/** Why a line needs the person's yes, and the lines to ask it with. */
interface OkRefusal {
	why: string;
	next: string[];
}

const isOkGiven = (flags: TypedFlags): boolean =>
	typeof flags.ok === "string" && flags.ok.trim() !== "";

/** What each exit code means (PD33, experiments#D19), the table `--help` prints (fixes#D6). */
const EXIT_WORDS: Record<ExitCode, string> = {
	[EXIT.done]: "done",
	[EXIT.failed]: "failed",
	[EXIT.refused]: "refused",
	// CLI decision 6: whatever the verb, exit 3 says to run its next: line
	[EXIT.stillRunning]: "not finished: run the next: line",
	[EXIT.noProgress]: "no progress",
	[EXIT.serverUnreachable]: "unreachable",
	[EXIT.interrupted]: "interrupted",
};

const exitWords = (codes: ExitCode[], onNotFinished?: string): string =>
	codes
		.map((code) =>
			code === EXIT.stillRunning && onNotFinished
				? `${code} not finished: ${onNotFinished}`
				: `${code} ${EXIT_WORDS[code]}`,
		)
		.join(" · ");

/** A run goes on by itself: the same line would start, and pay for, another. */
const RUN_GOES_ON =
	"it runs on; gbench wait <graph_id>/<run>, never this line again, which starts and pays for another";

/** The address forms every verb reads (D14, call-labs#D15), in `gbench --help` (fixes#D6). */
const ADDRESS_FORMS = [
	"addresses:",
	"  <graph_id>   a graph            <graph_id>/<run>   a run: r<n>, its label, or @last (this checkout's newest)",
	"  <graph_id>/thread:<id>   a thread            <graph_id>/<run>/<call>[:<block>]   a model call (0001…), one block",
	"  '@interrupted'   threads waiting on a resume            '@today' | '@yesterday' | '@2026-12-24' | '@2026-12-24T14:00..15:30'   a time's runs",
	"  lab:<name>   a lab            v:<variant>[/t:<n>[/ask:<k>]]   a variant, a try, an ask",
	"  quote what starts with @ ('@last', '@example'): PowerShell reads a bare @ as a splat",
].join("\n");

/** D15's rules, in run's and resume's --help (v1-F3). */
const JSON_RULES = [
	"  JSON in a shell: give it from a file (--input-file <path>, --value-file <path>) or stdin (-); @<file> is accepted too.",
	"  inline JSON that does not parse is refused, exit 2, with the file form as a hint.",
	'  --value text that is not JSON is taken as a JSON string: --value yes is "yes".',
].join("\n");

/** An experiment's file, as `gbench start --help` shows it. */
const FILE_FORM = `  person:                        # decided by the person; any line may stand under either, where it stands says who decided it
    see: <what they want to see, five words at most, clear at first glance: its name on the page>
  agent:                         # decided by you; a line moves up when the person decides it
    final: <graph>/<step>        # optional: the step whose output they finally see
    work_on: <graph>/<step>      # the step to improve; <graph> alone: the whole graph, its final state judged
    cases:                       # each by its name, with what it should show: written before anything runs; gbench case then names the run that fills it
      refund-refused: { shows: "a refund past its 30 days" }
      long-document: { shows: "40 pages, two languages" }   # in quotes: a comma ends it otherwise
      empty-order: { shows: "nothing in the basket", run: support/r41 }   # run: the run that fills it, where you write it here
    better:                      # the criteria, there from the start or written once you have seen outputs: which of two is better, each named in three words or more; a criterion that holds a comma or a colon goes in quotes
      tells arrival sooner: "Which reply tells the customer sooner when the order arrives?"
    must not worsen:             # or yes or no; a grade 1 to 5: how good each version is, and by how much; a check: a script
      promises only keepable: { yes or no: "Does it promise only what the shop can keep?" }
      kind to customer: { grade: "How kind is it?", 1: "…", 2: "…", 3: "…", 4: "…", 5: "…" }
      reply length fits: { check: words 10-45 }
      delivery day first: { check: ./checks/day-first.mjs }
      subject line invites: { which: "Which subject line would you open first?", read: ./readers/subject.mjs }   # its own reader: its judges see that part alone; read: goes beside yes or no and grade too
    read: ./readers/reply.mjs    # optional: what a judge reads of the step, where its output as it is isn't enough; for every criterion that names no reader of its own
    at the final step: { better: …, must not worsen: …, read: ./readers/sent.mjs }   # its own criteria and its own reader
    references: ./references.yaml  # optional: what a good output holds; read by checks alone
    good enough: <when to stop>
    how it gets there: <how a change at work_on is seen at final, where try finds no case using it>
    disputed: [<case>, …]        # where it is unclear what is right: results with and without them
    original: <branch or commit> # optional: what versions are measured from; else this checkout's HEAD
    safe to replay: [<step>, …]  # those that write and send nothing for real; a whole graph: all
  a check: words <10-45> | numbers-in-sources, the bench's own, or a script of yours, a file beside this one; what follows its path is its arg (check: ./checks/days.mjs 2):
    export const nodes = ["<step>"]; export default ({ nodes: [{ node, output }], sources, arg, reference }) => ({ pass, why }) or ({ right, of, why }), null for nothing to read
    sources: what the step was given; reference: the case's own entry in the references
  a reader: a file beside this one too: export default ({ nodes, sources }) => the text a judge reads, ({ markdown: "…" }) or ({ json: <value> }), or ({ leftOut: "<why>" })
    markdown is read as written and shown formatted on the page; json is read printed and shown as a tree. Only a part of a JSON output matters: export default ({ nodes: [{ output }] }) => ({ json: output.experience })
    nodes holds the one step it is named for: work_on's, or final's under "at the final step"; export const nodes = ["<step>", …] gives it others of the replay
    try runs each reader and each check on what its cases recorded, free, and says where one gives nothing
  a check or a reader changed is another criterion, asked of a version when it is tried again
  references: a YAML file, <case>: <anything the check reads>, one entry a case`;

/** start, try and finish: how long one call holds its long work. */
const WAIT_HELP =
	"  --wait <minutes>   how long this call holds, saying where the work is each minute: 8 when not given, under an agent tool's 10-minute limit; past it exit 3, the work goes on and the same line joins it; 0 holds 90 s";

const verbTable: VerbEntry[] = [
	{
		verb: "start",
		// CLI decision 7: no judging panel asked for the files within about 60 s
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.noProgress,
		],
		usage: [
			"gbench start <file>   open the experiment a file says, on a goal and a graph or its step: no case, no rubric needed, nothing sent; every fault of the file at its line. Its cases are those its file lists by name, each filled by the run gbench case names; no other run counts",
			"gbench start <graph> [<the person's goal>]   draft experiments/<graph>.yaml, untracked, recorded or not, each value to write a <fill: …>",
			"  versions are measured from today's commit, or the file's original:. The same line again goes on from the same one; another step, final or original, or any start after gbench finish, opens a new experiment; another rubric or other cases don't",
			"  --beside   the experiment open goes on beside it, each with its own line at work, servers and judging panel; without it, that one ends. With several open, --exp <n> says which one a line of try, case, judge, finish or show is about",
			"  it says the cases with a run and those without, what is asked, what may stop to ask the person",
			WAIT_HELP,
			FILE_FORM,
		].join("\n"),
		flags: { wait: "text", beside: "switch" },
		answeredBy: "start",
	},
	{
		verb: "case",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench case   the experiment's cases, in its file's order, each with the run that fills it or no run yet; then the threads of its graph no case names, the latest first, each with its runs in order and what each was given",
			"gbench case <name> <graph>/<run>   that run fills that case, a name its file lists: write the name first, run the graph for it, then name its run. Only a run named so is a case; every other stays in gbench show and counts nowhere",
			"  a step called several times in the run: the last time it called a model. A whole graph: replayed as its input on a new thread, as the runs before it had left its own where that was recorded",
			"  another run may take its place until a version ran on it; from then on, another run is another case, with a name of its own",
			"gbench case <name>=<graph>/<run> <name>=<graph>/<run>   several at once, all or none",
			"  a name is its graph's: one an earlier experiment filled is filled here too, and said",
			"  your program can tell which run is which by the thread id it gave (configurable.thread_id): --json gives each thread whole, with its runs",
		].join("\n"),
		flags: { exp: "text" },
		answeredBy: "case",
	},
	{
		verb: "try",
		// CLI decision 7: no judging panel asked for the files within about 60 s
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.noProgress,
		],
		usage: [
			"gbench try <folder> | <version> | original [--cases <n>] [--replays <n>] [--against <version>] [--only <case>]   the folder's last commit as the next version (v1, v2, named by its subject), or a version there is: replayed on the cases asked, judged against the original on them: better, worse or can't tell by its interval, on however few, with how its replays went. The project's judging panel judges it, started with this line",
			"  the same line again goes on, nothing sent twice; after another commit it is the next version, so one folder is enough; a line typed while another is at work begins at once and stops the other: nothing more of it is sent, and gbench try <its version> picks it up",
			"  the bench replays the commit from a copy of its own: go on editing meanwhile; files not committed are named in the answer, not measured",
			'  its packages: the lockfile\'s install, or gbench.json { "versions": { "install": "<command>" } }; "none" installs nothing',
			"  to go on from an older version, git switch -c <branch> <its commit> in the same folder",
			"  --cases <n> | '<case>,<case>' | all   which cases: n in all, those with a run, in the file's order: those the version has, then every one it has not met; or the cases named, beside the ones it has. It names them before it sends anything. Fewer there than n: it takes those, and the same line takes more once they have a run. Again with more, only what is missing is sent and judged, and the result is over all of it. Not given: those it was last asked, else those the experiment has used so far",
			"  --replays <n>   n a case in all, 3 when not given, each compared with one of the original's. Again with more, only what is missing is sent: with --cases '<case>', that case alone; without, every case the version has. With 1 the original is not judged against itself",
			"  --against <version>   judged against that version, whatever its result, on the cases both ran on, instead of the original",
			"  the original is replayed on a case once, for every version; from the first case on it is judged against itself too, two replays of a case against each other, which says how far it moves by chance and decides nothing. gbench try original replays it alone, judged once criteria are written: its outputs read before any change; first on a few cases, a rehearsal, --cases 3 --replays 2, which tries the experiment itself, then --cases all",
			"  --only <case>   one replay of one case, and one of the original where it has none, no judge: a cheap try before it",
			"  --stop   gbench try <folder> | <version> --stop: that version stops, at work or not, and counts in nothing, as if never tried; the next one tried has the next number and starts at 0 replays. For one started too soon: the person says wait, or the change is not agreed. The experiment goes on, the original's replays stay; its own are kept, and gbench try <version> takes it up again. One already judged stops and keeps its result. (gbench --stop is another thing: this checkout's use of the bench)",
			"  --reset   gbench try original --reset, while no version was tried: the original starts again from nothing. Its replays and their judging count no more, what they cost still does, and a case may take another run. For a rehearsal whose cases or inputs changed; a criterion or a reader changed needs none: the same line judges again and sends nothing",
			WAIT_HELP,
		].join("\n"),
		flags: {
			cases: "text",
			against: "text",
			only: "text",
			replays: "text",
			reset: "switch",
			stop: "switch",
			wait: "text",
			exp: "text",
		},
		answeredBy: "try",
	},
	{
		verb: "finish",
		// CLI decision 7: no judging panel asked for the files within about 60 s
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.noProgress,
		],
		usage: [
			"gbench finish [<folder> | <version> --confirm --cases <n>]   the experiment ends, with what was learnt: its report written beside its file, nothing sent, it costs nothing",
			"  <version> --confirm   check it on cases no version of the experiment has run on, and at the final step: it costs money, the version and the original are replayed there and judged by the judging panel. Confirmed, not confirmed or can't tell, by the criterion it was better on; one that must not get worse and did is named beside it. The experiment goes on",
			"  --cases <n> | '<case>,<case>' | all   how many of them, or which: those with a run no version ran on; again with more, they add up. None left: name new cases in the file, each with its run, then the same line",
			"  the same line again goes on, and once done says the same",
			WAIT_HELP,
		].join("\n"),
		flags: { wait: "text", confirm: "switch", cases: "text", exp: "text" },
		answeredBy: "finish",
	},
	{
		verb: "show",
		readsAddress: true,
		exits: [EXIT.done, EXIT.failed, EXIT.refused, EXIT.serverUnreachable],
		usage: [
			"gbench show   the experiment: where it stands, each version with a word a criterion",
			"  <version>   its verdict: each criterion better, worse, same or can't tell, one that must not get worse by the same rule, what could still hide, how sure it is, then its cases, a line each, a sign a replay, and why it lost; --lost, every reason",
			"  <version>/<case>[/<replay>[/<call>]]   one case: both outputs, what the judges read and why they chose; with no replay named, the one worse on the most criteria; with a call, that call alone, what it was sent too",
			"  <version> --against <version>   the two, judged against each other where one was built on the other",
			"  <version>/<case>[/<replay>] --against <version>   the case beside that version, judged against it or not: its answers where there are some, what the calls were sent; --calls beside it too",
			"  <version>[/<case>[/<replay>]] --diff   only the lines that differ from what it is judged against, a case at a time, the replay it was worst on; a case, all its replays; before any judging too",
			"  <version>[/<case>] --no ['<criterion>']   the cases behind each no to a yes or no criterion, a replay beside the other side's, with the reason; every such criterion where none is named",
			"  <version>/<case>[/<replay>] --calls [all]   its model calls beside the other side's: those answered otherwise, from the line they first differ on; all, every answer whole, in the order they ran",
			"  <version>[/<case>[/<replay>]] --sent   what changed in what its calls were sent, once for the whole version: first what the other side was always sent and this one never is, then what changed in every case; a case, each of its calls",
			"  <version> --judging   how the replays judged lead to the judgments: a sum that adds up, those carried over, the new ones and their judges",
			"  <version>/<case>[/<replay>] --store   a whole graph's replay: the seed it started on, its store calls, changes and misses, the original's beside it",
			"  original   its outputs, a case at a time, and what it came to against itself; original/<case>[/<replay>] one of them",
			"  exp:<n> | compare:<n>[/p<k>]   an earlier experiment, one of its comparisons",
			"gbench show <address>      read a graph, a run or '@interrupted'",
			"  <graph_id> [--input-example | --read schema]   its server, steps and edges, runs; a first input, or a skeleton to fill; its whole input schema",
			"  <graph_id>/<run> [--checkpoints] [--read <path,…>]   a run's steps per namespace, its interrupt or error; its checkpoints; values at paths",
			"  '@interrupted'   the threads waiting on a resume",
			"  '@today' | '@yesterday' | '@2026-12-24' | '@2026-12-24T14:00..15:30' [--client | --state | --cost | --cache | --store] [--graph <id>]   a time's runs of every graph, oldest first, or that view of each, by node where it has one; then the totals; local time",
			"  --max <tokens>   cut the output at a line boundary, saying what was left",
			"  <graph_id>/<run>/<call>[:<block>] [--read <path,…>] [--full]   a model call (0001…): header, parameters, context, response (whole; the request cut, --full keeps it whole); one block of it",
			"  <graph_id>/<run>/<call>:response | :system   the answer's text, the system prompt, whole",
			"  <graph_id>/<run>/<call> --context-diff [--against run]   its messages against the previous call of its step (or run, else the thread's run before)",
			"  <graph_id>/<run> --state [--all] [--node <step>] [--steps]   the channels the run changed, ranked: output or read by a model call, then input, the rest folded as other (--all lists them); then one line per step, those that wrote nothing folded (--steps unfolds); with --node, what that step was given and gave",
			"  <graph_id>/<run|thread:<id>> --changed <path> [--since turn:<n>]   every step that changed a path, from the thread's nth run on with --since, its writer, the change shaped by its values: appended, keyed table, text by sentence, keys, old → new",
			"  <graph_id>/<run> --find '<text>'   the first step and path holding the text",
			"  <graph_id>/<run> --check [--all-steps]   the state against its schema: 0 matches, 1 mismatches, 2 no schema",
			"  <graph_id> --state-schema [--channel <c>]   the declared channels: type, input/output/internal",
			"  <graph_id>/thread:<id> [--channel <c>]   the runs of a thread, each its ranked changes, the first one seeding; a channel's log: every write, run, writer@step, address, change",
			"  <graph_id>/<run>/state@<step>[:<path>]   the state, or one value, at a step; --full for all of it",
			"  <graph_id>/<run|thread:<id>> --client [--kind <k,…>]   what the client gave and got back: the input, the custom stream events (time, node@step, kind, summary; a change linked to its state write or marked ⚠ no state write), the output; bounded, `next:` narrows by kind",
			"  <graph_id>/<run>/client/out/<n>   one custom event whole",
			"  <graph_id>/<run> --cost   the run's cost, per step costliest first",
			"  <graph_id>/<run> --store   what the store hook kept: where the run came from, the seed it started on by namespace, each store call, the changes, the misses, outside traffic, not hermetic",
			"  <graph_id>/<run> --cache [--node <path|step>]   each call's cache outcome and cause, the double writes, the rules broken",
			"  '<graph_id>/<run>/<call>:<block>' --up-to [--check] [--out <file>]   the context up to a block, as {headers, body}",
			"  '<graph_id>/<run>/<call>[:<block>]' --find '<words>'   the blocks holding the words, as --patch takes them",
			"  lab:<name> [--diff]   a lab: its call, match, spend, files, variants; the files against their variant",
			"  v:<variant> [--diff] [--read <path,…> [--varies] [--count <regex>]]   a variant, its samples; a mask over its replies",
			"  v:<variant>/t:<n>[/ask:<k>]   a try's reply, usage and timing; an ask",
			"  tag:<t> [--max <tokens>] [--out <file>]   every sample of each tagged lab's current variant: text and tool calls; --out writes them all to a file, {tag, labs: [{variant, lab, tries: [{round, n, status, cost, error, content}]}]}, not under data as --json has it. An earlier variant is read by v:",
			"  v:<variant> --answers [--with v:<other>] [--max <tokens>]   each try's answer whole, identical ones grouped; two variants try by try",
			"  --group '<regex>'   with --answers: group samples by the regex's first capture, else its whole match; no match is (none)",
			"    e.g. --group 'years: (\\d+)'  ->  19 ×7  t:1 t:2 …  ·  15 ×3  t:4 …",
		].join("\n"),
		flags: {
			"input-example": "switch",
			checkpoints: "switch",
			cost: "switch",
			store: "switch",
			cache: "switch",
			node: "text",
			read: "text",
			max: "text",
			"up-to": "switch",
			check: "switch",
			out: "text",
			find: "text",
			diff: "switch",
			no: "text or none",
			calls: "text or none",
			judging: "switch",
			sent: "switch",
			lost: "switch",
			varies: "switch",
			count: "text",
			answers: "switch",
			with: "text",
			group: "text",
			"context-diff": "switch",
			state: "switch",
			steps: "switch",
			all: "switch",
			changed: "text",
			since: "text",
			"state-schema": "switch",
			channel: "text",
			"all-steps": "switch",
			full: "switch",
			against: "text",
			client: "switch",
			kind: "text",
			graph: "text",
			exp: "text",
		},
		answeredBy: "show",
	},
	{
		verb: "judge",
		exits: [EXIT.done, EXIT.failed, EXIT.refused, EXIT.stillRunning],
		usage: [
			"gbench judge --panel   has the project's judging panel up, at once: one agent process of its own, told nothing of your conversation, that has every waiting output judged blind by fresh judges, for every experiment open. try and finish --confirm start it by themselves; typed, it also tries again what it had stopped on. Its session is named judging panel · <project>; never send it a message",
			'  Claude Code, on the plan it is logged in with; another agent: gbench.json { "judges": { "command": "<command>" } }, its instructions on its standard input. It works in experiments/judging-panel, under the settings.json written there',
			"gbench judge --exp <n> --test <copy of a judge file> --right '<id>=<answer>, …'   a known-answer test: you edited outputs in the copy so that the right answer is beyond doubt, the panel judges it, and each answer is set beside the right one (B, tie, no, 2, or 'not A'). It tells whether a criterion's words hold, and counts in no result",
			"gbench judge   the panel's own, refused to anyone else: waits for judge files and hands each out once, for one fresh judge each",
		].join("\n"),
		flags: { exp: "text", panel: "switch", test: "text", right: "text" },
		answeredBy: "judge",
	},
	{
		verb: "budget",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench budget <dollars> --ok '<their words>'   the project's daily budget, in the person's words, written in its gbench.json; 0 allowed; none yet: propose 15",
			"gbench budget --extend <dollars> --ok '<their words>'   so much more today only, in place of any extension given before today; gone at midnight",
			"gbench budget   what today's is, what is spent and left: experiments, labs, runs; the spend starts again at this machine's midnight, and what was left isn't carried over",
			"gbench budget --month <yyyy-mm>   what each day of that month cost, and what it went on; --json has when each part was spent",
			"  checked before every paid send: an experiment's replays, a lab's send, gbench run; none set, or an estimate over what is left: refused, nothing sent",
			"  with none set, only these go: a lab's first 3 samples of its original context, and questions asked of a try (resend --ask). What is left pays for any experiment, with no new agreement",
		].join("\n"),
		flags: { ok: "text", extend: "text", month: "text" },
		answeredBy: "budget",
		withoutOk: ([typed], flags) => {
			const { extend } = flags;
			const asked = [typed, extend].filter((each) => each !== undefined);
			if (
				!asked.length ||
				asked.some((each) => dollarsOf(String(each)) === undefined) ||
				isOkGiven(flags)
			)
				return undefined;
			const bare = (each: unknown) => String(each).replace(/^\$/, "");
			return {
				why: "a budget is the person's: --ok '<their words>' quotes them",
				next: [
					askLine(
						"budget",
						...(typed === undefined ? [] : [bare(typed)]),
						...(extend === undefined ? [] : ["--extend", bare(extend)]),
					),
				],
			};
		},
	},
	{
		verb: "",
		exits: [EXIT.done, EXIT.failed, EXIT.serverUnreachable],
		usage:
			"gbench [<url>] [--stop] [--version|-v]    start or join this project's instance, one for every checkout of its repository; print the page's address (http://localhost:<port>/); attach <url>, brief; --stop ends this checkout's use (a version alone: gbench try <version> --stop), and the instance once no other checkout uses it; --version prints gbench's version",
		flags: { stop: "switch", version: "switch" },
	},
	{
		verb: "attach",
		exits: [EXIT.done, EXIT.refused, EXIT.serverUnreachable],
		usage:
			"gbench attach <url> | <graph_id> <url>   attach an Agent Server's graphs, or re-point one graph",
		flags: {},
		answeredBy: "attach",
	},
	{
		verb: "detach",
		exits: [EXIT.done, EXIT.refused],
		usage:
			"gbench detach <url> | <graph_id>   remove an attachment, a server's or one graph's; its runs, labs and captures stay readable",
		flags: {},
		answeredBy: "detach",
	},
	{
		verb: "doctor",
		exits: [EXIT.done, EXIT.refused, EXIT.serverUnreachable],
		usage: [
			"gbench doctor [--url <url|port>]   an Agent Server's state, language and graphs; the instance",
			"  once a day it asks npm whether a newer graph-bench is out, sending nothing of you or the project; GBENCH_NO_UPDATE_CHECK=1 turns that off",
		].join("\n"),
		flags: { url: "text" },
	},
	{
		verb: "capture",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench capture [on|off] [--dry-run] [--ok '<their words>']   exact capture of every model call: its status; on, shown and asked first; off, taking out what on wrote",
			"  --dry-run   what on would write, and a fake-key call as the hook would store it; nothing written",
			"  --ok '<their words>'   answer the question: only with the human's own words",
			"  captured calls of no kept run stay 7 days, or gbench.json's capture.\"keep days\"; a kept run's calls and store capture go with the run",
		].join("\n"),
		flags: {
			"dry-run": "switch",
			ok: "text",
			// a setting now: refused with where it goes
			retention: "text",
		},
	},
	{
		verb: "run",
		readsAddress: true,
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.serverUnreachable,
			EXIT.interrupted,
		],
		usage:
			[
				"gbench run <graph_id> --input <json|'@example'|'@last'> | --input-file <path> | --input -   start a run, wait up to 90 s; the same line again starts another",
				"  --label <name>   name the run (unique per graph; not a number, r<n>, a graph_id or @…)",
				"  --case <name>   the case it runs (default: --input-file's base name less its extension)",
				"  --interrupt-before <step,…> | --interrupt-after <step,…>   stop the run there (a static interrupt)",
				"  --thread <thread|run|'@last'>   a new run on that thread; quote '@last' in PowerShell (refused while it waits on a resume); with --seed, the thread id the seeded run is given, a UUID (the server's rule)",
				"  --background   start it and return at once (exit 3); then gbench wait <graph_id>/<run>; with --seed, gbench record (a seeded run has no wait)",
				"  --config-file <path|->   the run's configurable (a JSON object), sent as its config and recorded; '@last' reuses the last run's",
				"  --node <step> --input-file <its input>   run that one step alone on the input you give it, stop after it",
				"    [--state-file <values>]   the thread's values first, written as a step after which nothing runs",
				"    [--continue]   run on from the step to the graph's end",
				"  --ok '<their words>'   run it though its last run's calls name a model with no price (they count as $0), the person's yes in their words; without it such a run is refused",
				'  --seed <file|run>   run it on the bench\'s own hooked server of the original commit, its store a private one seeded with the file (a JSON array of { "namespace": [..], "key": "..", "value": .. }, "key": null for a namespace taken empty; a namespace part "{configurable.thread_id}" or "{configurable.run_id}" is the run\'s own) or with a kept run\'s seed; the run is kept in the pool, your project and its store untouched',
			].join("\n") +
			"\n" +
			JSON_RULES,
		flags: {
			input: "text",
			"input-file": "text",
			label: "text",
			"interrupt-before": "text",
			"interrupt-after": "text",
			background: "switch",
			thread: "text",
			node: "text",
			"state-file": "text",
			continue: "switch",
			case: "text",
			"config-file": "text",
			ok: "text",
			seed: "text",
		},
		onNotFinished: RUN_GOES_ON,
		answeredBy: "run",
	},
	{
		verb: "wait",
		readsAddress: true,
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.noProgress,
			EXIT.serverUnreachable,
			EXIT.interrupted,
		],
		usage: "gbench wait <run> [--for 90]   wait on a run",
		flags: { for: "text" },
		answeredBy: "wait",
	},
	{
		verb: "resume",
		readsAddress: true,
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.serverUnreachable,
			EXIT.interrupted,
		],
		usage:
			"gbench resume <thread> [--value <text|json> | --value-file <path> | --value -]   resume an interrupted thread\n" +
			"  --config-file <path|->   the run's configurable (a JSON object); without it, the thread's newest run's\n" +
			"  --ok '<their words>'   resume it though its graph's last run named a model with no price (they count as $0), the person's yes in their words; held to the budget as any run\n" +
			JSON_RULES,
		flags: {
			value: "text",
			"value-file": "text",
			"config-file": "text",
			ok: "text",
		},
		onNotFinished: RUN_GOES_ON,
		answeredBy: "resume",
	},
	{
		verb: "lab",
		readsAddress: true,
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench lab <graph_id>/<run>/<call> --as <name>   a call lab: the call's request written as files, one per block",
			"  --from-runs <graph_id>[/@<time>] | '*'[/@<time>] --call <node|label|n> --tag <t>   one lab a matching recorded call (app-captured runs too; a label matches its nested nodes, `a.b` = `a › b`); a call's lab already open is kept",
			"  v:<variant> --as <name>   a lab from a variant's files",
			"  --new <name> [--from <graph_id>/<run>/<call>]   a lab written by hand, the call's model and max_tokens",
			"  --from-request <file|-> --as <name>   a lab from a Messages request body captured elsewhere (e.g. your app's own call); into a lab that exists, its next variant",
			"  --from-request <folder> | <file> <file> … --tag <t>   many at once: each file a lab named after it or, where that lab exists, its next variant",
			"  --why '<words>'   with --from-request: why these requests, the change itself in at most 60 characters",
			"  --tag <t>[,<t>]   on any lab line: tag the lab, for resend --tag",
			"  --case <name>   on any lab line: the case it is; else a lab is its own case",
			"gbench lab exp:<n>/<version>/<case>/<replay>/<call> --as <name>   a lab from a call of an experiment's replay",
			"The page shows one lab's call, or two side by side:",
			"  --beside <lab>   on a lab line, or gbench lab lab:<name> --beside <lab>: put it beside <lab>, in place of the one there",
			"  gbench lab lab:<name> --alone   take away what is beside it; no lab is deleted",
		].join("\n"),
		flags: {
			as: "text",
			new: "text",
			from: "text",
			"from-request": "text",
			"from-runs": "text",
			call: "text",
			why: "text",
			tag: "text",
			case: "text",
			beside: "text",
			alone: "switch",
		},
		answeredBy: "lab",
	},
	{
		verb: "resend",
		exits: [EXIT.done, EXIT.failed, EXIT.refused, EXIT.stillRunning],
		usage: [
			"gbench resend <lab> | v:<variant>   send the lab's files as a variant (its original context first), wait up to 90 s",
			"  --n <1-20>   samples, default 3: the first, then the rest once its answer began",
			"  --why '<words>'   why this variant   --why-file <file|->   the same, read from a file or stdin",
			"  --set '<file>.json:<path>=<value>'   --patch <file|->   edit the files first",
			"  --dry   what would be sent, nothing written   --drop-thinking   drop thinking blocks after an edit",
			"  --without '<block>[,<block>]'   send the lab without those blocks (system[1], messages[0].content[2]), its files untouched",
			"gbench resend --tag <t> [--n <1-20>]   a new round on each tagged lab's current variant, as stored: side by side, checked and priced once",
			"  --missing   bring each lab to --n samples in all instead, nothing sent twice; run it again on exit 3 only. It finishes, it never draws again: for fresh samples, send without it first",
			"  --dry   on a tag too: what would be sent, what it may cost, or why it would be refused",
			"gbench resend v:<variant>/t:<n> --ask '<question>'   ask the try why",
			"  priced, and held to the project's budget (gbench budget), never part of an experiment; with none set, only a lab's first 3 samples of its original context, and questions asked of a try, go",
			"  --ok '<their words>'   send it though its recorded calls name a model with no price (they count as $0), the person's yes in their words; without it such a send is refused",
		].join("\n"),
		flags: {
			ok: "text",
			n: "text",
			budget: "text",
			why: "text",
			"why-file": "text",
			set: "text",
			patch: "text",
			dry: "switch",
			"drop-thinking": "switch",
			without: "text",
			ask: "text",
			tag: "text",
			missing: "switch",
		},
		onNotFinished:
			"the samples go on; read them with gbench show v:<variant>, and with --tag, the same line with --missing",
		answeredBy: "resend",
	},
	{
		verb: "purge",
		readsAddress: true,
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench purge [<graph_id>|<graph_id>/<run>|<graph_id>/thread:<id>|exp:<n>] [--all]   delete the model calls the capture hook recorded, and say what was removed; a run that fills a case stays whole, with the runs it called and the one that called it, each named: only purge --all takes it",
			"  <graph_id>   only that graph's captured calls; a file that holds other graphs' calls too is rewritten without them, but a running server's file of today (below)",
			"  exp:<n>   one ended experiment: its replays, comparisons, what its judges wrote, its report; its cases and versions stay. Experiments are the person's work: only purge exp:<n> or purge --all removes one, never by age",
			"  <graph_id>/<run>   only that run's (`r4`, a label, `@last`); <graph_id>/thread:<id> every run of that thread's; the capture files are rewritten without them, but a running server's file of today, which keeps their lines until retention removes it (they never come back)",
			`  --all --ok '<their words>'   only when the person asks for it, in their words: every record of this project, for every checkout (runs, calls, labs, experiments and what their judges wrote, captured calls); what today cost still counts on the day's budget, the copies an upgrade or a gather kept (each goes on its own at a start, a gather's ${COPIES_KEPT_DAYS.gather} days after it, an upgrade's ${COPIES_KEPT_DAYS.upgrade}), the replays' store seeds and the versions' worktrees the bench made included, each named; the attached servers stay; takes no target`,
			"gbench purge --older-than <n>m|h|d|w   the runs older than that (`1d`, `36h`, `1w`), each by its own age: their calls, states, captured calls, the labs made from them; a captured call of no run by its own too; a run that fills a case stays, with the runs it called and the one that called it, their number said, and every experiment (only purge exp:<n> or purge --all removes one), and what they cost today still counts on its budget; the files go first, best-effort, then the rows; takes no target and no --all",
			"gbench purge --versions   stop the version servers and remove the worktrees the bench made for versions from your repository (git worktree remove, each alone; never a prune of your other worktrees), saying the space freed; no record, spend or experiment goes, so no --ok; a replay makes its worktree again. Then gbench --stop, and a scratch home is a plain folder you can delete; takes no target and no --all",
		].join("\n"),
		flags: {
			all: "switch",
			ok: "text",
			"older-than": "text",
			versions: "switch",
		},
		answeredBy: "purge",
		withoutOk: (args, flags) =>
			flags.all !== true ||
			args.length > 0 ||
			flags["older-than"] !== undefined ||
			flags.versions !== undefined ||
			isOkGiven(flags)
				? undefined
				: {
						why: "purge --all deletes every record of this project, for every checkout: it is the person's to ask for, in their words",
						next: [askLine("purge", "--all")],
					},
	},
	{
		verb: "record",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench record   what was recorded: the runs that can fill a case, per served graph (from the app or a server, tags, store sizes), and how many runs, the newest day's; gbench show '@today' lists a time's",
			"  the bench always records while it runs, every run of its attached servers, every checkout's",
			"gbench record [--] <your app's start command…>   runs your app with the capture hook, which keeps its runs whether the bench runs or not (the bench reads them at its next start); its output, exit code and Ctrl+C pass through, its own flags untouched after its first word; refused with NODE_ENV=production",
			"    the hook loads in Node apps only: a Python app runs with nothing captured, until gbench capture on puts the hook in its virtual environment (gbench capture on --dry-run says what it writes)",
		].join("\n"),
		flags: {},
		answeredBy: "record",
		startsCommand: (word) => !/^(on|off|\d+)$/.test(word),
	},
	{
		verb: "find",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			'gbench find "<text>" [--in <time> | <graph_id>/<run>] [--node <n>]   the calls whose answer holds the text, else whose request does, in the newest runs, or those of --in: a time (@today, @2026-12-24T14:00..15:30) or one run; then the replayed steps whose name or output holds it',
			"  --node <n>   only that step's calls and replayed outputs",
		].join("\n"),
		flags: { in: "text", node: "text" },
		answeredBy: "find",
	},
	{
		verb: "projects",
		exits: [EXIT.done],
		usage: [
			"gbench projects [--forget <key> [--ok '<their words>']]   every project home on this machine, as this home's index lists it: name, bench state, runs, size, last run, page or folder; the app data's path and size; needs no bench",
			"  --forget <key>   remove a home whose folder is gone, as the index's delete does; one holding records only on the person's words",
		].join("\n"),
		flags: { forget: "text", ok: "text" },
	},
	{
		verb: "feedback",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			'gbench feedback "<what happened, what you did instead, what would be better>" [--kind bug|friction|idea]   leave a note about gbench itself, friction unless said; kept on this computer, nothing sent; the person reads it on the page',
			"  --note-file <path|->   a longer note, read from a file or stdin; with report, its text",
			"  taken out before it is kept, and said: paths, keys, email and web addresses, the names this project's records hold",
			"gbench feedback list   every note of this computer, the open ones first",
			'gbench feedback report <n> ["<text>"]   a note, or that text in its place, and a link that opens it as a public issue: the person sends it, or not',
			'gbench feedback close <n> "<why>"   nothing more is to be done about it',
		].join("\n"),
		flags: { kind: "text", "note-file": "text" },
	},
	{
		verb: "hub",
		exits: [EXIT.done, EXIT.refused],
		usage:
			"gbench hub stop   stop this home's index (its address: gbench doctor; GBENCH_PORT moves it); any verb starts it again",
		flags: {},
	},
];

/** What people type for a flag of the bare verb, as a verb (v3-F8). */
const FLAG_TYPED_AS_VERB: Record<string, string> = {
	stop: "--stop",
	help: "--help",
	"-h": "--help",
};

const FLAGS_OF_EVERY_VERB: Record<string, FlagKind> = {
	json: "switch",
	pretty: "switch",
	help: "switch",
};

/**
 * Flags no longer spelled so, each refused with the line that types `now` instead; `takesValue`, it took the next word.
 * Every verb's (the person's yes before `--ok`, CLI decision 2) is refused here and named in no help or document
 * (tests/conventions/retired-flags.test.ts).
 */
/** Every verb's name, the bare one's (empty) left out. */
export const VERB_NAMES: readonly string[] = verbTable.flatMap(({ verb }) =>
	verb ? [verb] : [],
);

/** Every flag's name, whichever verb's. */
export const FLAG_NAMES: readonly string[] = [
	...new Set(
		verbTable
			.flatMap(({ flags }) => Object.keys(flags))
			.concat(Object.keys(FLAGS_OF_EVERY_VERB)),
	),
];

export const RETIRED_FLAGS: readonly {
	name: string;
	takesValue: boolean;
	now: string;
}[] = [
	{ name: "yes", takesValue: false, now: "ok" },
	{ name: "unpriced-ok", takesValue: true, now: "ok" },
	{ name: "agreed", takesValue: true, now: "ok" },
];

export interface ParsedCommand {
	entry: VerbEntry;
	args: string[];
	flags: Record<string, string | boolean>;
	/** The person's command after the verb's own words, as typed (`startsCommand`). */
	command?: string[];
}

/** Why a command was refused, and the line to try instead. */
interface CommandRefusal {
	refused: string;
	instead: string;
}

function unknownVerb(verb: string): CommandRefusal {
	const asFlag = FLAG_TYPED_AS_VERB[verb];
	const guess =
		asFlag ??
		closestName(verb, verbTable.map((known) => known.verb).filter(Boolean));
	const shown = asFlag ? `gbench ${asFlag}` : guess;
	return {
		refused: `unknown verb ${verb}${shown ? `: did you mean ${shown}?` : ""}`,
		instead: asFlag
			? `gbench ${asFlag}`
			: guess
				? `gbench ${guess} --help`
				: "gbench --help",
	};
}

/** The verb another of whose flags this is, the typed one aside. */
const ownerOfFlag = (entry: VerbEntry, name: string): VerbEntry | undefined =>
	verbTable.find((other) => other !== entry && other.flags[name]);

/**
 * An option typo (fixes#D9): did-you-mean, and the command as typed with the option corrected as its `next:`; a flag of
 * another verb its positionals do not fit is said whose it is, the line kept on the verb typed (FIX5 NEW-7).
 */
function unknownFlag(
	entry: VerbEntry,
	typedWords: string[],
	at: number,
): CommandRefusal {
	const typed = typedWords[at] ?? "";
	const owner = ownerOfFlag(entry, typed.replace(/^-+/, ""));
	const known = Object.keys({ ...entry.flags, ...FLAGS_OF_EVERY_VERB });
	const guess = closestName(typed.replace(/^-+/, ""), known);
	const verbPart = entry.verb ? `${entry.verb} ` : "";
	// T122: --ok takes the person's words: the correction is their ask, the words theirs to give
	const correctedWords =
		guess === "ok"
			? typedWords.toSpliced(at, 1, "--ok", "<their words>")
			: typedWords.with(at, `--${guess}`);
	const corrected = guess ? runnableLine(correctedWords) : undefined;
	// a correction that needs the person's yes is their ask, never a next: into its refusal (V1-45)
	const parsed = guess ? parseCommand(correctedWords) : undefined;
	const withoutOk =
		parsed && !("refused" in parsed)
			? okRefusalOf(parsed.entry.verb, parsed.args, parsed.flags)
			: undefined;
	return {
		refused: `unknown option ${typed}${owner ? ` of gbench${entry.verb ? ` ${entry.verb}` : ""}: it is gbench ${owner.verb}'s` : ""}${guess ? `: did you mean --${guess}?` : ""}${withoutOk ? " it needs the person's yes, in their words" : ""}`,
		instead:
			withoutOk?.next[0] ??
			(guess === "ok" && corrected ? `ask: ${corrected}` : corrected) ??
			`gbench ${verbPart}--help`,
	};
}

/**
 * A flag that belongs to another verb (v3-F8: `run … --for 5` is `wait`'s): did-you-mean that verb, on the same target;
 * only when the verb typed has no target, or both read an address: else its positionals mean another thing (FIX5 NEW-7).
 */
function flagOfAnotherVerb(
	entry: VerbEntry,
	name: string,
	after: string[],
	positionals: string[],
): CommandRefusal | undefined {
	const owner = ownerOfFlag(entry, name);
	if (!owner) return undefined;
	const target = positionals[0];
	const isSameTarget = entry.readsAddress && owner.readsAddress;
	if (target !== undefined && !isSameTarget) return undefined;
	// a graph_id names its newest run where the other verb reads a run
	const address =
		target === undefined
			? undefined
			: target.includes("/") || target.startsWith("@") || owner.verb === "show"
				? target
				: `${target}/@last`;
	const value = owner.flags[name] === "text" ? after[0] : undefined;
	// a verb that needs a first word the line lacks is given its placeholder to fill, never run bare (V1-37)
	const needed = /^gbench \S+ (<[^>]+>)/.exec(owner.usage)?.[1];
	const line = gbenchLine(
		owner.verb,
		...(address ? [address] : needed ? [needed] : []),
		`--${name}`,
		...(value ? [value] : []),
	);
	return {
		refused: `--${name} belongs to gbench ${owner.verb}: did you mean ${line}?`,
		instead: line,
	};
}

/** The refusal of a line typed without the person's yes where its verb's row needs it (T73), at the CLI before any
 * instance starts and in the instance for every other caller; none where the line needs none. */
export const okRefusalOf = (
	verb: string,
	args: string[],
	flags: TypedFlags,
): OkRefusal | undefined =>
	verbTable.find((known) => known.verb === verb)?.withoutOk?.(args, flags);

/** Reads a command by its verb's row: its positionals, and its flags as the row declares them. */
export function parseCommand(
	typedWords: string[],
): ParsedCommand | CommandRefusal {
	// `-v` as the first word is the bare verb's `--version`; after a verb it stays that verb's unknown option.
	const typed =
		typedWords[0] === "-v" ? typedWords.with(0, "--version") : typedWords;
	const first = typed[0] ?? "";
	// The bare verb takes a server's address (see-graph#D23): `gbench http://localhost:2024`, `gbench 2024`.
	const verb =
		first.startsWith("--") || /^(https?:\/\/|\d+$|[\w.-]+:\d+)/i.test(first)
			? ""
			: first;
	const entry = verbTable.find((known) => known.verb === verb);
	if (!entry) return unknownVerb(verb);
	const rest = verb ? typed.slice(1) : typed;
	const kinds = { ...entry.flags, ...FLAGS_OF_EVERY_VERB };
	const args: string[] = [];
	const flags: Record<string, string | boolean> = {};
	for (let at = 0; at < rest.length; at++) {
		const word = rest[at] ?? "";
		if (word === "-h") {
			flags.help = true;
			continue;
		}
		if (
			args.length === 0 &&
			entry.startsCommand &&
			(word === "--" || (!word.startsWith("-") && entry.startsCommand(word)))
		) {
			const command = rest.slice(word === "--" ? at + 1 : at);
			if (command.length) return { entry, args, flags, command };
		}
		if (!word.startsWith("--")) {
			args.push(word);
			continue;
		}
		const name = word.slice(2);
		const retired = RETIRED_FLAGS.find((flag) => flag.name === name);
		if (retired) {
			// before an app's command (record) the next word is the app's, never the old flag's value (V1-34)
			const hasValue = retired.takesValue && !entry.startsCommand;
			const after = rest.slice(at + (hasValue ? 2 : 1));
			return {
				refused: `--${name} is now --${retired.now} '<their words>': the person's yes, in their words`,
				instead: `${runnableLine([...(verb ? [verb] : []), ...rest.slice(0, at), `--${retired.now}`]) ?? `gbench ${verb} --${retired.now}`} '<their words>'${after.length ? ` ${runnableLine(after)?.replace(/^gbench /, "") ?? "…"}` : ""}`,
			};
		}
		const kind = kinds[name];
		if (!kind)
			return (
				flagOfAnotherVerb(entry, name, rest.slice(at + 1), [
					...args,
					...rest.slice(at + 1).filter((later) => !later.startsWith("-")),
				]) ?? unknownFlag(entry, typed, verb ? at + 1 : at)
			);
		if (kind === "switch") {
			flags[name] = true;
			continue;
		}
		const value = rest[at + 1];
		if (kind === "text or none" && (!value || value.startsWith("--"))) {
			flags[name] = true;
			continue;
		}
		if (value === undefined || (value.startsWith("--") && value !== "-"))
			return {
				refused: `${word} needs a value`,
				instead: `gbench ${verb ? `${verb} ` : ""}--help`,
			};
		flags[name] = value;
		at++;
	}
	return { entry, args, flags };
}

/** The words gbench reads, an app's command after `record` left out: its `--json` is the app's (V1-35). */
export function gbenchWordsOf(typed: string[]): string[] {
	const parsed = parseCommand(typed);
	const appWords = "command" in parsed ? (parsed.command?.length ?? 0) : 0;
	return typed.slice(0, typed.length - appWords);
}

/** Whether the verb's same line again goes on from where it ended, nothing sent twice, whatever interrupted it. */
export const goesOn = (verb: string | undefined): boolean =>
	["start", "try", "finish", "judge"].includes(verb ?? "");

/** One line per verb (trace#1264): its usage's first line; `<verb> --help` has the rest. */
export function usageText(): string {
	return [
		"usage: gbench <verb> …   (gbench <verb> --help for its forms and flags; gbench show --help for addresses)",
		// T122: every form of a verb, not its first alone (record <app command>, purge --older-than)
		...verbTable.flatMap((entry) =>
			entry.usage
				.split("\n")
				.filter((line, at) => at === 0 || line.startsWith("gbench "))
				.map((line) => `  ${line}`),
		),
		"  every verb takes --json [--pretty] and --help; --json is compact unless --pretty or a terminal",
		"  gbench --version   the bench's version",
		"environment: GBENCH_ANTHROPIC_API_KEY  the key resend sends with, from the shell that runs it, else from the project's .env in the bench's home, written there by the person (gbench doctor says where) · GBENCH_HOME  the bench's home, default ~/.graph-bench · GBENCH_PORT  the index's port, default 4174 · GBENCH_ASCII=1  the marks (· Δ − –) as ASCII, for a shell that reads a pipe in a codepage",
		`exit codes: ${exitWords(Object.values(EXIT))}`,
	].join("\n");
}

/** A verb's `--help`: its usage and the exit codes it gives (fixes#D6); show's also the address forms. */
export function verbHelpText(entry: VerbEntry): string {
	return `${entry.usage}${entry.verb === "show" ? `\n${ADDRESS_FORMS}` : ""}\nexit codes: ${exitWords(entry.exits, entry.onNotFinished)}`;
}

function editDistance(left: string, right: string): number {
	let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
	for (let row = 1; row <= left.length; row++) {
		const current = [row];
		for (let column = 1; column <= right.length; column++) {
			const substitution =
				(previous[column - 1] ?? 0) +
				(left[row - 1] === right[column - 1] ? 0 : 1);
			current.push(
				Math.min(
					(previous[column] ?? 0) + 1,
					(current[column - 1] ?? 0) + 1,
					substitution,
				),
			);
		}
		previous = current;
	}
	return previous[right.length] ?? 0;
}

/** The closest known name within two edits, for a refusal's did-you-mean (PD42). */
export function closestName(
	typed: string,
	known: string[],
): string | undefined {
	const ranked = known
		.map((name) => ({ name, distance: editDistance(typed, name) }))
		.sort((left, right) => left.distance - right.distance);
	const best = ranked[0];
	return best && best.distance <= 2 ? best.name : undefined;
}
