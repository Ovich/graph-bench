// What a file asks, held against the project before anything is spent: its steps and cases as they were recorded, its
// questions, the steps nobody should replay for real, the models nobody agreed to pay for, the split, and what it costs.
// Every fault at once, each at its line.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import {
	type ExperimentFile,
	SAME_BAND,
	type StepName,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import {
	type CaseRefusal,
	Cases,
	type CasesFound,
	caseSourcesOf,
	casesAsked,
	NESTED_TASKS_NOT_KEPT,
} from "../cases";
import { Compare, caseStoreView } from "../compare";
import { priceItText } from "../cost";
import { RECORD_ON_LINE } from "../lib/command-lines";
import { idsApart } from "../lib/ids-apart";
import { plural } from "../lib/plural";
import type {
	ExperimentSetup,
	Records,
	RunRow,
	SampleRecord,
	ScriptPlaces,
	TaskIoRecord,
} from "../records";
import { Replay } from "../replay";
import { VersionRefused, Versions } from "../versions";
import { type FileFault, readExperimentFile } from "./experiment-file";
import { experimentAddress, stepText } from "./experiment-state";
import type { FileLines } from "./file-lines";
import { finalStepOf, questionsOf } from "./final-step";
import { scriptPlacesOf, withPrograms } from "./question-programs";
import { FIRST_TRIED, isAgreed } from "./replays";
import {
	CONVERSATIONS_LEAST,
	type Split,
	splitAfterRecording,
	splitOf,
} from "./split";
import {
	emptyStoreRefusal,
	noCaseLines,
	storeLines,
	unservedText,
} from "./store-plan";

/** The newest runs of a graph its steps are read from, and those its recordings and threads are named from. */
const RUNS_FOR_STEPS = 50;
const RUNS_FOR_NAMES = 5_000;
const THREADS_SHOWN = 10;

export interface Plan {
	path: string;
	read: ExperimentFile;
	recorded: CasesFound;
	split: Split;
	/** What a good answer holds, by case. */
	references?: Record<string, unknown>;
	/** The commit its versions are measured from, short. */
	original: string;
	/** The experiment of each look its finish took already at the conversations held back. */
	looksTakenBy: number[];
	/** What would keep a question from any result, each in a line: the agent's to weigh. */
	facts: string[];
	/** What its versions are measured from, what the references do not do, and where a question gives nothing, each in a line. */
	told: string[];
	/** What one replay of every case worked on costs. */
	replayCost: number;
	/** How long one replay of every case worked on takes, one after another, as recorded. */
	replayMs: number;
}

export type Planned = { plan: Plan } | { refused: string; next: string[] };

