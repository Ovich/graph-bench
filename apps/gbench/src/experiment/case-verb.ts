// `gbench case`: the experiment's list, with the run that fills each case and the threads no case names yet; with a name
// and a run, that run fills that case (runs-page, Cases are named). Nothing is sent. It works while a line is at work: of the
// file only its list is taken, never its questions.
import { existsSync, readFileSync } from "node:fs";
import {
	EXIT,
	idSaidOf,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { earlierRunsLeftOut } from "../cases";
import { gbenchLine, pathFromCaller } from "../lib/command-lines";
import { localTimeOfDayText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { CaseRecord, ExperimentRecord, Records } from "../records";
import {
	type CaseToFill,
	caseLine,
	casesKept,
	filledBeforeLines,
	type RunNamed,
	runAddressOf,
	runInFile,
	runsNamed,
	runsOfList,
} from "./case-naming";
import { casesThere, LIST_LINE, listText } from "./cases-listed";
import { readExperimentFile } from "./experiment-file";
import { experimentAddress, stepText } from "./experiment-state";
import { isSameExperiment } from "./file-taken";
import {
	saidTo,
	type ThreadThere,
	threadsFree,
	threadsOfGraph,
} from "./threads-free";
import { beforeFirstVersion } from "./your-turn";

/** Threads told in the answer, and in `--json`. */
const THREADS_SAID = 20;
const THREADS_GIVEN = 200;
/** Runs told of one thread in the answer, the newest of them; `--json` has them all. */
const RUNS_SAID = 8;

export async function caseVerb(
	context: VerbContext<Records>,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const { records } = context;
	const held = records.experiments.current();
	if (!held)
		return refused(
			context,
			"case",
			"there is no experiment yet: its file lists the cases",
			["gbench start --help"],
		);
	const named = runsTyped(request.args);
	if (!named)
		return refused(
			context,
			"case",
			`gbench case <name> <graph>/<run>, or several at once: gbench case <name>=<graph>/<run> <name>=<graph>/<run>`,
			["gbench case"],
		);
	// a run that has just ended is read from the hook's files before it is looked for
	Calls.captured.readNow(records, { folder: records.project.captureFolder });
	const listed = listTaken(context, held);
	if ("refused" in listed)
		return named.length
			? refused(context, "case", listed.refused, listed.next)
			: // a file at fault hides nothing of what is recorded
				listAnswer(
					context,
					held,
					[listed.refused, "its list as it was last read:"],
					listed.next.filter((line) => line !== LIST_LINE),
				);
	const { experiment, notes } = listed;
	if (!named.length) return listAnswer(context, experiment, notes);
	return filledAnswer(context, experiment, named, notes);
}

/** `refund-refused orders/r41`, or `refund-refused=orders/r41 …`; none where a word is neither. */
function runsTyped(words: readonly string[]): RunNamed[] | undefined {
	const [name = "", run = ""] = words;
	if (words.length === 2 && !words.some((word) => word.includes("=")))
		return [{ name, run }];
	const named = words.map((word) => {
		const [, left, right] = /^([^=]+)=([^=]+)$/.exec(word) ?? [];
		return left && right ? { name: left, run: right } : undefined;
	});
	return named.every((each) => each !== undefined) ? named : undefined;
}

/** The experiment with its list as the file has it now, and what of the file is left as it was. */
function listTaken(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
):
	| { experiment: ExperimentRecord; notes: string[] }
	| { refused: string; next: string[] } {
	const { records, folder } = context;
	const { n, setup } = experiment;
	const { path } = setup.file;
	if (!existsSync(path))
		return {
			experiment,
			notes: [`${path} is gone: its list as it was last read`],
		};
	const typed = pathFromCaller(context, path);
	const { file, faults } = readExperimentFile(readFileSync(path, "utf8"));
	const ofCases = faults.filter(({ why }) => why.startsWith("cases"));
	if (!file || ofCases.length)
		return {
			refused: [
				`${typed} can't be read:`,
				...(ofCases.length ? ofCases : faults).map(
					({ line, why }) => `  line ${line}: ${why}`,
				),
			].join("\n"),
			next: ["gbench start --help"],
		};
	if (!isSameExperiment(folder, setup, file))
		return {
			refused: `${typed} asks for another experiment than ${experimentAddress(n)} now: start it first`,
			next: [gbenchLine("start", typed)],
		};
	// their order counts too: it is the one a count takes them in
	if (JSON.stringify(file.cases) === JSON.stringify(setup.file.read.cases))
		return { experiment, notes: [] };
	const read = { ...setup.file.read, cases: file.cases };
	const { fills, faults: ofRuns } = runsOfList(context, read);
	if (ofRuns.length)
		return {
			refused: ofRuns.map(({ name, why }) => `${name}: ${why}`).join("\n"),
			next: ["gbench case"],
		};
	casesKept(records, fills);
	records.experiments.setup(n, { ...setup, file: { path, read } });
	return {
		experiment: records.experiments.get(n) as ExperimentRecord,
		notes: [],
	};
}

const threadSaid = (thread: string, among: readonly ThreadThere[]): string =>
	idSaidOf(
		thread,
		among.map((other) => other.thread),
	);

/** `run 3 of 4 of thread a1b2c3d4, 24 Dec 18:02`: where a case was taken. */
function placeText(
	threads: readonly ThreadThere[],
	{ sourceRun, startedAt }: Pick<CaseRecord, "sourceRun" | "startedAt">,
): string {
	const its = threads.find(({ runs }) =>
		runs.some(({ run }) => run === sourceRun),
	);
	const at = localTimeOfDayText(startedAt);
	if (!its || its.thread === sourceRun) return at;
	const place = its.runs.findIndex(({ run }) => run === sourceRun) + 1;
	return `run ${place} of ${its.runs.length} of thread ${threadSaid(its.thread, threads)}, ${at}`;
}

function filledAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	named: readonly RunNamed[],
	notes: readonly string[],
): VerbAnswer {
	const { records } = context;
	const { n, setup } = experiment;
	const { read } = setup.file;
	const inFile = named.flatMap(({ name, run }) => {
		const why = runInFile(read.cases[name] ?? {}, run);
		return why ? [{ name, why }] : [];
	});
	const filling = runsNamed(context, read, named);
	const faults = [...inFile, ...filling.faults];
	if (faults.length)
		return refused(
			context,
			"case",
			[
				...(named.length > 1 ? ["none is taken:"] : []),
				...faults.map(({ name, why }) => `${name}: ${why}`),
			].join("\n"),
			["gbench case"],
		);
	const replaced = new Map(
		filling.fills.flatMap(({ made: { graph, name, sourceRun } }) => {
			const [held] = records.cases.ofGraph(graph, name);
			return held && held.sourceRun !== sourceRun
				? [[name, runAddressOf(held)] as const]
				: [];
		}),
	);
	casesKept(records, filling.fills);
	const threads = threadsOfGraph(records, read.workOn.graph);
	const timesOf = new Map(
		filling.fills.map(({ made, times }: CaseToFill) => [made.name, times]),
	);
	const cases = named.flatMap(({ name }) => records.cases.get(n, name) ?? []);
	const there = casesThere(records, experiment);
	return {
		...answerOf(
			context,
			"case",
			[
				...notes,
				...cases.flatMap((found) => {
					const times = timesOf.get(found.name);
					const instead = replaced.get(found.name);
					return [
						`${found.name}: ${runAddressOf(found)}, ${placeText(threads, found)}${timesOf.has(found.name) ? "" : "; it had it already"}${instead ? `; instead of ${instead}` : ""}`,
						...(times
							? [
									`  ${found.node} called a model ${times} times in it: the last one is the case`,
								]
							: []),
					];
				}),
				...earlierRunsLeftOut(records, cases).map((each) => `  ${each}`),
				`${experimentAddress(n)}: ${listText(there)}`,
				...(there.left.length ? [] : bothReplayedSaid(experiment)),
			].join("\n"),
			[there.left.length ? "gbench case" : onceFilledLine(context, experiment)],
			EXIT.done,
			{ experiment: n, cases: casesGiven(records, experiment, threads) },
		),
		...(filling.fills.length ? { acted: true as const } : {}),
	};
}

/** What follows a list with no empty case, whichever line says it. */
const onceFilledLine = (
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
): string => {
	const newest = newestOf(experiment);
	return newest
		? allCasesLine(experiment, newest)
		: beforeFirstVersion(context, experiment).line;
};

const newestOf = ({ setup }: ExperimentRecord): string | undefined =>
	setup.versions.slice(1).at(-1);

/** The version this one is judged against, where that isn't the original. */
const againstOf = ({ setup }: ExperimentRecord, version: string) =>
	setup.asked?.[version]?.against;

/** A version tried on every case, compared with what it is compared with now. */
const allCasesLine = (
	experiment: ExperimentRecord,
	version: string,
): string => {
	const against = againstOf(experiment, version);
	return gbenchLine(
		"try",
		version,
		"--cases",
		"all",
		...(against ? ["--against", against] : []),
	);
};

/** Said over that line once a version is tried: one line brings the new cases to both sides. */
const bothReplayedSaid = (experiment: ExperimentRecord): string[] => {
	const newest = newestOf(experiment);
	if (!newest) return [];
	const against = againstOf(experiment, newest);
	return [
		against
			? `that line replays ${newest} alone, judged against ${against} on the cases both have: ${allCasesLine(experiment, against)} brings ${against} the new ones`
			: `that line replays ${newest} and the original on the cases each lacks: the original needs no line of its own`,
	];
};

/** The list for a program: each case, and what fills it. */
const casesGiven = (
	records: Records,
	{ n, setup }: ExperimentRecord,
	threads: readonly ThreadThere[],
) =>
	Object.entries(setup.file.read.cases).map(([name, { shows }]) => {
		const found = records.cases.get(n, name);
		const thread = threads.find(({ runs }) =>
			runs.some(({ run }) => run === found?.sourceRun),
		)?.thread;
		return {
			case: name,
			...(shows ? { shows } : {}),
			...(found
				? {
						run: runAddressOf(found),
						startedAt: found.startedAt,
						...(thread && thread !== found.sourceRun ? { thread } : {}),
					}
				: {}),
		};
	});

/** `a1b2c3d4…  support/r41 18:02  where is my parcel?`, a thread's other runs under it; a run that had no thread, alone. */
function threadLines(
	records: Records,
	graph: string,
	{ thread, runs }: ThreadThere,
	among: readonly ThreadThere[],
): string[] {
	const id = thread === runs[0]?.run ? "no thread" : threadSaid(thread, among);
	const before = runs.length - RUNS_SAID;
	return [
		...(before > 0 ? [`${plural(before, "run")} before these`] : []),
		...runs
			.slice(-RUNS_SAID)
			.map((each) =>
				[
					`${graph}/${each.run} ${localTimeOfDayText(each.startedAt)}${each.status === "success" ? "" : ` ${each.status}`}`,
					saidTo(records, graph, each),
				]
					.filter(Boolean)
					.join("  "),
			),
	].map((line, at) => `  ${at ? " ".repeat(id.length) : id}  ${line}`);
}

function listAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	notes: readonly string[],
	/** Where its file has to be mended before any line writes in it. */
	mending: readonly string[] = [],
): VerbAnswer {
	const { records } = context;
	const { n, setup } = experiment;
	const { workOn, cases } = setup.file.read;
	const threads = threadsOfGraph(records, workOn.graph);
	const filled = new Map(
		Object.keys(cases).flatMap((name) => {
			const found = records.cases.get(n, name);
			return found ? [[name, found] as const] : [];
		}),
	);
	const free = threadsFree(threads, filled.values());
	const widest = Math.max(0, ...Object.keys(cases).map((name) => name.length));
	const there = casesThere(records, experiment);
	const more = free.length - THREADS_SAID;
	const [firstLeft] = there.left;
	return answerOf(
		context,
		"case",
		[
			...notes,
			`${experimentAddress(n)} on ${stepText(workOn)}: ${listText(there)}`,
			...Object.entries(cases).map(([name, { shows }]) => {
				const found = filled.get(name);
				return `  ${name.padEnd(widest)}  ${
					found
						? `${runAddressOf(found)}, ${placeText(threads, found)}`
						: `no run yet${shows ? `: ${shows}` : ""}`
				}`;
			}),
			...filledBeforeLines(records, experiment).map((each) => `  ${each}`),
			free.length
				? `${plural(free.length, "thread")} of ${workOn.graph} no case names, the latest first:`
				: `no thread of ${workOn.graph} without a case`,
			...free
				.slice(0, THREADS_SAID)
				.flatMap((each) => threadLines(records, workOn.graph, each, threads)),
			...(more > 0 ? [`  and ${more} more before them`] : []),
			...(mending.length || firstLeft || experiment.ended
				? []
				: bothReplayedSaid(experiment)),
		].join("\n"),
		mending.length
			? [...mending]
			: firstLeft
				? [caseLine(firstLeft, `${workOn.graph}/<run>`)]
				: [
						experiment.ended
							? gbenchLine("show", experimentAddress(n))
							: onceFilledLine(context, experiment),
					],
		EXIT.done,
		{
			experiment: n,
			cases: casesGiven(records, experiment, threads),
			threads: free.slice(0, THREADS_GIVEN).map(({ thread, runs }) => ({
				...(thread === runs[0]?.run ? {} : { thread }),
				runs: runs.map((each) => ({
					run: `${workOn.graph}/${each.run}`,
					startedAt: each.startedAt,
					status: each.status,
					said: saidTo(records, workOn.graph, each),
				})),
			})),
		},
	);
}
