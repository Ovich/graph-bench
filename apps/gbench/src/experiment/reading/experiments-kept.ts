// What is read of each experiment, kept until something it is read from moves: its own rows, the cases and the versions it
// names, what its place's line left and does, the minute it says. One wrong is worse than one slow: whatever a reading takes
// that is not here (the runs, the spend, the prices) is read beside it, each time. What moved is asked in as many queries
// however many experiments there are.
import { statSync } from "node:fs";
import { CompareReading } from "../../compare/reading";
import { dayBudgetOf } from "../../cost/reading";
import {
	ACTIVITY_GONE,
	caseMarkOf,
	type ExperimentRecord,
	forExperiment,
	LINE_MARKS,
	memoryOf,
	numberedIn,
	placeOf,
	placesAsKept,
	type RecordsReader,
	versionMarkOf,
} from "../../records/reader";
import { ownPrefix } from "./experiment-state";
import { HaltsReading } from "./halts";
import { ASKED_LATELY_MS } from "./now-doing";
import { WorkNow } from "./work-now";

/** What an experiment names, as it was read: which rows, and which of the judges' files, may move it. */
interface Names {
	cases: string[];
	versions: string[];
	comparisons: ReadonlySet<number>;
	/** Where the answers still to come in are written, while it runs. */
	answers: string[];
}

interface Kept {
	names: Names;
	movedBy: string;
	values: Map<string, { from: readonly unknown[]; value: unknown }>;
}

/** `read` made once, until the experiment moves or one of `from` is another. */
export type KeptReading = <T>(
	what: string,
	read: () => T,
	from?: readonly unknown[],
) => T;

/** Nothing kept: read each time, by whoever asks once. */
export const EACH_TIME: KeptReading = (_, read) => read();

/** Readings of `what` kept beside an experiment's own. */
export const keptOf =
	(kept: KeptReading, what: string): KeptReading =>
	(each, read, from) =>
		kept(`${what}: ${each}`, read, from);

/** Where a project's memory has them. */
export const EXPERIMENTS_KEPT = "experiments, as last read";

interface ExperimentsKept {
	byNumber: Map<number, Kept>;
	/** The verb typed first since each one ended, until rows of the Activity go. */
	verbs: { gone: number; since: Map<string, string> };
}

const keptIn = (records: RecordsReader): ExperimentsKept =>
	memoryOf(records, EXPERIMENTS_KEPT, () => ({
		byNumber: new Map(),
		verbs: { gone: 0, since: new Map() },
	}));

const isOpen = ({ ended }: ExperimentRecord): boolean => ended === undefined;

function namesIn(records: RecordsReader, record: ExperimentRecord): Names {
	const { n, setup } = record;
	const comparisons = records.comparisons.ofEver(n);
	const held = records.experiments.heldEver(n);
	const asked = Object.values({ ...setup.asked, ...setup.stopped });
	return {
		cases: [
			...new Set([
				...Object.keys(setup.file.read.cases),
				...held.map(({ caseName }) => caseName),
				...asked.flatMap(({ waves, confirm = [] }) =>
					[...waves, ...confirm].flatMap(({ cases }) => cases),
				),
			]),
		],
		versions: [
			...new Set([
				"original",
				...numberedIn(record),
				...held.map(({ version }) => version),
				...asked.flatMap(({ against }) => against ?? []),
				...comparisons.flatMap(({ setup: { a, b } }) => [a, b]),
			]),
		],
		comparisons: new Set(comparisons.map((each) => each.n)),
		answers: isOpen(record)
			? comparisons.flatMap((each) =>
					each.setup.files
						? CompareReading.judgeFilesOf(records, each)
								.filter(({ answered, items }) => answered < items)
								.map(({ answers }) => answers)
						: [],
				)
			: [],
	};
}

/** The comparison a judge's file is of, by its folder. */
const comparisonOfFile = (path: string): number =>
	Number(/compare-(\d+)[\\/][^\\/]*$/.exec(path)?.[1]);

type HandedSoFar = ReturnType<typeof CompareReading.handedIn>;