export function planOf(
	records: Records,
	folder: string,
	path: string,
	/** What an experiment of this file holds already: its cases and its original stay, whatever came since. */
	held?: Pick<ExperimentSetup, "cases" | "original">,
	/** The cases a dry run chose, by run: `start` pins those, whatever the pool kept since (CLI decision 3). */
	only?: readonly string[],
	/** T141: the experiment of this file finish ended: its pin went with it, the original is the file's or HEAD now, said. */
	ended?: number,
): Planned {
	if (!existsSync(path)) return { refused: `no file ${path}`, next: [] };
	const given = readExperimentFile(readFileSync(path, "utf8"));
	const { file, lines, faults } = given;
	if (!file) return faulty(path, faults);
	const places = scriptPlacesOf(records, path);
	const read = withPrograms(file, places);
	const found = new Faults(read, lines, faults);
	const runs = records.runs.list({
		graphId: read.workOn.graph,
		limit: RUNS_FOR_STEPS,
	});
	const named = Versions.refNamed(
		folder,
		held?.original ?? read.original ?? "HEAD",
	);
	const commit = named?.commit;
	const tasksOf = (run: RunRow) => records.state.tasksOf(run);
	const isWorkOnKnown = read.workOn.step
		? stepFaults(
				found,
				{ ...read, workOn: { ...read.workOn, step: read.workOn.step } },
				runs,
				records,
				tasksOf,
			)
		: !found.atIf("work_on", unservedText(folder, read.workOn.graph));
	const broken = questionFaults(found, read, places);
	const dataVersion = commit
		? Versions.dataVersionAt(folder, commit, "the original")
		: undefined;
	const recorded = casesAsked(records, folder, read.workOn, read.cases, {
		...dataVersion,
		versionName: "the original",
		isKept: false,
		...(only ? { only } : {}),
	});
	if (held)
		recorded.cases = Cases.named(records, [
			...held.cases.tuning,
			...(held.cases.test ?? []),
		]);
	if (isWorkOnKnown) caseFaults(found, read, recorded, records, folder);
	// work_on unknown: a from that names no served graph is told beside it
	else if (!read.workOn.step)
		for (const source of caseSourcesOf(read.cases.from) ?? []) {
			const why = source.kind === "graph" && unservedText(folder, source.graph);
			if (why) found.at("cases", why, "from");
		}
	if (recorded.cases.length)
		replayFaults(found, read, recorded, records, tasksOf);
	const emptyStore = !read.workOn.step && emptyStoreRefusal(recorded, folder);
	if (emptyStore) found.at("work_on", emptyStore);
	const references = referencesOf(found, read, recorded, dirname(path));
	const tried = triedLines(
		found,
		read,
		recordedSamples(read, recorded, records, tasksOf),
		{ broken, places, ...(references ? { references } : {}) },
	);
	const original = originalLine(found, read, records, named, {
		pinned: held?.original,
		ended,
	});
	const uncommitted =
		commit && !held && !read.original ? uncommittedLines(folder, path) : [];
	const packages = packagesLines(found, folder, commit);
	if (
		!read.workOn.step &&
		isWorkOnKnown &&
		!recorded.missing.length &&
		!records.poolOf(read.workOn.graph).length
	)
		return {
			refused: [
				`no recorded case of ${read.workOn.graph}`,
				...noCaseLines(records, read.workOn.graph),
			].join("\n"),
			next: [],
		};
	if (read.workOn.step && !runs.length && found.faults.length === 1) {
		const { refused } = faulty(path, found.faults);
		const isTrying =
			read.read ||
			read.readAtFinal ||
			questionsOf(read).some(({ check }) => check);
		return {
			refused: `${refused}\n  nothing else is wrong in it${isTrying ? "; readers and checks not tried yet, as nothing is recorded" : ""}: record conversations of ${read.workOn.graph}, then the same line`,
			next: [RECORD_ON_LINE],
		};
	}
	if (found.faults.length)
		return {
			...faulty(path, found.faults),
			next: recordAgainLines(recorded.refused),
		};
	if (questionsOf(read).every(({ guardrail }) => guardrail))
		found.facts.push(
			"nothing is asked under better: a version can be worse here, or lose nothing, never better",
		);
	const split = splitOf(records, recorded.cases, read.cases.balance);
	if (!split.workedOn)
		return {
			refused: noneLeftText(recorded.cases.length, split),
			next: [RECORD_ON_LINE],
		};
	const worked = new Set(split.tuning);
	const estimates = recorded.cases
		.filter(({ name }) => worked.has(name))
		.map((each) => Replay.estimate(records, each, finalStepOf(read)));
	return {
		plan: {
			path,
			read,
			recorded,
			split,
			original: shortCommit(commit ?? ""),
			looksTakenBy: Compare.looksTakenBy(records, split.test ?? []),
			...(references ? { references } : {}),
			facts: found.facts,
			told: [
				original,
				...uncommitted,
				...packages,
				...storeLines(read, records),
				...(dataVersion?.said ? [dataVersion.said] : []),
				...(recorded.told ?? []),
				...referenceLines(read, recorded, references, places),
				...tried,
			],
			replayCost: estimates.reduce((sum, { cost }) => sum + cost, 0),
			replayMs: estimates.reduce((sum, { ms }) => sum + ms, 0),
		},
	};
}

/** No conversation to work on, and where they went. */
const noneLeftText = (cases: number, { conversations, heldBy }: Split) =>
	`${plural(cases, "case")} from ${plural(conversations, "conversation")}, all held back by ${heldBy.map((n) => `exp:${n}`).join(", ")}: none left to work on. Record new ones: ${CONVERSATIONS_LEAST} can settle a version`;

const shortCommit = (commit: string) => commit.slice(0, 7);

/**
 * What the versions are measured from: its name, commit and subject, and, when that is a version's own commit, that it is.
 * A name git does not know is a fault.
 */
function originalLine(
	found: Faults,
	{ original }: ExperimentFile,
	records: Records,
	/** The commit `pinned`, else `original`, else HEAD names, as planOf read it. */
	named: ReturnType<typeof Versions.refNamed>,
	{ pinned, ended }: { pinned: string | undefined; ended: number | undefined },
): string {
	if (!named) {
		if (pinned)
			found.at(
				"original",
				`${shortCommit(pinned)}, what it was measured from when it started, is no longer in this repository`,
			);
		else if (original) found.at("original", `no branch or commit ${original}`);
		return "the original: this folder has no commit yet";
	}
	const { commit, subject, branch } = named;
	if (ended)
		return `${experimentAddress(ended)} ended; the original is ${original ?? "HEAD"} ${shortCommit(commit)} now${original ? "" : " (set original: to choose)"}`;
	const twin = records.versions
		.list()
		.find(
			(each) => !each.original && Versions.isSameCommit(each.commit, commit),
		);
	const name = pinned
		? `pinned when it started${original ? `, from ${original}` : ""}`
		: (original ?? `this checkout's HEAD${branch ? `, branch ${branch}` : ""}`);
	return `the original: ${name} · ${shortCommit(commit)} "${subject}"${twin ? ` · this is ${twin.name}'s own commit: versions would be measured against ${twin.name}; name another with original: <branch or commit>` : ""}`;
}

/** The original is the last commit: what this folder holds beside it, the experiment's own file aside. */
function uncommittedLines(folder: string, path: string): string[] {
	const { folder: root, uncommitted } = Versions.committedIn(folder);
	const own = relative(root, path).replaceAll("\\", "/");
	const beside = uncommitted.filter((each) => each !== own);
	return beside.length
		? [
				`${Versions.uncommittedText(beside)}. The original is the last commit, without ${beside.length > 1 ? "them" : "it"}`,
			]
		: [];
}

