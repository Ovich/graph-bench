// What a file asks, held against the project before anything is spent: its steps and cases as they were recorded, its
// questions, the steps nobody should replay for real, the models nobody agreed to pay for, the split, and what it costs.
// Every fault at once, each at its line.
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { ExperimentFile, StepName } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Cases, type RecordedCases, recordedCases } from "../cases";
import { Compare } from "../compare";
import { priceItText } from "../cost";
import { plural } from "../lib/plural";
import type { Records, RunRow, TaskIoRecord } from "../records";
import { Replay } from "../replay";
import { type FileFault, readExperimentFile } from "./experiment-file";
import { stepText } from "./experiment-state";
import type { FileLines } from "./file-lines";
import { isAgreed } from "./replays";
import { CONVERSATIONS_LEAST, type Split, splitOf } from "./split";

/** The newest runs of a graph its steps are read from. */
const RUNS_FOR_STEPS = 50;

export interface Plan {
	path: string;
	read: ExperimentFile;
	recorded: RecordedCases;
	split: Split;
	/** What a good answer holds, by case. */
	references?: Record<string, unknown>;
	/** What one replay of every case worked on costs. */
	replayCost: number;
}

export type Planned = { plan: Plan } | { refused: string; next: string[] };

export function planOf(
	records: Records,
	folder: string,
	path: string,
	/** The cases an experiment of this file holds already: they stay, whatever was recorded since. */
	held?: readonly string[],
): Planned {
	if (!existsSync(path)) return { refused: `no file ${path}`, next: [] };
	const given = readExperimentFile(readFileSync(path, "utf8"));
	const { file: read, lines, faults } = given;
	if (!read) return faulty(path, faults);
	const found = new Faults(read, lines, faults);
	const runs = records.runs.list({
		graphId: read.workOn.graph,
		limit: RUNS_FOR_STEPS,
	});
	const tasksOf = (run: RunRow) => records.state.tasksOf(run);
	stepFaults(found, read, runs, tasksOf);
	questionFaults(found, read, records);
	const recorded = recordedCases(
		records,
		folder,
		read.workOn,
		read.cases,
		false,
	);
	if (held)
		recorded.cases = held.flatMap((name) => records.cases.get(name) ?? []);
	caseFaults(found, read, recorded, records);
	if (recorded.cases.length)
		replayFaults(found, read, recorded, records, tasksOf);
	const references = referencesOf(found, read, recorded, dirname(path));
	if (found.faults.length) return faulty(path, found.faults);
	const split = splitOf(records, recorded.cases);
	if (split.workedOn < CONVERSATIONS_LEAST) {
		const more = CONVERSATIONS_LEAST - split.workedOn;
		return {
			refused: `${plural(recorded.cases.length, "case")} from ${plural(split.workedOn, "conversation")}: no result can be read on fewer than ${CONVERSATIONS_LEAST}; record ${more} more${split.leftOut ? ` (${split.leftOut} held back by an earlier experiment stay out)` : ""}`,
			next: ["gbench record on"],
		};
	}
	const worked = new Set(split.tuning);
	return {
		plan: {
			path,
			read,
			recorded,
			split,
			...(references ? { references } : {}),
			replayCost: recorded.cases
				.filter(({ name }) => worked.has(name))
				.reduce((sum, each) => sum + Replay.estimate(records, each).cost, 0),
		},
	};
}

function faulty(path: string, faults: readonly FileFault[]) {
	return {
		refused: [
			`${basename(path)}: ${plural(faults.length, "fault")}`,
			...[...faults]
				.sort((one, other) => one.line - other.line)
				.map(({ line, why }) => `  line ${line}: ${why}`),
		].join("\n"),
		// the same line again, once it is fixed
		next: [],
	};
}

/** The faults of one file, each at the line it stands on, under whoever decided it. */
class Faults {
	constructor(
		private readonly read: ExperimentFile,
		private readonly lines: FileLines,
		readonly faults: FileFault[],
	) {}

	at(line: string, why: string, ...inside: string[]): void {
		const { by } = this.read;
		const keys = [by[inside.at(-1) ?? line] ?? by[line] ?? "agent", line];
		this.faults.push({
			line: this.lines.of([...keys, ...inside]),
			why: `${[line, ...inside].join(" › ")}: ${why}`,
		});
	}
}

