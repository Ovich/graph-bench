// The verbs of the product design §3.10 (#1109, PD103: no `env`), and `purge` (capture-hook#D14); those not built yet name their sprint (grounding#D21).
// A verb is parsed by its row (see-graph#D39): the seat that builds a verb edits only that verb's row.
import { EXIT, type ExitCode, type VerbName } from "@graph-bench/contracts";
import { gbenchLine, runnableLine } from "./command-lines";

/** `switch` takes no value; `text` takes the next argument. */
type FlagKind = "switch" | "text";

interface VerbEntry {
	verb: string;
	usage: string;
	/** The sprint that builds it; undefined once built. */
	sprint?: number;
	/** The flags it takes beside `--json` and `--help`, without their dashes. */
	flags: Record<string, FlagKind>;
	/** The control API's verb it is answered by (see-graph#D11); none: the CLI answers it. */
	answeredBy?: VerbName;
	/** The exit codes it gives, named in its `--help` (fixes#D6). */
	exits: ExitCode[];
	/** It goes on working for who knows it; the help does not name it. */
	isOldName?: true;
	/** Its first positional is a graph's or a run's address: another verb's flag typed on it keeps that address (FIX5). */
	readsAddress?: true;
	/** The words its first argument may be, when it has any: another is refused here, before an instance starts. */
	subcommands?: readonly string[];
}

/** What each exit code means (PD33, experiments#D19), the table `--help` prints (fixes#D6). */
const EXIT_WORDS: Record<ExitCode, string> = {
	[EXIT.done]: "done",
	[EXIT.failed]: "failed",
	[EXIT.refused]: "refused",
	[EXIT.stillRunning]: "still running",
	[EXIT.noProgress]: "no progress",
	[EXIT.serverUnreachable]: "unreachable",
	[EXIT.interrupted]: "interrupted",
	[EXIT.waitingOnHuman]: "waiting for the human",
};

const exitWords = (codes: ExitCode[]): string =>
	codes.map((code) => `${code} ${EXIT_WORDS[code]}`).join(" · ");

/** The address forms every verb reads (D14, call-labs#D15), in `gbench --help` (fixes#D6). */
const ADDRESS_FORMS = [
	"addresses:",
	"  <graph_id>   a graph            <graph_id>/<run>   a run: r<n>, its label, or @last (this checkout's newest)",
	"  <graph_id>/thread:<id>   a thread            <graph_id>/<run>/<call>[:<block>]   a model call (0001…), one block",
	"  '@interrupted'   threads waiting on a resume",
	"  lab:<name>   a lab            v:<variant>[/t:<n>[/ask:<k>]]   a variant, a try, an ask",
	"  quote what starts with @ ('@last', '@example'): PowerShell reads a bare @ as a splat",
].join("\n");

/** D15's rules, in run's and resume's --help (v1-F3). */
const JSON_RULES = [
	"  JSON in a shell: give it from a file (--input-file <path>, --value-file <path>) or stdin (-); @<file> is accepted too.",
	"  inline JSON that does not parse is refused, exit 2, with the file form as a hint.",
	'  --value text that is not JSON is taken as a JSON string: --value yes is "yes".',
].join("\n");