/** What the bench's copy of a commit installs; packages nothing says how to install are a fault: no server would start. */
function packagesLines(
	found: Faults,
	folder: string,
	commit: string | undefined,
): string[] {
	if (!commit) return [];
	try {
		const { installs, lacking } = Versions.packagesOf(folder, commit);
		if (lacking) found.at("work_on", lacking);
		return installs ? [`its packages, in the bench's copy: ${installs}`] : [];
	} catch (error) {
		if (!(error instanceof VersionRefused)) throw error;
		found.at("work_on", error.message);
		return [];
	}
}

/** What the references leave out, told and never refused: the cases they do not cover, and that no check reads them. */
function referenceLines(
	read: ExperimentFile,
	{ cases }: CasesFound,
	references: Record<string, unknown> | undefined,
	places: ScriptPlaces,
): string[] {
	if (!references) return [];
	const bare = cases
		.map(({ name }) => name)
		.filter((name) => !(name in references));
	const isRead = questionsOf(read).some(
		({ check }) => check && Compare.readsReferences(places, check),
	);
	return [
		`${read.references}: ${cases.length - bare.length} of ${plural(cases.length, "case")} covered${bare.length ? `, not ${shortList(bare)}` : ""}${isRead ? "" : "; no check here reads it"}`,
	];
}

/** Names told, a long list by its first ones and how many more. */
const NAMES_SHOWN = 20;
export const shortList = (names: readonly string[], most = NAMES_SHOWN) =>
	names.length > most
		? `${names.slice(0, most).join(", ")} and ${names.length - most} more`
		: names.join(", ");

function faulty(path: string, faults: readonly FileFault[]) {
	const byLine = [...Map.groupBy(faults, ({ line }) => line)];
	// V5-m8: the count heads the lines listed, faults sharing one said as such
	const counted =
		byLine.length === faults.length
			? plural(faults.length, "fault")
			: `${plural(faults.length, "fault")} on ${plural(byLine.length, "line")}`;
	return {
		refused: [
			`${basename(path)}: ${counted}`,
			// one line a place in the file, each of its reasons in it
			...byLine
				.sort(([one], [other]) => one - other)
				.map(
					([line, here]) =>
						`  line ${line}: ${here.map(({ why }) => why).join("; ")}`,
				),
		].join("\n"),
		// the same line again, once it is fixed
		next: [],
	};
}

/** The faults of one file, each at the line it stands on, under whoever decided it; and what is no fault, but told. */
class Faults {
	readonly facts: string[] = [];

	constructor(
		private readonly read: ExperimentFile,
		private readonly lines: FileLines,
		readonly faults: FileFault[],
	) {}

	/** A fault at a line when there is one to say; whether there was. */
	atIf(line: string, why: string | undefined): boolean {
		if (why) this.at(line, why);
		return Boolean(why);
	}

	at(line: string, why: string, ...inside: string[]): void {
		const { by } = this.read;
		const keys = [by[inside.at(-1) ?? line] ?? by[line] ?? "agent", line];
		this.faults.push({
			line: this.lines.of([...keys, ...inside]),
			why: `${[line, ...inside].join(" › ")}: ${why}`,
		});
	}
}

/** The steps the file names, held against those recorded; whether the one to improve is among them. */
function stepFaults(
	found: Faults,
	{ workOn, final }: ExperimentFile & { workOn: StepName },
	runs: readonly RunRow[],
	records: Records,
	tasksOf: (run: RunRow) => TaskIoRecord[],
): boolean {
	if (!runs.length) {
		const graphs = records.runs.graphsRecorded();
		found.at(
			"work_on",
			`no recorded run of ${workOn.graph}; ${graphs.length ? `the graphs with recorded runs: ${graphs.join(", ")}` : "nothing is recorded yet"}`,
		);
		return false;
	}
	const steps = new Set(
		runs.flatMap((run) => tasksOf(run).map((task) => task.node)),
	);
	steps.delete("__start__");
	const known = (line: string, { step, graph }: StepName) =>
		steps.has(step) ||
		found.at(
			line,
			`no step ${step} in ${graph}; its steps: ${[...steps].join(", ")}`,
		);
	if (!known("work_on", workOn)) return false;
	if (!final) return true;
	if (final.graph !== workOn.graph) {
		found.at(
			"final",
			`${stepText(final)} is in another graph than ${stepText(workOn)}: join the two in one small graph and record its conversations`,
		);
		return true;
	}
	if (
		known("final", final) &&
		final.step !== workOn.step &&
		!runs.some((run) => stepsBetween(tasksOf(run), workOn.step, final.step))
	)
		found.facts.push(
			`${final.step} never ran after ${workOn.step} in what is recorded: what is improved there may never be seen at the end`,
		);
	return true;
}