function stepFaults(
	found: Faults,
	{ workOn, final }: ExperimentFile,
	runs: readonly RunRow[],
	tasksOf: (run: RunRow) => TaskIoRecord[],
): void {
	if (!runs.length) {
		found.at(
			"work_on",
			`no recorded run of ${workOn.graph}: record some first`,
		);
		return;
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
	if (!known("work_on", workOn) || !final) return;
	if (final.graph !== workOn.graph) {
		found.at(
			"final",
			`${stepText(final)} is in another graph than ${stepText(workOn)}: join the two in one small graph and record its conversations`,
		);
		return;
	}
	if (
		known("final", final) &&
		final.step !== workOn.step &&
		!runs.some((run) => stepsBetween(tasksOf(run), workOn.step, final.step))
	)
		found.at("final", `${final.step} never ran after ${workOn.step}`);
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

function questionFaults(
	found: Faults,
	read: ExperimentFile,
	{ project }: Records,
): void {
	const checked = [
		...read.better.map((each) => ["better", each] as const),
		...read.mustNotWorsen.map((each) => ["must not worsen", each] as const),
	];
	for (const [line, { name, check }] of checked) {
		const fault = check && Compare.checkFault(project.recordsFolder, check);
		if (fault) found.at(line, fault, name);
	}
	const fault =
		read.read && Compare.readerFault(project.recordsFolder, read.read);
	if (fault) found.at("read", fault);
}

function caseFaults(
	found: Faults,
	{ cases, workOn, disputed }: ExperimentFile,
	{ cases: made, refused, silent, runs }: RecordedCases,
	records: Records,
): void {
	if (!runs.length) {
		const all = records.runs.list({ graphId: workOn.graph, limit: 500 });
		const there =
			"recording" in cases
				? [...new Set(all.flatMap((run) => run.recording ?? []))].sort(
						(one, other) => one - other,
					)
				: [...new Set(all.map((run) => run.threadId))];
		found.at(
			"cases",
			`no run of ${workOn.graph} there; its ${"recording" in cases ? "recordings" : "threads"}: ${there.join(", ") || "none"}`,
		);
		return;
	}
	if (!made.length)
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
	const unknown = disputed.filter(
		(name) => !made.some((each) => each.name === name),
	);
	if (unknown.length) found.at("disputed", `no case ${unknown.join(", ")}`);
}

/** What replaying runs for real, and what it pays for. */
function replayFaults(
	found: Faults,
	{ workOn, final, safeToReplay, mayPayFor }: ExperimentFile,
	{ cases }: RecordedCases,
	records: Records,
	tasksOf: (run: RunRow) => TaskIoRecord[],
): void {
	const runs = cases.flatMap(
		({ graph, sourceRun }) =>
			records.runs.get({ graphId: graph, name: sourceRun }) ?? [],
	);
	const steps = new Set([
		workOn.step,
		...(final
			? runs.flatMap(
					(run) => stepsBetween(tasksOf(run), workOn.step, final.step) ?? [],
				)
			: []),
	]);
	const unsafe = [...steps].filter((step) => !safeToReplay.includes(step));
	if (unsafe.length)
		found.at(
			"safe to replay",
			`${unsafe.join(", ")} ${unsafe.length === 1 ? "runs" : "run"} at every replay: list ${unsafe.length === 1 ? "it" : "them"} once ${unsafe.length === 1 ? "it writes and sends" : "they write and send"} nothing for real`,
		);
	const models = new Set(
		runs.flatMap((run) =>
			Calls.read(records, run).flatMap(({ record }) =>
				record.kind === "model" && record.model && steps.has(record.node)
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
			cases.flatMap((each) => Replay.estimate(records, each).unpricedModels),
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
	{ cases }: RecordedCases,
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
	const strangers = Object.keys(held).filter((name) => !names.has(name));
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

/** What was recorded and left out, and what the conversations can settle. */
export function planLines({ read, recorded, split }: Plan): string[] {
	const { cases, silent, refused } = recorded;
	const { count, threads } = Cases.countedOf(cases);
	return [
		`${stepText(read.workOn)} · ${plural(count, "case")}${threads < count ? ` from ${plural(threads, "conversation")}` : ""}${silent.length ? ` · ${plural(silent.length, "run")} left out, no model called there` : ""}${refused.length ? ` · ${refused.length} cannot be replayed (${refused[0]?.source}: ${refused[0]?.why})` : ""}`,
		`  ${Compare.settlesText(split.workedOn, split.heldBack)}${split.leftOut ? ` · ${split.leftOut} held back by an earlier experiment left out` : ""}`,
		`  better: ${read.better.map(({ name }) => name).join(", ")}${read.mustNotWorsen.length ? ` · must not worsen: ${read.mustNotWorsen.map(({ name }) => name).join(", ")}` : ""}`,
	];
}
