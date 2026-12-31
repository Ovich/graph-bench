// What is read of each experiment, kept until something it is read from moves: its own rows, the cases and the versions it
// names, what its place's line left and does, the minute it says. One wrong is worse than one slow: whatever a reading takes
// that is not here (the runs, the spend, the prices) is read beside it, each time. What moved is asked in as many queries
// however many experiments there are.
import { statSync } from "node:fs";
import { Compare } from "../compare";
import { dayBudgetOf } from "../cost";
import {
	ACTIVITY_GONE,
	caseMarkOf,
	type ExperimentRecord,
	LINE_MARKS,
	numberedIn,
	Records,
	type RecordsReader,
	versionMarkOf,
} from "../records";
import { ownPrefix } from "./experiment-state";
import { Halts } from "./halts";
import { ASKED_LATELY_MS } from "./now-doing";
import { Work } from "./work";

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

/** Where a project's memory has them. */
export const EXPERIMENTS_KEPT = "experiments, as last read";

interface ExperimentsKept {
	byNumber: Map<number, Kept>;
	/** The verb typed first since each one ended, until rows of the Activity go. */
	verbs: { gone: number; since: Map<string, string> };
}

const keptIn = (records: RecordsReader): ExperimentsKept =>
	Records.memoryOf(records, EXPERIMENTS_KEPT, () => ({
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
						? Compare.judgeFilesOf(records, each)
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

/** The files handed out in a place, by comparison: each one's turns, and what its judge's time makes of them now. */
function handedByComparison(records: RecordsReader): Map<number, string[]> {
	const now = Date.now();
	const by = new Map<number, string[]>();
	// a turn is told in memory first, then kept: a reading may take either
	for (const handed of [Work.handed(records), Compare.handedIn(records)])
		for (const [path, { at, times, isSaid }] of handed) {
			const n = comparisonOfFile(path);
			by.set(n, [
				...(by.get(n) ?? []),
				`${path} ${at} ${times} ${isSaid} ${Compare.isGivenUp(path, handed, now)} ${Compare.isOut(path, handed, now)}`,
			]);
		}
	return by;
}

const stampOf = (path: string): string => {
	const stat = statSync(path, { throwIfNoEntry: false });
	return stat ? `${stat.size}:${stat.mtimeMs}` : "";
};

/** What every experiment's readings may move with, as it stands now. */
function standingNow(records: RecordsReader, all: readonly ExperimentRecord[]) {
	const placeAt = Records.placesAsKept(
		records,
		all.map((each) => Records.placeOf(each)),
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
		placeAt,
		handedIn: ofPlace(handedByComparison),
		judgedFor: ofPlace((its) => Work.judgedFor(its) ?? []),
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
	const halt = Halts.last(records);
	const began = Work.began(records);
	return [
		halt,
		// a budget given since, or a new day: the line it stopped is the agent's again
		halt && Halts.isBudgets(halt) && budgetAt(),
		Work.judgedFor(records),
		Work.isJudgeInLoop(records, ASKED_LATELY_MS) || Work.judgeAskedAt(records),
		Work.markOf(records),
		Work.doing(records),
		// how long its replays are out is said by the minute, and a version it only looks at may be none of the experiment's
		began && [
			began,
			Work.nextTry(records),
			Work.before(records),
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
	const { rows, placeAt, handedIn, judgedFor, stops } = standing;
	const place = Records.placeOf(record);
	const { records, original } = placeAt(place);
	const { graph } = record.setup.file.read.workOn;
	const named = Work.namedNow(records);
	return JSON.stringify([
		records.project.folder,
		rows?.get(`exp:${record.n}`),
		cases.map((name) => rows?.get(caseMarkOf(graph, name))),
		versions.map((name) => rows?.get(versionMarkOf(name))),
		original,
		endedAs,
		stops.filter(([of]) => of.startsWith(ownPrefix(record.n))),
		// a version it shares with the experiment at work
		versions.filter((name) => named.includes(name)),
		judgedFor(place).filter((n) => comparisons.has(n)),
		[...comparisons].flatMap((n) => handedIn(place).get(n) ?? []),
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

/** Each experiment's readings, asked of all of them at once. `all`: every one the records hold. */
export function experimentsKept(
	records: RecordsReader,
	all: readonly ExperimentRecord[],
): (record: ExperimentRecord) => KeptReading {
	const standing = standingNow(records, all);
	const { rows } = standing;
	// written by a bench from before its rows were counted: any write may be its
	if (!rows) return () => (_, read) => read();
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
	const keptOf = (record: ExperimentRecord): Kept => {
		const held = kept.get(record.n);
		if (
			held &&
			held.movedBy === movedByOf(standing, record, held.names, endedAs(record))
		)
			return held;
		const its = Records.forExperiment(records, record);
		// the answers there are, read in before anything is worked out from them
		if (isOpen(record))
			Compare.comparisonsToJudge(its, record.n, Work.judgedFor(its));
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
	return (record) => {
		const { values } = keptOf(record);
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