/** The steps of a run from one to a later one, both in; none when the later never ran after it. */
function stepsBetween(
	tasks: readonly TaskIoRecord[],
	from: string,
	to: string,
): string[] | undefined {
	const top = tasks.filter(
		(task) => task.namespace === "" || task.node === from,
	);
	const first = top.find((task) => task.node === from);
	const last =
		first && top.find((task) => task.node === to && task.step >= first.step);
	if (!first || !last) return undefined;
	return [
		...new Set(
			top
				.filter((task) => task.step >= first.step && task.step <= last.step)
				.map((task) => task.node),
		),
	];
}

/** What is wrong with the checks and the readers, run on nothing: those that are. */
function questionFaults(
	found: Faults,
	read: ExperimentFile,
	places: ScriptPlaces,
): Set<string> {
	const broken = new Set<string>();
	const { better, mustNotWorsen, atFinal } = read;
	const checked = [
		...better.map((each) => [["better"], each] as const),
		...mustNotWorsen.map((each) => [["must not worsen"], each] as const),
		...(atFinal?.better ?? []).map(
			(each) => [["at the final step", "better"], each] as const,
		),
		...(atFinal?.mustNotWorsen ?? []).map(
			(each) => [["at the final step", "must not worsen"], each] as const,
		),
	];
	for (const [[line, ...inside], { name, check }] of checked) {
		const fault = check && Compare.checkFault(places, check);
		if (!fault) continue;
		broken.add(check);
		found.at(line as string, fault, ...inside, name);
	}
	for (const [reader, line, ...inside] of [
		[read.read, "read"],
		[read.readAtFinal, "at the final step", "read"],
	] as const) {
		const fault = reader && Compare.readerFault(places, reader);
		if (!fault) continue;
		broken.add(reader);
		found.at(line, fault, ...inside);
	}
	return broken;
}

/**
 * Each reader and each check run on the outputs recorded of its step, free. One that gives nothing on any of them is a fault:
 * a pair needs both sides, so no version could be judged on it. One that gives nothing on some is told, with the cases; a
 * whole graph's, told on how many of its cases, never refused (T70).
 */
function triedLines(
	found: Faults,
	read: ExperimentFile,
	samples: readonly SampleRecord[],
	{
		broken,
		places,
		references,
	}: {
		broken: ReadonlySet<string>;
		places: ScriptPlaces;
		references?: Record<string, unknown>;
	},
): string[] {
	const isAtFinal = new Set(
		[
			...(read.atFinal?.better ?? []),
			...(read.atFinal?.mustNotWorsen ?? []),
		].map(({ name }) => name),
	);
	const seen = new Set<string>();
	return questionsOf(read).flatMap((question) => {
		const { name, check, reader, nodes, guardrail } = question;
		// questions read the same way give the same: told once
		const key = check ?? `${reader ?? ""}\n${nodes}`;
		// a check of what the references say has nothing to say where they say nothing: told with the references
		const isOnReferences =
			check !== undefined && Compare.readsReferences(places, check);
		// a whole graph's reader or check is run on every case: what it reads may be the store alone (T70)
		const isRunOnEvery = !read.workOn.step && Boolean(check || reader);
		const own = samples.filter(
			({ caseName, nodes: there }) =>
				(isRunOnEvery || there.some(({ node }) => nodes.includes(node))) &&
				(!isOnReferences || (references && caseName in references)),
		);
		if (seen.has(key) || broken.has(check ?? reader ?? "") || !own.length)
			return [];
		seen.add(key);
		// T49: a whole graph's output can be far larger than a step's: its size said, warned over what a judge reads whole
		const size = read.workOn.step
			? []
			: [Compare.readSizeText(places, question, own) ?? []].flat();
		const without = Compare.givesOn(places, question, own, references);
		const [first] = without;
		if (!first) return size;
		const what = check
			? `check ${check}`
			: reader
				? `reader ${reader}`
				: `${nodes}'s output`;
		const gives = check || reader ? "gives nothing" : "holds nothing to judge";
		// a whole graph's recorded run may lack what its replays give (an app's keeps no final state): told, never refused
		const isFinalUnkept =
			!read.workOn.step &&
			!own.some(({ nodes: there }) => there.some((each) => each.isFinalState));
		const finalOnReplays = isFinalUnkept
			? `; final state checked on replays only (the original's first ${FIRST_TRIED}, start stopping there if it gives nothing on them)`
			: "";
		if (without.length < own.length || !read.workOn.step) {
			// T130: a run that wrote only what its seed already held changed nothing: said for what it is, never "gives nothing"
			const rewroteOnly = new Set(
				own
					.filter(
						({ store, nodes: there }) =>
							store &&
							!store.changes.length &&
							store.ops.some(({ op }) => op === "put" || op === "delete") &&
							// a run with its output kept (T134) gave the reader that too: not the store's doing
							!there.some((each) => each.isFinalState),
					)
					.map(({ caseName }) => caseName),
			);
			const rewrote = without.filter((each) => rewroteOnly.has(each.case));
			const rest = without.filter((each) => !rewroteOnly.has(each.case));
			return [
				...size,
				...(rest[0]
					? [
							`${what} ${gives} on ${rest.length} of ${own.length} as recorded: ${shortList(rest.map((each) => each.case))} (${rest[0].why})${finalOnReplays}`,
						]
					: []),
				...(rewrote.length
					? [
							`${what}: ${shortList(rewrote.map((each) => each.case))} wrote only what its seed already held, on ${rewrote.length} of ${own.length} as recorded${finalOnReplays}`,
						]
					: []),
			];
		}
		const inside = isAtFinal.has(name) ? ["at the final step"] : [];
		const under = guardrail ? "must not worsen" : "better";
		const [line = "", ...rest] =
			check || !reader ? [...inside, under, name] : [...inside, "read"];
		found.at(
			line,
			`${what} ${gives} on any of the ${plural(own.length, "output")} recorded, so no version can be judged on it; ${first.case}: ${first.why}`,
			...rest,
		);
		return [];
	});
}