const verbTable: VerbEntry[] = [
	{
		verb: "",
		exits: [EXIT.done, EXIT.failed, EXIT.serverUnreachable],
		usage:
			"gbench [<url>] [--stop] [--version|-v]    start or join this project's instance, one for every checkout of its repository; print the page's address (http://localhost:<port>/); attach <url>, brief; --stop ends this checkout's use, and the instance once no other checkout uses it; --version prints gbench's version",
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
		usage:
			"gbench doctor [--url <url|port>]   an Agent Server's state, language and graphs; the instance",
		flags: { url: "text" },
	},
	{
		verb: "capture",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench capture [on|off] [--dry-run] [--yes] [--retention <days>]   exact capture of every model call: its status; on, shown and asked first; off, taking out what on wrote",
			"  --dry-run   what on would write, and a fake-key call as the hook would store it; nothing written",
			"  --yes   answer the question: only on the human's word",
			"  --retention <days>   how long captured calls are kept (default 7)",
		].join("\n"),
		flags: { "dry-run": "switch", yes: "switch", retention: "text" },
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
				"gbench run <graph_id> --input <json|'@example'|'@last'> | --input-file <path> | --input -   start a run, wait up to 90 s",
				"  --label <name>   name the run (unique per graph; not a number, r<n>, a graph_id or @…)",
				"  --case <name>   the case it runs, for rates (default: --input-file's base name less its extension)",
				"  --interrupt-before <node,…> | --interrupt-after <node,…>   stop the run there (a static interrupt)",
				"  --thread <thread|run|'@last'>   a new run on that thread; quote '@last' in PowerShell (refused while it waits on a resume)",
				"  --background   start it and return at once (exit 3); then gbench wait <graph_id>/<run>",
				"  --config-file <path|->   the run's configurable (a JSON object), sent as its config and recorded; '@last' reuses the last run's",
				"  --node <node> --input-file <node input>   run that one node alone on the input you give it, stop after it",
				"    [--state-file <values>]   the thread's values first, written as a node after which nothing runs",
				"    [--continue]   run on from the node to the graph's end",
				"  --unpriced-ok '<their words>'   run it though its last run's calls name a model with no price (they count as $0); without it such a run is refused",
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
			"unpriced-ok": "text",
		},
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
			EXIT.waitingOnHuman,
		],
		usage: [
			"gbench wait <run> [--for 90]   wait on a run",
			"gbench wait '@exp' [--for 90]   wait for the person's answer: 0 once nothing waits on them, 7 still waiting",
		].join("\n"),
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
			JSON_RULES,
		flags: {
			value: "text",
			"value-file": "text",
			"config-file": "text",
		},
		answeredBy: "resume",
	},
	{
		verb: "show",
		readsAddress: true,
		exits: [EXIT.done, EXIT.failed, EXIT.refused, EXIT.serverUnreachable],
		usage: [
			"gbench show <address>      read a graph, a run or '@interrupted'",
			"  <graph_id> [--input-example | --read schema]   its server, nodes and edges, runs; a first input, or a skeleton to fill; its whole input schema",
			"  <graph_id>/<run> [--checkpoints] [--read <path,…>]   a run's nodes per namespace, its interrupt or error; its checkpoints; values at paths",
			"  '@interrupted'   the threads waiting on a resume",
			"  '@exp' | '@draft' | exp:<n> [--md]   an experiment: its steps, cases, versions, rubric, mandate, spend, questions to the person; --md as markdown for the chat; --rubrics every rubric it was judged by: whose, why, what changed, what it judged",
			"  case <name>   a case: the node it replays, its recorded input, the run it comes from, the node its state is written as",
			"  sample <exp:<n>/<case>/<version>/<k>> [--node <n>]   a sample: each node's output, its calls (model, usage, cost, cache)",
			"  compare:<n>[/p<k>]   a comparison: per criterion its verdict and interval, per case its paired difference; one pair, both sides and the judges' answers",
			"  --max <tokens>   cap the output at a line boundary, saying what was left",
			"  <graph_id>/<run>/<call>[:<block>] [--read <path,…>] [--full]   a model call (0001…): header, parameters, context, response (whole; the request cut, --full keeps it whole); one block of it",
			"  <graph_id>/<run>/<call>:response | :system   the answer's text, the system prompt, whole",
			"  <graph_id>/<run>/<call> --context-diff [--against run]   its messages against the previous call of its node (or run, else the thread's turn before)",
			"  <graph_id>/<run> --state [--all] [--node <name>] [--steps]   the channels the run changed, ranked: output or read by a model call, then input, the rest folded as other (--all lists them); then one line per step, those that wrote nothing folded (--steps unfolds); a node's input and result",
			"  <graph_id>/<run|thread:<id>> --changed <path> [--since turn:<n>]   every step that changed a path, its writer, the change shaped by its values: appended, keyed table, text by sentence, keys, old → new",
			"  <graph_id>/<run> --find '<text>'   the first step and path holding the text",
			"  <graph_id>/<run> --check [--all-steps]   the state against its schema: 0 matches, 1 mismatches, 2 no schema",
			"  <graph_id> --state-schema [--channel <c>]   the declared channels: type, input/output/internal",
			"  <graph_id>/thread:<id> [--channel <c>]   the runs of a thread, each its ranked changes, the first one seeding; a channel's log: every write, run, writer@step, address, change",
			"  <graph_id>/<run>/state@<step>[:<path>]   the state, or one value, at a step; --full for all of it",
			"  <graph_id>/<run|thread:<id>> --client [--kind <k,…>]   what the client gave and got back: the input, the custom stream events (time, node@step, kind, summary; a change linked to its state write or marked ⚠ no state write), the output; bounded, `next:` narrows by kind",
			"  <graph_id>/<run>/client/out/<n>   one custom event whole",
			"  <graph_id>/<run> --cost   the run's cost, per node costliest first",
			"  <graph_id>/<run> --cache [--node <path|name>]   each call's cache outcome and cause, the double writes, the rules broken",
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
			cache: "switch",
			node: "text",
			read: "text",
			max: "text",
			"up-to": "switch",
			check: "switch",
			out: "text",
			find: "text",
			diff: "switch",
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
			md: "switch",
			rubrics: "switch",
		},
		answeredBy: "show",
	},
	{
		verb: "lab",
		readsAddress: true,
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench lab <graph_id>/<run>/<call> --as <name>   a call lab: the call's request written as files, one per block",
			"  --from-runs <graph_id>[/recording:<n>] | recording:<n> | '*' --call <node|label|n> --tag <t>   one lab a matching recorded call (app-captured runs too; a label matches its nested nodes, `a.b` = `a › b`); a call's lab already open is kept",
			"gbench lab --from-runs <graph_id>[/recording:<n>] --node <node> [--call <label>] --tag <t>   cases for an experiment: one per recorded input of the node (one subgraph level down too), each refused with why when it cannot be replayed",
			"  --thread <id>[,<id>]   only these conversations' runs, to split them: whole ones to the tuning cases, the others, by the same line with another tag, to the test ones",
			"  v:<variant> --as <name>   a lab from a variant's files",
			"  --new <name> [--from <graph_id>/<run>/<call>]   a lab written by hand, the call's model and max_tokens",
			"  --from-request <file|-> --as <name>   a lab from a Messages request body captured elsewhere (e.g. your app's own call); into a lab that exists, its next variant",
			"  --from-request <folder> | <file> <file> … --tag <t>   many at once: each file a lab named after it or, where that lab exists, its next variant",
			"  --why '<words>'   with --from-request: why these requests, the change itself in at most 60 characters",
			"  --tag <t>[,<t>]   on any lab line: tag the lab, for resend --tag and rates --tag",
			"  --case <name>   on any lab line: the case it is; else a lab is its own case",
		].join("\n"),
		flags: {
			as: "text",
			new: "text",
			from: "text",
			"from-request": "text",
			"from-runs": "text",
			node: "text",
			call: "text",
			thread: "text",
			why: "text",
			tag: "text",
			case: "text",
		},
		answeredBy: "lab",
	},
	{
		verb: "resend",
		exits: [
			EXIT.done,
			EXIT.failed,
			EXIT.refused,
			EXIT.stillRunning,
			EXIT.waitingOnHuman,
		],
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
			"  a lab's original-context samples and asks are free; a changed send is priced, counted on the project's cap (gbench budget), never part of an experiment",
			"gbench resend --tag <t> --versions original,<v> [--n <1-20>] [--through <node>] [--dry]   a round of the open experiment: each of its tuning cases replayed n times on each version, ids exp:<n>/<case>/<version>/<k>",
			"  gated before any spend: started, not paused, no question waiting on the person, every case checked on every version, its estimate within the budget",
			"  the original's samples are reused from an earlier experiment while its commit is unchanged; --missing brings each case and version to --n in all",
			"  --missing --ok '<their words>'   the person sets failed samples aside (an outage, not the version's doing): they are sent again, the old ones kept with the words and not counted",
			"  --dry   checked and priced, nothing sent   --for <s>   how long a version's server has to answer /ok (default 120)",
			"  --unpriced-ok '<their words>'   send it though its recorded calls name a model with no price (they count as $0); without it such a send is refused",
		].join("\n"),
		flags: {
			"unpriced-ok": "text",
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
			ok: "text",
			versions: "text",
			through: "text",
			for: "text",
		},
		answeredBy: "resend",
	},
	{
		verb: "purge",
		readsAddress: true,
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench purge [<graph_id>|<graph_id>/<run>|<graph_id>/thread:<id>] [--all]   delete the model calls the capture hook recorded, and say what was removed",
			"  <graph_id>   only that graph's captured calls",
			"  <graph_id>/<run>   only that run's (`r4`, a label, `@last`); <graph_id>/thread:<id> every run of that thread's; the capture files are rewritten without them",
			"  --all   every record of this folder (runs, calls, labs, versions, cases, samples, captured calls), the copies an upgrade kept included; the attached servers stay; takes no target",
			"gbench purge --older-than <n>m|h|d|w   the recordings older than that (`1d`, `36h`, `1w`): their runs, calls, states, captured calls, the labs made from them; the open recording stays; the files go first, best-effort, then the rows; takes no target and no --all",
		].join("\n"),
		flags: { all: "switch", "older-than": "text" },
		answeredBy: "purge",
	},
	{
		verb: "record",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench record [on|off|<n>]   this checkout's recording switch (the page's Record button: every checkout's in use): on keeps every run started from now, off keeps nothing new",
			"  on    opens a recording: the runs of every graph of this project, their calls, states and exact calls (with the capture hook) are kept",
			"  off   closes it; a run still running is cut by the stop (the run goes on, the rest of it is not kept)",
			"  <n>   one recording's runs, one per line, by graph then thread (`gbench record 3`)",
			"    --from HH:MM[:SS] --to HH:MM[:SS]   only the runs active in that window, local time (`gbench record 3 --from 17:07 --to 17:10`)",
			"  no argument: says whether the bench records, and lists the recordings, newest first",
		].join("\n"),
		flags: { from: "text", to: "text" },
		answeredBy: "record",
	},
	{
		verb: "grade",
		readsAddress: true,
		exits: [EXIT.done, EXIT.failed, EXIT.refused],
		usage: [
			"gbench grade <graph_id>/<run> | <graph_id>/<run>/<call> | v:<variant>/t:<n>  pass|fail --why '<one line>' --by <grader>   attach a grade; the bench stores it, never grades",
			"  --source <file@commit>   the grader that gave it",
			'gbench grade - | \'@<file>\'   many, one JSON line each: {"target","grade","why","by","source"?}; a bad line is named, the others kept (exit 1); --by and --source fill the lines without',
			"  a regrade by the same grader on the same target is the one shown; the earlier stays in history",
		].join("\n"),
		flags: { why: "text", by: "text", source: "text" },
		answeredBy: "grade",
	},
	{
		verb: "rates",
		readsAddress: true,
		exits: [EXIT.done, EXIT.failed, EXIT.refused],
		usage: [
			"gbench rates <graph_id> [--by <grader>] [--case <c>] [--version <A>[,<B>]]   counts only, per node: n pass / m graded / k calls reached (in r runs)",
			"  call grades count per call; run grades per run; --version takes a commit prefix, two at most",
			"gbench rates --tag <t> [--by <grader>] [--bar <0-1>]   per tagged lab: pass / graded / samples of its current variant; exit 1 when a row is under the bar, not graded or not sent",
			"gbench rates exp:<n>|'@exp' [--tag <t>]   each comparison of the experiment, per criterion: win rate or difference with its 95 % interval, then every case's paired delta, lowest first; --tag reads only that tag's cases",
		].join("\n"),
		flags: {
			by: "text",
			case: "text",
			version: "text",
			tag: "text",
			bar: "text",
		},
		answeredBy: "rates",
	},
	{
		verb: "find",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			'gbench find "<text>" [--in <recording> | <graph_id>/<run>] [--node <n>]   the calls whose answer holds the text, else whose request does; the newest recording by default; then the samples whose node (its name or its output) holds it',
			"  --node <n>   only that node's calls and sample outputs",
		].join("\n"),
		flags: { in: "text", node: "text" },
		answeredBy: "find",
	},
	{
		verb: "version",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench version [list]   the versions: the pinned original, then each added, its commit, its files against the original, what it changes against the one added before it or whose very code it has, served, stopped, or missing (its worktree gone: never offered by default, refused in a round)",
			"gbench version pin <ref>   the original: any git ref or commit, in a detached worktree gbench makes; served (node-replay#D2); none pinned, the checkout's HEAD is when first needed",
			"gbench version add <name> --worktree <path> [--why '<what it changes>']   a version from a worktree; installed once per lockfile, the copy files put in, served on a free port",
			"  --for <s>   how long its server has to answer /ok (default 120)",
			"gbench version stop <name> | --all   its server ended, its port free, the copied files deleted",
			"gbench version rm <name>   the version dropped, its server stopped first; a worktree is removed only when gbench made it (the pinned original's)",
			'  gbench.json, the nearest up from the project, every key optional: { "versions": { "install": "<cmd>", "serve": "<cmd with {port}>", "copy": ["<path>", …] }, "replay": { "<graph>": { "requires": ["configurable.<key>"] } } }',
			"  without it: nothing installed; served by langgraph.json's dev command (npx @langchain/langgraph-cli dev for JS; uv run, the project's .venv, or langgraph for Python); langgraph.json's env file copied when present",
		].join("\n"),
		flags: { worktree: "text", why: "text", for: "text", all: "switch" },
		subcommands: ["list", "pin", "add", "stop", "rm"],
		answeredBy: "version",
	},
	{
		verb: "replay",
		exits: [EXIT.done, EXIT.failed, EXIT.refused],
		usage: [
			"gbench replay <case> --version <v> [--through <node>] [--dry]   one scratch sample: the case's recorded node input replayed on the version's own server, every call recorded, priced and printed (node-replay#D9)",
			"  --through <node>   run on through that later top-level node",
			"  --dry   checked and estimated, nothing sent",
			"  --for <s>   how long the version's server has to answer /ok (default 120)",
			"  --unpriced-ok '<their words>'   send it though its recorded calls name a model with no price (they count as $0); without it such a send is refused",
			"  at most 3 scratch samples per case and version, none of an experiment's test cases (gbench confirm alone replays them); refused before any spend when the recorded run lacks gbench.json's replay.<graph>.requires, the version's graph lacks the node, or a field of the case is not in its state (drift)",
			"gbench lab --from-runs <graph_id>[/recording:<n>] --node <node> [--call <label|*.pattern>] --tag <t>   one case per recorded input of the node; refused ones named",
			"gbench show case <name> | gbench show sample <id> [--node <n>]",
		].join("\n"),
		flags: {
			version: "text",
			through: "text",
			dry: "switch",
			for: "text",
			"unpriced-ok": "text",
		},
		answeredBy: "replay",
	},
	{
		verb: "experiment",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench experiment '<question>' --cases <tag> [--test <tag>] --why '<why>'   the draft, step 1 its cases (the bare tag, not tag:<t>); one experiment open at a time",
			"  a draft is set one step at a time, in order: 1 cases, 2 versions, 3 rubric, 4 mandate, 5 start. Set the open step (again as often as needed),",
			"  show it to the person (gbench show '@draft' --md), then --ok '<their words>' closes it with their ok as they said it; the ok on start is their yes",
			"  [exp:<n>]   which one; else the open one",
			"  1 --cases <tag> [--test <tag>]   the tuning cases by tag (gbench lab --from-runs … --tag); the test ones kept apart",
			"  2 --versions original,<v>   the pinned original and the versions compared (gbench version); default every version whose worktree is there",
			"  3 --rubric <file|-> [--why '<why>']   criteria: grader pairwise|single|programmatic, nodes read, 1-5 anchors, threshold, guardrail per node;",
			"    every fault said at once, a check's file loaded and its nodes read then. For example:",
			'    { "criteria": [ { "name": "tone", "asks": "Which reads warmer?", "nodes": ["write"] },',
			'      { "name": "facts", "asks": "Is every fact backed?", "grader": "single", "nodes": ["write"], "scale": ["none", "few", "half", "most", "all"], "threshold": { "min": 4, "share": 0.9 } },',
			'      { "name": "length", "asks": "45 to 65 words?", "grader": "programmatic", "check": "words 45-65 --node write", "guardrail": true } ] }',
			"  4 --budget <dollars> --why '<why>' | --mandate <file|->   dollars across the samples, both sides; 0: a $0 experiment, nothing paid sent",
			"  --ok '<their words>' [--step <step>]   the person's ok on the open step (or the one named), recorded in their words   --step <step>   open a closed step again; the later ones need a new ok",
			"  running: --rubric <file|-> --why '<why>'   a change you propose: nothing changes before --ok '<their words>'; --rubric keep --ok '<their words>' is their no; with --ok in the same line, they asked for it. Each comparison stays with the rubric that judged it",
			"  running: --budget <dollars> --why '<their words>'   --pause   --continue   --end   --list   every experiment",
			"  exp:<n> --reopen   an ended experiment running again, its samples, comparisons and decisions kept (one open at a time)",
		].join("\n"),
		flags: {
			cases: "text",
			test: "text",
			versions: "text",
			rubric: "text",
			mandate: "text",
			budget: "text",
			why: "text",
			ok: "text",
			step: "text",
			pause: "switch",
			continue: "switch",
			end: "switch",
			reopen: "switch",
			list: "switch",
		},
		answeredBy: "experiment",
	},
	{
		verb: "human",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench human '<question>'   you cannot go on without the person: ask them in the chat; this marks it on their page and stops every send until they answer",
			"  --answer '<their words>'   what they said, word for word: it lifts every question waiting",
		].join("\n"),
		flags: { answer: "text" },
		answeredBy: "human",
	},
	{
		verb: "note",
		exits: [EXIT.done, EXIT.refused],
		usage:
			"gbench note <sample-id> '<words>'   what you saw in one sample (exp:<n>/<case>/<version>/<k>), kept beside it",
		flags: {},
		answeredBy: "note",
	},
	{
		verb: "compare",
		exits: [EXIT.done, EXIT.failed, EXIT.refused],
		usage: [
			"gbench compare <a> <b> [--targets <criterion>[,..]] [--checks-only] [--again] [--reader <name>]   two versions of the open experiment judged on the samples its rounds replayed, per criterion of its rubric, blind: pairwise both ways round, single graders 1-5 by the anchors, programmatic checks; the first line writes the judges' files, the same line again reads their answers",
			"gbench compare <a> <a>   the self-check: position consistency (pairwise), test-retest (single); an unmeasured criterion is never failed",
			"  --targets   only these criteria   --checks-only   only the programmatic ones, no judge   --again   judged again as a new comparison, the old kept",
			"  --judge-anyway   cases from fewer threads than a verdict takes: no judge is asked, as no answer could give one, and the line says how many more to record; this asks them all the same",
			"  --reader <name>   readers/<name>.mjs in the project's bench folder: export default ({ nodes, sources }) => text, or { leftOut: '<why>' }; without one, a node whose output holds messages reads as its last AI message's text, any other as its output pretty-printed, several nodes each under ### <node>",
			'  --picks <file|->   a judge\'s answer lines, when it could not write them beside its file: {"pair","why","pick"} or {"reply","why","grade"}, each taken into the judge file holding its id; the first answer on an item stands, a line set aside is named (exit 1)',
			'  checks/<name>.mjs: export const nodes = ["n"] | "*"; export default ({ nodes, sources, arg }) => ({ pass, why }); built-ins: words <range> [--node <n>], numbers-in-sources [ignore <regex>] [--node <n>]',
			"gbench show compare:<n>[/<pair>]   verdicts per criterion with 95 % intervals and per-case paired deltas, no overall winner; one pair with every answer on it",
			'gbench compare --translations <file|->   your translations of samples not in the person\'s language, one line a sample {"sample":"exp:<n>/<case>/<version>/<k>","text":"…"}: shown to the person alone, beside both outputs of a pair, when they label calibration pairs; never to a judge',
		].join("\n"),
		flags: {
			targets: "text",
			"checks-only": "switch",
			again: "switch",
			"judge-anyway": "switch",
			reader: "text",
			translations: "text",
			picks: "text",
		},
		answeredBy: "compare",
	},
	{
		verb: "calibrate",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench calibrate   the person calibrates the LLM graders of the open experiment: the first line draws 30 pairs its comparisons judged (half where the judges split, half by lot, never the test set), blind and shuffled, for the person to label A / tie / B on the page's Calibration screen, one criterion per pass; run again: how far they are, then per criterion the agreement and Cohen's κ with its 95 % range, trusted from 0.6",
			"  labels carry to a rubric that left a criterion's words alone; one whose words changed is due again",
			"  a draw of older rules no one labelled yet is drawn again by itself; one being labelled loses only its pairs of one text on both sides",
			"gbench calibrate --again   the pairs being labelled drawn again up to their number, those labelled kept with their labels",
			"gbench calibrate --disagreements <criterion> [exp:<n>]   the pairs the person and the grader labelled otherwise, both outputs and the grader's reason: ask the person why, then propose a rubric fix",
			"gbench calibrate --verify <criterion>   after a fix: 20 fresh pairs, none labelled before, on that criterion",
			"gbench calibrate --judge-model <model>   the judges' model, recorded with the next draw: a new model, or a new judge brief in the rubric, makes every criterion due again; a criterion keeps its calibration while its question, anchors, brief, grader and nodes are unchanged",
			"gbench calibrate --skip '<their words>'   the person chooses not to calibrate: their words kept, the rubric shown not calibrated; a draw being labelled is closed; a later change asks again",
			"gbench calibrate --golden [<criterion>]   the approved golden set (gbench golden) graded blind by fresh judges, read by the experiment's reader as real samples; run again for each criterion's matched and within-one counts, each sample passing within one",
		].join("\n"),
		flags: {
			disagreements: "text",
			verify: "text",
			golden: "switch",
			"judge-model": "text",
			skip: "text",
			again: "switch",
		},
		answeredBy: "calibrate",
	},
	{
		verb: "export",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench export exp:<n> samples|calls|verdicts|labels|notes [--out <file>]   one kind of an experiment's data as JSONL, one row per item, every row carrying sample_id (exp:<n>/<case>/<version>/<k>, a reused sample its own experiment's) so a notebook joins them",
			"  written under the project's bench folder (exports/exp-<n>-<kind>.jsonl) unless --out names a file",
		].join("\n"),
		flags: { out: "text" },
		answeredBy: "export",
	},
	{
		verb: "notes",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench notes exp:<n>   the notes kept on an experiment's samples, each with its id (<sample-id>#<k>)",
			"  --group   printed for grouping into failure types, with the counts so far",
			"  --type '<name>' <note ids>   the notes filed under a failure type you propose; the person confirms it in the chat",
		].join("\n"),
		flags: { group: "switch", type: "text" },
		answeredBy: "notes",
	},
	{
		verb: "decide",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench decide <v> continue|keep|drop '<reason>'   a decision on a version of the running experiment, resting on its comparison with the original (never on your judgment alone: without one it is refused, and says what to run)",
			"  keep: on a comparison its judges answered whole; it stands only once confirmed (gbench confirm <v>), and while it waits no other version is kept; a later continue or drop on the version withdraws it",
			"  --ok '<their words>'   the person keeps a version that read worse on a criterion or breached a guardrail in any comparison on the same samples, or whose cases are missing; refused without",
			"  --why-file <file|->   read '<reason>' from a file or stdin, out of the shell's quoting",
		].join("\n"),
		flags: { why: "text", ok: "text" },
		answeredBy: "decide",
	},
	{
		verb: "verdict",
		isOldName: true,
		exits: [EXIT.done, EXIT.refused],
		usage: "gbench verdict is gbench decide now: gbench decide --help",
		flags: { why: "text" },
		answeredBy: "verdict",
	},
	{
		verb: "confirm",
		exits: [EXIT.done, EXIT.failed, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench confirm <v> [--n <k>] [--dry]   bear out a keep: fresh samples of <v> and the original on the experiment's test cases (with none, on the tuning cases, samples no comparison has read: it proves less), through its rounds (gated by the mandate, priced), compared blind on the whole rubric",
			"  --dry   the round checked and priced, nothing sent   --n <k>   samples a case and version (default 3; only the missing ones are sent)",
			"  refused before anything is sent when those cases come from fewer threads than a confirmation takes",
			"  --unpriced-ok '<their words>'   send it though the cases' recorded calls name a model with no price (they count as $0)",
			"  run again while its comparison waits for its judges; once they are in, it records confirmed (a criterion the keep rested on better again, none of them worse, every guardrail read and none breached) or not confirmed, with why; another criterion that got worse is said beside",
			"  --ok '<their words>'   the person accepts cases that cannot be replayed whole (past the time limit, not sent): what is there is read, the missing ones said",
			"  --missing --ok '<their words>'   they set its failed samples aside (an outage): sent again, the old ones kept and not counted",
			"  --again   another comparison on the test cases as they are now (more cases, more samples), the earlier one kept",
		].join("\n"),
		flags: {
			n: "text",
			dry: "switch",
			for: "text",
			again: "switch",
			missing: "switch",
			ok: "text",
			"unpriced-ok": "text",
		},
		answeredBy: "confirm",
	},
	{
		verb: "golden",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench golden <file|-> --why '<why>'   store golden samples in the sample shape: [{ id, case?, nodes: [{ node, output }], sources?, expect: { <criterion>: 1-5 }, why }]; a sample of the same id is replaced; prints the list to show the person in the chat",
			"gbench golden <sample-id> --expect '{\"<criterion>\":5}' --why '<why>'   a recorded sample (exp:<n>/<case>/<v>/<k>) as a golden one",
			"  gbench golden   the set, its state, the list again   --ok '<their words>'   the person's ok on the set as it is: a change asks for it again   --drop <id> --why '<why>'",
			"  gbench calibrate --golden [<criterion>]   the approved set graded blind by fresh judges, read by the experiment's reader as real samples; run again for each criterion's matched and within-one counts, each sample passing within one",
		].join("\n"),
		flags: { why: "text", expect: "text", ok: "text", drop: "text" },
		answeredBy: "golden",
	},
	{
		verb: "budget",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench budget <dollars> --ok '<their words>'   the project's one spending cap, in the person's words; no period, it stands until raised; 0 allowed (node-replay#D17)",
			"gbench budget   the cap, what is spent and left: experiments, scratch replays, labs, recordings",
			"  checked before every paid send: experiment rounds and confirm, scratch replay, a lab's changed send, gbench run; none set, or an estimate over what is left: refused, nothing sent",
			"  free: a lab's original-context samples and asks; an experiment's --budget stays a limit of its own inside the cap",
		].join("\n"),
		flags: { ok: "text" },
		answeredBy: "budget",
	},
	{
		verb: "projects",
		exits: [EXIT.done],
		usage:
			"gbench projects   every project home on this machine, as the index at http://localhost:4174 lists it: name, bench state, runs, size, last run, page or folder; the app data's path and size; needs no bench",
		flags: {},
	},
	{
		verb: "hub",
		exits: [EXIT.done, EXIT.refused],
		usage:
			"gbench hub stop   stop the index at http://localhost:4174 (GBENCH_PORT moves it); any verb starts it again",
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

export interface ParsedCommand {
	entry: VerbEntry;
	args: string[];
	flags: Record<string, string | boolean>;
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
	verbTable.find(
		(other) =>
			other !== entry && other.sprint === undefined && other.flags[name],
	);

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
	const corrected = guess
		? runnableLine(typedWords.with(at, `--${guess}`))
		: undefined;
	return {
		refused: `unknown option ${typed}${owner ? ` of gbench${entry.verb ? ` ${entry.verb}` : ""}: it is gbench ${owner.verb}'s` : ""}${guess ? `: did you mean --${guess}?` : ""}`,
		instead: corrected ?? `gbench ${verbPart}--help`,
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
	const line = gbenchLine(
		owner.verb,
		...(address ? [address] : []),
		`--${name}`,
		...(value ? [value] : []),
	);
	return {
		refused: `--${name} belongs to gbench ${owner.verb}: did you mean ${line}?`,
		instead: line,
	};
}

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
	// A verb of a later sprint takes whatever it is given: it answers "not yet" (grounding#D21).
	if (entry.sprint !== undefined)
		return {
			entry,
			args: rest,
			flags: { help: rest.includes("--help") || rest.includes("-h") },
		};
	const kinds = { ...entry.flags, ...FLAGS_OF_EVERY_VERB };
	const args: string[] = [];
	const flags: Record<string, string | boolean> = {};
	for (let at = 0; at < rest.length; at++) {
		const word = rest[at] ?? "";
		if (word === "-h") {
			flags.help = true;
			continue;
		}
		if (!word.startsWith("--")) {
			args.push(word);
			continue;
		}
		const name = word.slice(2);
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
		if (value === undefined || (value.startsWith("--") && value !== "-"))
			return {
				refused: `${word} needs a value`,
				instead: `gbench ${verb ? `${verb} ` : ""}--help`,
			};
		flags[name] = value;
		at++;
	}
	const subcommand = args[0];
	if (
		entry.subcommands &&
		subcommand !== undefined &&
		!entry.subcommands.includes(subcommand) &&
		!flags.help
	)
		return {
			refused: `${verb} takes ${entry.subcommands.join(", ")}: not ${subcommand}`,
			instead: gbenchLine(verb, "--help"),
		};
	return { entry, args, flags };
}

/** One line per verb (trace#1264): its usage's first line; `<verb> --help` has the rest. */
export function usageText(): string {
	return [
		"usage: gbench <verb> …   (gbench <verb> --help for its forms and flags; gbench show --help for addresses)",
		...verbTable
			.filter((entry) => !entry.isOldName)
			.map(
				(entry) =>
					`  ${entry.usage.split("\n")[0]}${entry.sprint ? `   (sprint ${entry.sprint})` : ""}`,
			),
		"  every verb takes --json [--pretty] and --help; --json is compact unless --pretty or a terminal",
		"  gbench --version   the bench's version",
		"environment: GBENCH_ANTHROPIC_API_KEY  the key resend sends with, from the shell that runs it, never a file · GBENCH_HOME  the bench's home, default ~/.graph-bench · GBENCH_PORT  the index's port, default 4174 · GBENCH_ASCII=1  the marks (· Δ − –) as ASCII, for a shell that reads a pipe in a codepage",
		`exit codes: ${exitWords(Object.values(EXIT))}`,
	].join("\n");
}

/** A verb's `--help`: its usage and the exit codes it gives (fixes#D6); show's also the address forms. */
export function verbHelpText(entry: VerbEntry): string {
	return `${entry.usage}${entry.verb === "show" ? `\n${ADDRESS_FORMS}` : ""}\nexit codes: ${exitWords(entry.exits)}`;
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