/** Each comparison's files among those handed out, sorted out once for the same list of them. */
const handedByComparison = new WeakMap<HandedSoFar, Map<number, string[]>>();

/** The files of a comparison handed out in a place: each one's turns, and what its judge's time makes of them now. */
function handedOf(records: RecordsReader): (comparison: number) => string[] {
	const now = Date.now();
	const handed = CompareReading.handedIn(records);
	const files =
		handedByComparison.get(handed) ??
		Map.groupBy(handed.keys(), comparisonOfFile);
	handedByComparison.set(handed, files);
	return (comparison) =>
		(files.get(comparison) ?? []).map((path) => {
			const { at, times, isSaid } = handed.get(path) ?? {};
			return `${path} ${at} ${times} ${isSaid} ${CompareReading.isGivenUp(path, handed, now)} ${CompareReading.isOut(path, handed, now)}`;
		});
}

const stampOf = (path: string): string => {
	const stat = statSync(path, { throwIfNoEntry: false });
	return stat ? `${stat.size}:${stat.mtimeMs}` : "";
};

/** What every experiment's readings may move with, as it stands now. */
function standingNow(records: RecordsReader, all: readonly ExperimentRecord[]) {
	const placeAt = placesAsKept(
		records,
		all.map((each) => placeOf(each)),
	);
	const ofPlace = <T>(read: (its: RecordsReader) => T) => {
		const known = new Map<string, T>();
		return (place: string): T => {
			const its = known.get(place) ?? read(placeAt(place).records);
			known.set(place, its);
			return its;
		};
	};
	let budgetAt: string | undefined;
	return {
		rows: records.everyMark(),
		/** What a purge took of the runs moves no row of an experiment's. */
		forgotten: records.forgotten(),
		placeAt,
		handedOf: ofPlace(handedOf),
		judgedFor: ofPlace((its) => WorkNow.judgedFor(its) ?? []),
		/** The versions its line works on. */
		namedNow: ofPlace(WorkNow.namedNow),
		stops: Object.entries(
			JSON.parse(records.meta.get(LINE_MARKS.versionStops) || "{}"),
		),
		/** Since when today's budget is what it is. */
		budgetAt: () => {
			budgetAt ??= dayBudgetOf(records)?.at ?? "";
			return budgetAt;
		},
	};
}

type Standing = ReturnType<typeof standingNow>;

/** What the line at work in an open experiment's place does and left there. */
function lineMark(
	records: RecordsReader,
	{ rows, budgetAt }: Standing,
): unknown[] {
	const halt = HaltsReading.last(records);
	const began = WorkNow.began(records);
	return [
		halt,
		// a budget given since, or a new day: the line it stopped is the agent's again
		halt && HaltsReading.isBudgets(halt) && budgetAt(),
		WorkNow.judgedFor(records),
		WorkNow.isJudgeInLoop(records, ASKED_LATELY_MS) ||
			WorkNow.judgeAskedAt(records),
		WorkNow.markOf(records),
		WorkNow.doing(records),
		WorkNow.namedNow(records),
		// how long its replays are out is said by the minute, and a version it only looks at may be none of the experiment's
		began && [
			began,
			WorkNow.nextTry(records),
			WorkNow.before(records),
			Math.floor(Date.now() / 60_000),
			rows?.get("versions"),
			rows?.get("experiments"),
		],
	];
}

function movedByOf(
	standing: Standing,
	record: ExperimentRecord,
	{ cases, versions, comparisons, answers }: Names,
	endedAs: string | undefined,
): string {
	const { rows, forgotten, placeAt, handedOf, judgedFor, namedNow, stops } =
		standing;
	const place = placeOf(record);
	const { records, original } = placeAt(place);
	const { graph } = record.setup.file.read.workOn;
	const named = namedNow(place);
	return JSON.stringify([
		records.project.folder,
		forgotten,
		rows?.get(`exp:${record.n}`),
		cases.map((name) => rows?.get(caseMarkOf(graph, name))),
		versions.map((name) => rows?.get(versionMarkOf(name))),
		original,
		endedAs,
		stops.flatMap(([of, stop]) => {
			if (!of.startsWith(ownPrefix(record.n))) return [];
			// hidden while a line is at work on it, whichever experiment's: all a line changes of one that is over
			const version = of.slice(ownPrefix(record.n).length);
			return [[of, stop, named.includes(version)]];
		}),
		judgedFor(place).filter((n) => comparisons.has(n)),
		[...comparisons].flatMap((n) => handedOf(place)(n)),
		answers.map(stampOf),
		isOpen(record) && lineMark(records, standing),
	]);
}