/**
 * T70b: what stops `start` once the original's first replays are held: a whole graph's reader or check that gives nothing on
 * any of them, as the dry run could only warn of it. A step's was refused by the dry run already.
 */
export function firstTriedFault(
	records: Records,
	{ path, read, references }: Plan,
): ((samples: readonly SampleRecord[]) => string | undefined) | undefined {
	if (read.workOn.step) return undefined;
	const places = scriptPlacesOf(records, path);
	return (samples) => {
		for (const question of questionsOf(read)) {
			const { check, reader } = question;
			if (!check && !reader) continue;
			const own =
				check && Compare.readsReferences(places, check)
					? samples.filter(
							({ caseName }) => references && caseName in references,
						)
					: samples;
			const without = Compare.givesOn(places, question, own, references);
			if (own.length && without.length === own.length)
				return `${check ? `check ${check}` : `reader ${reader}`} gives nothing on the original's first ${plural(own.length, "replay")}: fix it; nothing more sent`;
		}
		return undefined;
	};
}

/** Each case's outputs as recorded, from the step worked on to the final one, as a replay of it would be read. */
function recordedSamples(
	{ workOn, final }: ExperimentFile,
	{ cases }: CasesFound,
	records: Records,
	tasksOf: (run: RunRow) => TaskIoRecord[],
): SampleRecord[] {
	return cases.flatMap((found) => {
		const { name, graph, sourceRun, taskId, input } = found;
		const run = records.runs.get({ graphId: graph, name: sourceRun });
		const tasks = run ? tasksOf(run) : [];
		// a whole graph: every step's output, and its final state as a node named after it (store-capture §3)
		const isWhole = Cases.isWholeGraph(found);
		const own = isWhole ? 0 : tasks.findIndex((task) => task.taskId === taskId);
		if (own < 0 || (isWhole && !run)) return [];
		// a root's case: its nested graphs' calls too, as a replay of it holds them (T130)
		const entry = isWhole ? records.entries.get(taskId) : undefined;
		const store = caseStoreView(
			found,
			entry
				? records.entries
						.treeOf(entry)
						.flatMap((each) => records.entries.storeOps(each))
						.sort((one, other) => one.seq - other.seq)
				: [],
			{ thread_id: found.thread, run_id: run?.runId },
		);
		const last =
			final && final.step !== workOn.step
				? tasks.findIndex(
						({ node, namespace }, at) =>
							at > own && node === final.step && !namespace,
					)
				: own;
		return [
			{
				id: name,
				caseName: name,
				version: "",
				commit: "",
				nodes: [
					...(isWhole ? tasks : tasks.slice(own, last + 1 || own + 1))
						.filter(({ result }) => result !== undefined)
						.map(({ node, result }) => ({ node, output: result })),
					// an app's invocation keeps no final state: nothing recorded to try a question on
					...(isWhole && run?.values !== undefined
						? [
								{
									node: graph,
									output: run.values,
									isFinalState: true as const,
								},
							]
						: []),
				],
				sources: input,
				calls: [],
				cost: 0,
				cache: { read: 0, write: 0 },
				ms: 0,
				at: "",
				// T57, T70: a reader gets the store as in the draw, the recorded run's own calls on its seed
				...(store ? { store } : {}),
			},
		];
	});
}

