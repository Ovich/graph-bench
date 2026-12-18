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

/** The address forms every verb reads (D14, call-labs#D15, experiments#D34), in `gbench --help` (fixes#D6). */
const ADDRESS_FORMS = [
	"addresses:",
	"  <graph_id>   a graph            <graph_id>/<run>   a run: r<n>, its label, or @last",
	"  <graph_id>/thread:<id>   a thread            <graph_id>/<run>/<call>[:<block>]   a model call (0001…), one block",
	"  '@interrupted'   threads waiting on a resume",
	"  lab:<name>   a lab            v:<variant>[/t:<n>[/ask:<k>]]   a variant, a try, an ask",
	"  '@exp' | exp:<n>   the open experiment, or one by number            compare:<n>[/<pair>]   a comparison, one pair",
	"  quote what starts with @ ('@exp', '@example'): PowerShell reads a bare @ as a splat",
].join("\n");

/** D15's rules, in run's and resume's --help (v1-F3). */
const JSON_RULES = [
	"  JSON in a shell: give it from a file (--input-file <path>, --value-file <path>) or stdin (-); @<file> is accepted too.",
	"  inline JSON that does not parse is refused, exit 2, with the file form as a hint.",
	'  --value text that is not JSON is taken as a JSON string: --value yes is "yes".',
].join("\n");

const DECISION_FLAGS: Record<string, FlagKind> = {
	on: "text",
	agreed: "text",
	by: "text",
	// biome-ignore lint/suspicious/noThenProperty: the flag's name, `--then`; a text, never called.
	then: "text",
	"why-file": "text",
};