/**
 * The verb each experiment ended by: the first typed since it did. Looked for from the one that ended first: where none is
 * typed since, none is since a later one, so that it is one look however many there are.
 */
function endedByOf(
	records: RecordsReader,
	{ verbs }: ExperimentsKept,
	all: readonly ExperimentRecord[],
	gone: number,
): (record: ExperimentRecord) => string | undefined {
	if (verbs.gone !== gone) {
		verbs.gone = gone;
		verbs.since.clear();
	}
	const unknown = all
		.flatMap(({ ended }) => (ended && !verbs.since.has(ended) ? ended : []))
		.sort();
	for (const ended of unknown) {
		const verb = records.activity.firstVerbSince(ended, ["start", "finish"]);
		if (!verb) break;
		verbs.since.set(ended, verb);
	}
	const newest = Math.max(0, ...all.map(({ n }) => n));
	return ({ n, ended }) =>
		ended && (verbs.since.get(ended) ?? `none, ${newest > n}`);
}

/** What is kept of each, as it stands now; none of a bench's from before its rows were counted: any write may be its. */
function keptAmong(records: RecordsReader, all: readonly ExperimentRecord[]) {
	const standing = standingNow(records, all);
	const { rows } = standing;
	if (!rows) return undefined;
	const inMemory = keptIn(records);
	const kept = inMemory.byNumber;
	const known = new Set(all.map(({ n }) => n));
	for (const n of kept.keys()) if (!known.has(n)) kept.delete(n);
	const endedAs = endedByOf(
		records,
		inMemory,
		all,
		rows.get(ACTIVITY_GONE) ?? 0,
	);
	/** Its readings, where nothing they are read from moved. */
	const heldOf = (record: ExperimentRecord): Kept | undefined => {
		const held = kept.get(record.n);
		if (!held) return undefined;
		const movedBy = movedByOf(standing, record, held.names, endedAs(record));
		return held.movedBy === movedBy ? held : undefined;
	};
	const keptOf = (record: ExperimentRecord): Kept => {
		const held = heldOf(record);
		if (held) return held;
		const its = forExperiment(records, record);
		const names = namesIn(its, record);
		const made: Kept = {
			names,
			movedBy: movedByOf(
				isOpen(record) ? { ...standing, rows: records.everyMark() } : standing,
				record,
				names,
				endedAs(record),
			),
			values: new Map(),
		};
		kept.set(record.n, made);
		return made;
	};
	return { heldOf, keptOf };
}

/** Whether an experiment is to be worked out again, and then kept: nothing is yet, or what it is read from moved. */
export function hasMoved(
	records: RecordsReader,
	all: readonly ExperimentRecord[],
	record: ExperimentRecord,
): boolean {
	const among = keptAmong(records, all);
	return among !== undefined && !among.heldOf(record);
}

/** Each experiment's readings, asked of all of them at once. `all`: every one the records hold. */
export function experimentsKept(
	records: RecordsReader,
	all: readonly ExperimentRecord[],
): (record: ExperimentRecord) => KeptReading {
	const among = keptAmong(records, all);
	if (!among) return () => EACH_TIME;
	return (record) => {
		const { values } = among.keptOf(record);
		return <T>(what: string, read: () => T, from: readonly unknown[] = []) => {
			const held = values.get(what);
			if (held && from.every((each, at) => each === held.from[at]))
				return held.value as T;
			const value = read();
			values.set(what, { from, value });
			return value;
		};
	};
}