function caseFaults(
	found: Faults,
	{ cases, workOn, disputed }: ExperimentFile,
	{ cases: made, refused, silent, missing, of, lacking }: CasesFound,
	records: Records,
	folder: string,
): void {
	if (!workOn.step && poolFaults(found, workOn.graph, cases, records, folder))
		return;
	if (missing.length) {
		const all = records.runs.heads({
			graphId: workOn.graph,
			limit: RUNS_FOR_NAMES,
		});
		const isByRecording = caseSourcesOf(cases.from)?.some(
			(source) => source.kind === "recording",
		);
		const there = isByRecording
			? [...new Set(all.flatMap((run) => run.recording ?? []))]
					.sort((one, other) => one - other)
					.map((n) => `recording:${n}`)
			: idsApart([
					...new Set(all.map((run) => run.threadId).filter(Boolean)),
				]).map((id) => `thread:${id}`);
		found.at(
			"cases",
			`${missing.join("; ")}; its ${isByRecording ? "recordings" : "threads"}: ${shortList(there, THREADS_SHOWN) || "none"}`,
			"from",
		);
		return;
	}
	if (!made.length && !workOn.step)
		found.at(
			"cases",
			[
				`none of the ${plural(of ?? 0, "recorded case")} of ${workOn.graph} fits`,
				...(lacking ?? []),
				...refused.slice(0, 3).map((each) => `${each.source}: ${each.why}`),
			].join("; "),
		);
	else if (!made.length)
		found.at(
			"cases",
			[
				`no input of ${workOn.step} can be replayed`,
				silent.length &&
					`${plural(silent.length, "run")} called no model there`,
				...refused.slice(0, 3).map((each) => `${each.source}: ${each.why}`),
			]
				.filter(Boolean)
				.join("; "),
		);
	// with no case read, nothing is known of a case the file names
	const unknown = made.length
		? disputed.filter((name) => !made.some((each) => each.name === name))
		: [];
	if (unknown.length) found.at("disputed", `no case ${unknown.join(", ")}`);
}

/** A whole graph's `cases:` naming what its pool can't hold: a graph not served, a tag no recorded case has. */
function poolFaults(
	found: Faults,
	graph: string,
	{ from, tags = [] }: ExperimentFile["cases"],
	records: Records,
	folder: string,
): boolean {
	const unserved = (caseSourcesOf(from) ?? [])
		.map((source) =>
			source.kind === "graph" ? unservedText(folder, source.graph) : undefined,
		)
		.find(Boolean);
	if (unserved) {
		found.at("cases", unserved, "from");
		return true;
	}
	const pool = records.poolOf(graph);
	const kept = new Set(pool.flatMap((entry) => entry.tags));
	const lacking = tags.filter((tag) => !kept.has(tag));
	// a balance key no case carries is no fault: the mix is picked across conversations, said (T131)
	const [named, their, inside] = lacking.length
		? [lacking.join(", "), kept, "tags"]
		: [];
	if (!inside) return false;
	found.at(
		"cases",
		`none of the ${plural(pool.length, "recorded case")} of ${graph} has ${named}; ${inside === "tags" ? "their tags" : "their tag keys"}: ${[...(their ?? [])].join(", ") || "none"}`,
		inside,
	);
	return true;
}

/**
 * The steps a replay runs for real, each said safe; a whole graph's, every one, `all` (its store is private), with the
 * outside traffic its kept runs showed named (CLI decision 5).
 */
function safeToReplayFaults(
	found: Faults,
	{ workOn, safeToReplay }: ExperimentFile,
	steps: ReadonlySet<string>,
	outside: readonly string[],
): void {
	if (!workOn.step) {
		if (safeToReplay !== "all")
			found.at(
				"safe to replay",
				`all, once replaying ${workOn.graph} writes and sends nothing for real but to its store, which is private${outside.length ? `; its recorded runs reached outside: ${outside.join(", ")}` : ""}`,
			);
		return;
	}
	if (safeToReplay === "all") {
		found.at("safe to replay", "all is a whole graph's: list the steps");
		return;
	}
	const unsafe = [...steps].filter((step) => !safeToReplay.includes(step));
	if (unsafe.length)
		found.at(
			"safe to replay",
			`${unsafe.join(", ")} ${unsafe.length === 1 ? "runs" : "run"} at every replay: list ${unsafe.length === 1 ? "it" : "them"} once ${unsafe.length === 1 ? "it writes and sends" : "they write and send"} nothing for real`,
		);
}

/** What replaying runs for real, and what it pays for. */
function replayFaults(
	found: Faults,
	read: ExperimentFile,
	{ cases, outside }: CasesFound,
	records: Records,
	tasksOf: (run: RunRow) => TaskIoRecord[],
): void {
	const { workOn, final, mayPayFor } = read;
	const runs = cases.flatMap(
		({ graph, sourceRun }) =>
			records.runs.get({ graphId: graph, name: sourceRun }) ?? [],
	);
	const { step } = workOn;
	const steps = new Set(
		step
			? [
					step,
					...(final
						? runs.flatMap(
								(run) => stepsBetween(tasksOf(run), step, final.step) ?? [],
							)
						: []),
				]
			: [workOn.graph],
	);
	safeToReplayFaults(found, read, steps, outside ?? []);
	const models = new Set(
		runs.flatMap((run) =>
			Calls.read(records, run).flatMap(({ record }) =>
				record.kind === "model" &&
				record.model &&
				(!step || steps.has(record.node))
					? [record.model]
					: [],
			),
		),
	);
	const unagreed = [...models].filter((model) => !isAgreed(model, mayPayFor));
	if (unagreed.length)
		found.at(
			"may pay for",
			`${[...steps].join(", ")} called ${unagreed.join(", ")}: list ${unagreed.length === 1 ? "it" : "them"} if replays may`,
		);
	const unpriced = [
		...new Set(
			cases.flatMap(
				(each) =>
					Replay.estimate(records, each, finalStepOf(read)).unpricedModels,
			),
		),
	];
	if (unpriced.length)
		found.at(
			"may pay for",
			`no price for ${unpriced.join(", ")}; ${priceItText(records, unpriced[0] as string)}`,
		);
}