const verbTable: VerbEntry[] = [
	{
		verb: "",
		exits: [EXIT.done, EXIT.failed, EXIT.serverUnreachable],
		usage:
			"gbench [<url>] [--stop] [--version|-v]    start or join this folder's instance; print the page's address (http://localhost:<port>/); attach <url>, brief; --version prints gbench's version",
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
				"  --no-exp   while an experiment is open, leave this run out of its spend (a bench run counts there by default)",
				"  --config-file <path|->   the run's configurable (a JSON object), sent as its config and recorded; '@last' reuses the last run's",
				"  --node <node> --input-file <node input>   run that one node alone on the input you give it, stop after it",
				"    [--state-file <values>]   the thread's values first, written as a node after which nothing runs",
				"    [--continue]   run on from the node to the graph's end",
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
			"no-exp": "switch",
			node: "text",
			"state-file": "text",
			continue: "switch",
			case: "text",
			"config-file": "text",
		},
		answeredBy: "run",
	},
	{
		verb: "wait",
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
			"gbench wait '@exp' [--for 90]   wait for the human: 0 once nothing waits on them, 7 still waiting",
		].join("\n"),
		flags: { for: "text" },
		answeredBy: "wait",
	},
	{
		verb: "resume",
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
			"  --no-exp   while an experiment is open, leave this run out of its spend (a bench run counts there by default)\n" +
			"  --config-file <path|->   the run's configurable (a JSON object); without it, the thread's newest run's\n" +
			JSON_RULES,
		flags: {
			value: "text",
			"value-file": "text",
			"no-exp": "switch",
			"config-file": "text",
		},
		answeredBy: "resume",
	},
	{
		verb: "show",
		exits: [EXIT.done, EXIT.failed, EXIT.refused, EXIT.serverUnreachable],
		usage: [
			"gbench show <address>      read a graph, a run or '@interrupted'",
			"  <graph_id> [--input-example | --read schema]   its server, nodes and edges, runs; a first input, or a skeleton to fill; its whole input schema",
			"  <graph_id>/<run> [--checkpoints] [--read <path,…>]   a run's nodes per namespace, its interrupt or error; its checkpoints; values at paths",
			"  '@interrupted'   the threads waiting on a resume",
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
			"  v7 [--diff original|parent|v6]   version 7 of the open experiment, or of the last one, as the page opens it: head, decision, peers, compared, its diff against the version it was compared with (or the one named), its cases",
			"  v7/<case>   that case's samples; v7 with another flag of v:<variant> reads its newest request",
			"  baseline   the baseline as the page shows it: why, path, challengers, weakest",
			"  v:<variant>/t:<n>[/ask:<k>]   a try's reply, usage and timing; an ask",
			"  tag:<t> [--max <tokens>] [--out <file>]   every sample of each tagged lab's current variant: text and tool calls; --out writes them all to a file, {tag, labs: [{variant, lab, tries: [{round, n, status, cost, error, content}]}]}, not under data as --json has it. An earlier variant is read by v:",
			"  v:<variant> --brief [--by <peer>]   what changed and why, its replies beside its parent's; a peer reads --by its name",
			"  v:<variant> --answers [--with v:<other>] [--max <tokens>]   each try's answer whole, identical ones grouped; two variants try by try",
			"  v:<variant> --blind [--with v:<other>]   for a judge: the replies of one or two versions, as many of each, mixed under neutral ids, beside what good means; nothing names a version",
			"  --group '<regex>'   with --answers: group samples by the regex's first capture, else its whole match; no match is (none)",
			"    e.g. --group 'years: (\\d+)'  ->  19 ×7  t:1 t:2 …  ·  15 ×3  t:4 …",
			"  '@exp' | exp:<n> [--by <peer>]   an experiment as the page shows it: counts, baseline, what waits for the human, the comparisons and the versions a line each, mandate, the human's words",
			"  '@draft' [--md]   the draft experiment, each part's current state, the rubric whole, what is missing; --md, plain markdown to paste in the chat",
			"    --rounds   every round, and the decisions on them   --rubrics   the rubrics' history, whose and why, its criteria and checks, and what each judged   --all   the checks of each case",
			"  compare:<n>[/<pair>]   a comparison as the page's pane: verdict, decision, peers, diff, both grades by criterion, checks, how sure, then its pairs, the lost ones first; one pair whole, the human's pick beside the judge's",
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
			version: "text",
			out: "text",
			find: "text",
			diff: "switch",
			rounds: "switch",
			rubrics: "switch",
			md: "switch",
			varies: "switch",
			count: "text",
			brief: "switch",
			answers: "switch",
			blind: "switch",
			with: "text",
			group: "text",
			by: "text",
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
		},
		answeredBy: "show",
	},
	{
		verb: "lab",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench lab <graph_id>/<run>/<call> --as <name>   a call lab: the call's request written as files, one per block",
			"  --from-runs <graph_id>[/recording:<n>] | recording:<n> | '*' --call <node|label|n> --tag <t>   one lab a matching recorded call (app-captured runs too; a label matches its nested nodes, `a.b` = `a › b`): an experiment's cases; a call's lab already open is kept",
			"  v:<variant> --as <name>   a lab from a variant's files",
			"  --new <name> [--from <graph_id>/<run>/<call>]   a lab written by hand, the call's model and max_tokens",
			"  --from-request <file|-> --as <name>   a lab from a Messages request body captured elsewhere (e.g. your app's own call); into a lab that exists, its next variant",
			"  --from-request <folder> | <file> <file> … --tag <t>   many at once: each file a lab named after it or, where that lab exists, its next variant",
			"  --why '<words>'   with --from-request: the version these requests are, the change itself in at most 60 characters   --from v12|original   what they were written from, else each lab's newest",
			"  --tag <t>[,<t>]   on any lab line: tag the lab, for resend --tag and rates --tag",
			"  --case <name>   on any lab line: the case it is, for compare, when each version has labs of its own; else a lab is its own case",
		].join("\n"),
		flags: {
			as: "text",
			new: "text",
			from: "text",
			"from-request": "text",
			"from-runs": "text",
			node: "text",
			call: "text",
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
			"gbench resend --tag <t> [--n <1-20>] [--why '…']   a new round on each tagged lab's current variant, as stored: side by side, gated and priced once",
			"  --missing   bring each lab to --n samples in all instead, nothing sent twice; run it again on exit 3 only. It finishes, it never draws again: for fresh samples, send without it first",
			"  --version v12|original   each lab's request of that version of the open experiment, not its current one: with --tag, of the tagged labs, a lab without it named and left out; alone, of every lab that has it",
			"  --dry   on a tag too: what would be sent, what it may cost, or why it would be refused",
			"gbench resend v:<variant>/t:<n> --ask '<question>'   ask the try why",
			"  without an experiment: the original context's 3 free samples and asks; every other send is a round of an agreed one",
		].join("\n"),
		flags: {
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
			version: "text",
		},
		answeredBy: "resend",
	},
	{
		verb: "experiment",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			`gbench experiment "<question>" --cases tag:<tag> [--test tag:<tag>] --why '<why>'   the draft, created with step 1, its cases`,
			"  a draft is set one step at a time, in order: 1 cases, 2 rubric, 3 mandate, 4 start. Set the open step (again as often as needed),",
			"  ask the person to look at it on the page, then record their answer: --ok '<their words>' closes it and opens the next; the ok on start is the yes",
			"  [exp:<n>]   which one, only when a draft and a running one both fit the flag; else the draft, or the running one",
			"  1 --cases tag:<tag> [--test tag:<tag>] [--source '<where>'] --why '<why>'   the cases by tag, their labs recorded first (outside the experiment); the baseline is their current requests",
			"  2 --rubric <file|-> --why '<why>'   judged criteria (at most 5), checks (any number: a script the bench runs, or yours), the judge brief; running: a change you propose",
			'  3 --mandate <file|->   { "budget": <dollars>, "involve": "<mode>", "why": "<why>" } (and read, peers, self_check)',
			"  --ok '<their words>'   the person's ok on the open step   --step cases|rubric|mandate   open a closed step again; the later ones keep their content, need a new ok",
			"  --replies <reader>   --sources <folder>   what every compare of it reads, kept: no flag on compare after; a compare's flag overrides",
			"  after the yes: the baseline drawn (the cases' current requests), then the self-check (compare baseline baseline); no version before it holds",
			"  --baseline v12|v:<variant>   running only: what the next versions are compared with",
			"  --version v12 --targets '<criterion>,<criterion>'   running: what the version was made to improve, of the rubric's criteria; they lead its evidence line, and a keep is confirmed on them",
			"  --rubric <file|-> --agreed '<their words>'   running: the rubric changed as the person asked; --rubric keep --agreed is their no; --agreed alone, their yes to a rubric proposed",
			"  --price <model>=<input>/<output>   a model's price in dollars a million tokens, when a send is refused for lack of one; kept for this project",
			"  --flag out-of-mandate|against-good --why '<why>'   a step out of the mandate, a result against what good means",
			"  --continue   lift the person's pause   --list   every experiment   --end   close it with its summary (a draft too)",
			"  exp:<n> --reopen   an ended one running again, rubric, mandate, cases and keeps as they were, its budget too; one at a time",
		].join("\n"),
		flags: {
			// gone: refused, one step at a time
			setup: "text",
			mandate: "text",
			ok: "text",
			step: "text",
			price: "text",
			rubric: "text",
			agreed: "text",
			asked: "text",
			answer: "text",
			flag: "text",
			why: "text",
			baseline: "text",
			targets: "text",
			version: "text",
			// its name before 2026-12-15
			against: "text",
			cases: "text",
			test: "text",
			source: "text",
			budget: "text",
			involve: "text",
			replies: "text",
			sources: "text",
			continue: "switch",
			list: "switch",
			end: "switch",
			reopen: "switch",
		},
		answeredBy: "experiment",
	},
	{
		verb: "compare",
		exits: [EXIT.done, EXIT.refused, EXIT.stillRunning],
		usage: [
			"gbench compare <a> [<b>]   two versions judged blind on the cases both answered, by the rubric; without <b>, against the baseline; <a> <a>, a self-check of the judge",
			"  a version is typed by its number, v12, by any of its requests, v:<variant>, or original",
			"  it writes judges' files and says how to start the judges, one fresh subagent a file; the same line again reads their picks and gives the verdict (exit 3: judges are still out)",
			"  --pairs <1-10>   pairs of samples a case, default 3; 1 is a pilot: one judge, a direction and no verdict, enough for continue or drop; so is any where most cases have one sample",
			"  --again   the same samples by a rubric that changed since, nothing sent; without a version, the last whole comparison judged under an older rubric whose version has no decision since the rubric in force, a kept baseline among them, never two whose comparison is still with its judges (finish that first); none, the list",
			"  --fresh   another comparison of the two, on fresh samples, which none of theirs and no keep has read: draw them first; a kept version against the original so is what confirms the keep",
			"  --replies <reader>   how the judges read a reply, given once: <reader>.mjs in the readers folder every draft prints (readers: <path>), export default ({ reply, case }) => text, reply a string: the answer as gbench reads it, a JSON answer pretty-printed, or { leftOut: '<why>' } for one no reader sees; every later compare of the experiment reads by it, fresh samples too",
			'  --replies <file>   the same as lines, one a sample: {"reply":"v:<variant>/t:<n>","text":"…"} or "leftOut":"<why>"; given again each compare, its lines covering the samples drawn; the file\'s name is the rule\'s, and the same samples by another rule are a pilot',
			"  --sources <folder>   <case>.txt, the facts a judge needs and the requests do not share; the first given is kept by the experiment, as a reader is",
			"  --checks-only   the rubric's scripts on the samples it would draw, with --replies and --sources as given: each side's pass rate and failing examples; no judge, nothing recorded",
			"  --out <folder>   where the judges' files go, default the bench's own folder for judges",
			"  --translations <file|->   of the replies a comparison read, lines as for --replies: shown to the person alone, beside both replies of a pair, when they label calibration pairs",
			"  --picks <file|->   the lines of judges that could not write their own",
			"  --json: numbers.consistency and selfCheck (the newest self-check)",
			"gbench compare <a> <b> --import <file|->   picks judged outside the bench, a finished comparison of its own: it never confirms a keep nor carries one alone",
			'  a line each: {"a":"v:<variant>/t:<n>","b":"v:<variant>/t:<n>","first":"a","criteria":{"clear":"a","fits the posting":"tie"},"why":"1: dates kept; 2: one lost","judge":"sonnet-judge-v5","blind":true}',
			'  "a" a sample of <a>, "b" of <b>; "criteria": {"<criterion>": a|b|tie} for each criterion judged; "first" a|b, the one shown first, optional; "grades": {"a":{"<criterion>":7},"b":{…}} optional',
			"  two lines for one pair in both orders give the judge's consistency and position bias; the same file twice is refused",
		].join("\n"),
		flags: {
			pairs: "text",
			fresh: "switch",
			again: "switch",
			replies: "text",
			translations: "text",
			sources: "text",
			"checks-only": "switch",
			out: "text",
			picks: "text",
			import: "text",
		},
		answeredBy: "compare",
	},
	{
		verb: "confirm",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench confirm v12 [--samples 5]   confirm a keep: new samples of it and of what it was kept over, on every case (tuning set and test set), then one blind comparison under the rubric and guardrails in force; it records, decides nothing",
			"  missing samples: it gives the resend lines and their price, then run it again; an ended experiment that kept it reopens",
			"  --samples <1-20>   a case, each side; else the mandate's (confirm.samples), else 5",
			"  run again while its comparison is with the judges, or after: that comparison's result, nothing drawn",
			"  --again   new samples and another comparison, though one was made",
		].join("\n"),
		flags: { samples: "text", again: "switch" },
		answeredBy: "confirm",
	},
	{
		verb: "calibrate",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench calibrate   after the self-check: the person labels 30 baseline pairs on the page, A / tie / B per criterion, blind; run again for how far they are, then each criterion's agreement and Cohen's κ (trusted from 0.6)",
			"  a criterion keeps its calibration while its question, anchors, brief and grader are unchanged; a changed one is due again, a judge-model or judge-brief change makes all due; labels never reach a judge",
			"  --disagreements <criterion> [exp:<n>] [--rubric <n>]   the pairs labelled otherwise on a criterion, and the page's link to show the person: ask them why in the chat, then propose a rubric fix; --rubric reads an older rubric's labels",
			"  --verify <criterion>   after a rubric fix: 20 fresh pairs on that criterion, none labelled before",
			"  --skip '<their words>'   the person chose not to calibrate: recorded, the rubric shows not calibrated",
			"  --judge-model <name>   the judges' model, given with the draw: another one later asks for it again",
			"  --golden [<criterion>]   the approved golden set (gbench golden) graded blind by fresh judges, shaped as real samples, 3 a sample (1 from 10 samples); run again for each criterion's matched and within-one counts",
			"  --golden --misses <criterion>   the samples its judges graded otherwise or split on, with their whys",
		].join("\n"),
		flags: {
			golden: "switch",
			misses: "text",
			skip: "text",
			verify: "text",
			disagreements: "text",
			rubric: "text",
			"judge-model": "text",
		},
		answeredBy: "calibrate",
	},
	{
		verb: "golden",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench golden <file> --why '<why>'   store golden samples: replies with the grade each earns on a criterion, [{ id, title?, text (or reply, read by the experiment's reader), case? or heading?, sources?, expect: { <criterion>: <grade> }, why }]; a sample of the same id is replaced; prints the list to show the person in the chat",
			"  gbench golden   the set, its state, the list again",
			"  --ok '<their words>'   the person's ok on the set as it is: a change asks for it again; only an approved set is graded (calibrate --golden)",
			"  --drop <id> --why '<why>'   take a sample out",
			"  a sample is never a rubric example: its judges would have seen it",
		].join("\n"),
		flags: { ok: "text", drop: "text", why: "text" },
		answeredBy: "golden",
	},
	{
		verb: "decide",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench decide v12|v:<variant> continue|keep|drop '<reason>'   decide on a version of the open experiment: every case sent with the same why",
			"  it rests on someone else's judgment, never yours alone: a comparison, a pilot, a peer, a check or the human; a keep on a full comparison, a check or the human. Without one it is refused, and says what to run. A keep is unconfirmed until fresh samples bear it out; before that no other is kept, but on the human's word",
			"  --on comparison|peer|check:<name>|human   which of them, when there are several; the strongest otherwise",
			"  --then '<next move>'   what you would do next",
			"  --agreed '<their words>'   the human's yes: a keep holds only with it, every decision under together; with another kind it is their own decision, beside yours",
			"  --by <peer>   a peer's opinion, its name in the mandate; it sees the others' once filed",
			"  --why-file <file|->   read '<reason>' from a file or stdin, out of the shell's quoting",
		].join("\n"),
		flags: DECISION_FLAGS,
		answeredBy: "decide",
	},
	{
		verb: "human",
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: [
			"gbench human '<question>' [v12]   you cannot go on without the human: ask them in the chat; this marks it on their page and stops every send until they answer. A question on the experiment; with v12, on that version",
			"  --answer '<their words>'   what they said, word for word, asked or not: it lifts your question; with '<question>' before it, both at once, and it lifts every due stop but a proposal under together: that takes gbench decide --agreed",
		].join("\n"),
		flags: { answer: "text" },
		answeredBy: "human",
	},
	{
		// the old name of `decide`, `next` for continue
		verb: "verdict",
		isOldName: true,
		exits: [EXIT.done, EXIT.refused, EXIT.waitingOnHuman],
		usage: "gbench verdict is gbench decide now: gbench decide --help",
		flags: DECISION_FLAGS,
		answeredBy: "verdict",
	},
	{
		verb: "purge",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench purge [<graph_id>|<graph_id>/<run>|<graph_id>/thread:<id>] [--all]   delete the model calls the capture hook recorded, and say what was removed",
			"  <graph_id>   only that graph's captured calls",
			"  <graph_id>/<run>   only that run's (`r4`, a label, `@last`); <graph_id>/thread:<id> every run of that thread's; the capture files are rewritten without them",
			"  --all   every record of this folder (runs, calls, labs, experiments, captured calls); the attached servers stay; takes no target",
			"gbench purge --older-than <n>m|h|d|w   the recordings older than that (`1d`, `36h`, `1w`): their runs, calls, states, captured calls, the labs made from them and their experiments, whole; the open recording stays; the files go first, best-effort, then the rows; takes no target and no --all",
		].join("\n"),
		flags: { all: "switch", "older-than": "text" },
		answeredBy: "purge",
	},
	{
		verb: "record",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench record [on|off|<n>]   the project's recording switch, the page's Record button: on keeps every run started from now, off keeps nothing new",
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
		exits: [EXIT.done, EXIT.failed, EXIT.refused],
		usage: [
			"gbench grade <graph_id>/<run> | <graph_id>/<run>/<call> | v:<variant>/t:<n>  pass|fail --why '<one line>' --by <grader>   attach a grade; the bench stores it, never grades",
			"  r-<id>  pass|fail   a reply of show --blind: the grade lands on its try, the answer never says which",
			"  --check <name>   the rubric's check it marks; without it, an overall grade",
			"  --source <file@commit>   the grader that gave it",
			'gbench grade - | \'@<file>\'   many, one JSON line each: {"target","grade","why","by","source"?,"check"?}; a bad line is named, the others kept (exit 1); --by, --source and --check fill the lines without',
			"  a regrade by the same grader on the same target is the one shown; the earlier stays in history",
		].join("\n"),
		flags: { why: "text", by: "text", source: "text", check: "text" },
		answeredBy: "grade",
	},
	{
		verb: "rates",
		exits: [EXIT.done, EXIT.failed, EXIT.refused],
		usage: [
			"gbench rates <graph_id> [--by <grader>] [--case <c>] [--version <A>[,<B>]]   counts only, per node: n pass / m graded / k calls reached (in r runs)",
			"  call grades count per call; run grades per run; --version takes a commit prefix, two at most",
			"gbench rates --tag <t> [--by <grader>] [--bar <0-1>]   per tagged lab: pass / graded / samples of its current variant; exit 1 when a row is under the bar, not graded or not sent",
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
			'gbench find "<text>" [--in <recording> | <graph_id>/<run>]   the calls whose answer holds the text, else whose request does; the newest recording by default',
		].join("\n"),
		flags: { in: "text" },
		answeredBy: "find",
	},
	{
		verb: "version",
		exits: [EXIT.done, EXIT.refused],
		usage: [
			"gbench version [list]   the versions: the pinned original, then each added, its commit, its files against the original, served or stopped",
			"gbench version pin <ref>   the original: any git ref or commit, in a detached worktree gbench makes; served (node-replay#D2)",
			"gbench version add <name> --worktree <path> [--why '<what it changes>']   a version from a worktree; installed once per lockfile, gbench.json's copy files put in, served on a free port",
			"  --for <s>   how long its server has to answer /ok (default 120)",
			"gbench version stop <name> | --all   its server ended, its port free, the copied files deleted",
			'  gbench.json at the repository root: { "versions": { "install": "<cmd>", "serve": "<cmd with {port}>", "copy": ["<path>", …] } }',
		].join("\n"),
		flags: { worktree: "text", why: "text", for: "text", all: "switch" },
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
			"  at most 3 scratch samples per case and version; refused before any spend when the recorded run lacks gbench.json's replay.<graph>.requires, the version's graph lacks the node, or a field of the case is not in its state (drift)",
			"gbench lab --from-runs <graph_id> --node <node> [--call <label|*.pattern>] --tag <t>   one case per recorded input of the node; refused ones named",
			"gbench show case <name> | gbench show sample <id> [--node <n>]",
		].join("\n"),
		flags: { version: "text", through: "text", dry: "switch", for: "text" },
		answeredBy: "replay",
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

/** An option typo (fixes#D9): did-you-mean, and the command as typed with the option corrected as its `next:`. */
function unknownFlag(
	entry: VerbEntry,
	typedWords: string[],
	at: number,
): CommandRefusal {
	const typed = typedWords[at] ?? "";
	const known = Object.keys({ ...entry.flags, ...FLAGS_OF_EVERY_VERB });
	const guess = closestName(typed.replace(/^-+/, ""), known);
	const verbPart = entry.verb ? `${entry.verb} ` : "";
	const corrected = guess
		? runnableLine(typedWords.with(at, `--${guess}`))
		: undefined;
	return {
		refused: `unknown option ${typed}${guess ? `: did you mean --${guess}?` : ""}`,
		instead: corrected ?? `gbench ${verbPart}--help`,
	};
}

/** A flag that belongs to another verb (v3-F8: `run … --for 5` is `wait`'s): did-you-mean that verb, on the same target. */
function flagOfAnotherVerb(
	entry: VerbEntry,
	name: string,
	after: string[],
	positionals: string[],
): CommandRefusal | undefined {
	const owner = verbTable.find(
		(other) =>
			other !== entry && other.sprint === undefined && other.flags[name],
	);
	if (!owner) return undefined;
	const target = positionals[0];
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