function referencesOf(
	found: Faults,
	{ references }: ExperimentFile,
	{ cases }: CasesFound,
	folder: string,
): Record<string, unknown> | undefined {
	if (!references) return undefined;
	const path = resolve(folder, references);
	let held: unknown;
	try {
		held = Bun.YAML.parse(readFileSync(path, "utf8"));
	} catch (error) {
		found.at("references", `${references}: ${(error as Error).message}`);
		return undefined;
	}
	if (typeof held !== "object" || held === null || Array.isArray(held)) {
		found.at(
			"references",
			`${references}: what each case should hold, by case`,
		);
		return undefined;
	}
	const names = new Set(cases.map(({ name }) => name));
	const strangers = names.size
		? Object.keys(held).filter((name) => !names.has(name))
		: [];
	if (strangers.length)
		found.at(
			"references",
			`${references}: no case ${strangers.slice(0, 5).join(", ")}; the cases: ${[...names].join(", ")}`,
		);
	return held as Record<string, unknown>;
}

/** The references as their file holds them now, for a run already started. */
export function referencesNow(
	path: string,
	{ references }: ExperimentFile,
): Record<string, unknown> | undefined {
	if (!references) return undefined;
	try {
		return Bun.YAML.parse(
			readFileSync(resolve(dirname(path), references), "utf8"),
		) as Record<string, unknown>;
	} catch {
		return undefined;
	}
}

/** The questions, a line for each step they are asked at where both have some: never read as the final step's alone. */
function askedLines({
	better,
	mustNotWorsen,
	atFinal,
	workOn,
}: ExperimentFile) {
	const final = [...(atFinal?.better ?? []), ...(atFinal?.mustNotWorsen ?? [])];
	const namesOf = (questions: readonly { name: string }[]) =>
		questions.map(({ name }) => name).join(", ");
	const own = [
		...(better.length ? [`better: ${namesOf(better)}`] : []),
		...(mustNotWorsen.length
			? [`must not worsen: ${namesOf(mustNotWorsen)}`]
			: []),
	].join(" · ");
	return [
		...(own ? [`  ${final.length ? `at ${workOn.step}: ` : ""}${own}`] : []),
		...(final.length ? [`  at the final step: ${namesOf(final)}`] : []),
	];
}

/**
 * Few conversations: what they can settle, and how many new ones it takes for a third to be held back, those on no side
 * yet drawn with them; none with enough.
 */
function fewLines({ split }: Plan, tried: number): string[] {
	const { test, workedOn, conversations, heldBefore, free } = split;
	if (test)
		return workedOn < CONVERSATIONS_LEAST
			? [Compare.fewText({ conversations: workedOn, tried })]
			: [];
	// one count for the dry run and start (T85): start puts those on no side yet on the worked-on side
	const moreWith = (onNoSide: number) =>
		Math.max(
			Compare.conversationsSplit - conversations,
			CONVERSATIONS_LEAST - heldBefore - onNoSide,
		);
	return [
		Compare.fewText({
			conversations: workedOn,
			more: moreWith(free),
			moreOnceStarted: moreWith(0),
			tried,
		}),
	];
}

/** The recording line, where a case was recorded before nested tasks were kept (T16). */
export const recordAgainLines = (refused: readonly CaseRefusal[]) =>
	refused.some(({ why }) => why === NESTED_TASKS_NOT_KEPT)
		? [RECORD_ON_LINE]
		: [];

/** `100 step calls in 16 cases`: what cannot be replayed, a step's in its calls, a whole graph's in its cases. */
const refusedText = (refused: readonly CaseRefusal[], step?: string) =>
	step
		? `${plural(
				refused.reduce((sum, { calls = 1 }) => sum + calls, 0),
				"step call",
			)} in ${plural(new Set(refused.map(({ source }) => source)).size, "case")}`
		: plural(refused.length, "case");

/** Each case that cannot be replayed and why, with its step calls when more than one; every one when all are named. */
function refusedLines(
	refused: readonly CaseRefusal[],
	isEveryName: boolean,
): string[] {
	const shown = isEveryName ? refused : refused.slice(0, NAMES_SHOWN);
	return [
		...shown.map(
			({ source, why, calls = 1 }) =>
				`  ${source}${calls > 1 ? ` (${calls} step calls)` : ""}: ${why}`,
		),
		...(refused.length > shown.length
			? [`  and ${refused.length - shown.length} more`]
			: []),
	];
}

/** The most more conversations a dry run counts towards a hint: past it, recording is not the way. */
const MORE_COUNTED = 1_000;

/** The fewest more conversations after which `isEnough` holds of the sides; none within MORE_COUNTED. */
function moreUntil(
	split: Split,
	isEnough: (sides: ReturnType<typeof splitAfterRecording>) => boolean,
): number | undefined {
	for (let more = 1; more <= MORE_COUNTED; more++)
		if (isEnough(splitAfterRecording(split, more))) return more;
	return undefined;
}

/** T14: the smallest change worth reading, twice the band "same" reads in; a setup that reads only larger is narrow. */
const NARROW_PAST = 2 * SAME_BAND;

/** T14: the smallest change every question can read on so many conversations a side; Infinity on too few. */
const smallestReadableOf = (
	plan: Plan,
	{ workedOn, heldBack }: Pick<Split, "workedOn" | "heldBack">,
): number =>
	Math.max(
		...questionsOf(plan.read).map(
			({ grader }) =>
				Compare.smallestChangeOf(workedOn, heldBack, grader) ?? Infinity,
		),
	);

/**
 * PK-1: what an `at most` below the conversations there are leaves out, and what one case of each would read; the
 * verdict's unit is the conversation.
 */
function leftOutLines(plan: Plan): string[] {
	const { conversations } = plan.recorded;
	const { atMost } = plan.read.cases;
	if (!conversations || !atMost || atMost >= conversations.of) return [];
	const out = conversations.of - conversations.chosen;
	if (out <= 0) return [];
	const smallest = smallestReadableOf(
		plan,
		splitAfterRecording(plan.split, out),
	);
	return [
		`  at most: ${atMost} leaves ${out} of ${plural(conversations.of, "conversation")} out; at most: ${conversations.of} takes one of each${Number.isFinite(smallest) ? `: only a change of ±${smallest} or more can read better or worse` : ""}`,
	];
}

/**
 * The dry run's hints to record more (the held-back pool is the graph's, across experiments): when every confirmation
 * there is taken, how many refresh it; when the smallest readable change is large (T14), how many read smaller ones.
 */
export function recordMoreHints(plan: Plan): string[] {
	const { split, looksTakenBy } = plan;
	const smallestAt = (sides: Pick<Split, "workedOn" | "heldBack">) =>
		smallestReadableOf(plan, sides);
	const hints: string[] = [];
	if (Compare.isHeldBackSpent(split.heldBack, looksTakenBy.length)) {
		const needed = Compare.heldBackForLook(looksTakenBy.length);
		const more = moreUntil(split, ({ heldBack }) => heldBack >= needed);
		if (more)
			hints.push(
				`record ${plural(more, "more conversation")} to refresh the held-back set`,
			);
	}
	const now = smallestAt(split);
	if (Number.isFinite(now) && now > NARROW_PAST) {
		const more = moreUntil(split, (sides) => smallestAt(sides) <= NARROW_PAST);
		if (more)
			hints.push(
				`record ${plural(more, "more conversation")} to read smaller changes (now only ±${now} or more, every conversation up)`,
			);
	}
	return hints;
}

/** What the conversations can settle, where they are few; what was recorded and left out, and what it is measured from. */
export function planLines(
	plan: Plan,
	/** The versions tried already, questions changed on the way counted as more. */
	tried = 0,
	/** Every case named, as a dry run pins them. */
	isEveryName = false,
	/** The cases a changed case-tags script re-tagged, said beside the mix (T131, V5-7). */
	retagged = 0,
): string[] {
	const { read, recorded, split, told } = plan;
	const { cases, silent, refused, of, lacking = [] } = recorded;
	const names = cases.map(({ name }) => name);
	const { count, threads } = Cases.countedOf(cases);
	const canWin = questionsOf(read).some(({ guardrail }) => !guardrail);
	return [
		...fewLines(plan, tried),
		...plan.facts,
		`${stepText(read.workOn)} · ${plural(count, "case")}${of === undefined ? "" : ` chosen of ${of} recorded`}${
			// T131 reopened: a whole graph's cases named by what they were grouped by
			!read.workOn.step
				? `${of === undefined ? "" : ","} from ${recorded.conversations ? `${recorded.conversations.chosen} of ${plural(recorded.conversations.of, "conversation")}` : plural(threads, "conversation")}, by the application thread`
				: threads < count
					? ` from ${plural(threads, "conversation")}`
					: ""
		}${silent.length ? ` · ${plural(silent.length, "run")} left out, no model called there` : ""}${refused.length ? ` · ${refusedText(refused, read.workOn.step)} cannot be replayed` : ""}`,
		`  ${isEveryName ? names.join(", ") : shortList(names)}`,
		...lacking.map(
			(each) => `  ${each.startsWith("stale") ? each : `the mix: ${each}`}`,
		),
		...(retagged
			? [`  re-tagged ${plural(retagged, "case")} (case-tags changed)`]
			: []),
		...refusedLines(refused, isEveryName),
		...told.map((each) => `  ${each}`),
		...leftOutLines(plan),
		`  ${Compare.settlesText({ ...split, looksTakenBy: plan.looksTakenBy, canWin })}${split.leftOut ? ` · ${split.leftOut} held back by an earlier experiment left out` : ""}`,
		...[
			Compare.smallestChangeText(
				split.workedOn,
				split.heldBack,
				questionsOf(read).map(({ grader }) => grader),
			),
		].flatMap((text) => (text ? [`  ${text}`] : [])),
		...askedLines(read),
	];
}
