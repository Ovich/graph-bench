// The project's records as whoever only reads them has them (page-apart#D1): every read, and the read-only opening. No write
// is reached from here: `records/index.ts` holds them, on these same reads.

import { Database } from "bun:sqlite";
import { dirname, join } from "node:path";
import type {
	ActivityMark,
	ActivityRow,
	RunCheckpoint,
	RunInterrupt,
	RunOrigin,
	RunStatus,
	RunTask,
} from "@graph-bench/contracts";
import { folderHash } from "../lib/folder-hash";
import { localDayOf } from "../lib/local-time";
import { parsesKept } from "../lib/parses-kept";
import { checkoutOf } from "../lib/repository";
import { type Blocks, blocksOf } from "./blocks";
import { calibrationReadsOf } from "./calibrations-records";
import { callReadsOf } from "./calls-records";
import { capturedCallReadsOf } from "./captured-calls-records";
import { caseReadsOf } from "./cases-records";
import { changeMarkOf } from "./change-mark";
import {
	type ChangeTopic,
	everyMark,
	keptUntilChangedOf,
	markOfTopic,
	runsMadeMarkOf,
	runsMarkOf,
	tablesMarkOf,
} from "./change-topics";
import { attachedReadsOf, type CheckoutOf } from "./checkout-records";
import { commandsMark, keptCommands } from "./commands-kept";
import { comparisonReadsOf } from "./comparisons-records";
import { RECORDS_BUSY_TIMEOUT_MS, RECORDS_SCHEMA_VERSION } from "./consts";
import { decisionReadsOf } from "./decisions-records";
import { entryReadsOf, poolOf } from "./entries-records";
import { placeReadsOf } from "./experiment-place";
import { experimentReadsOf } from "./experiments-records";
import { forgottenOf } from "./forgotten";
import { graphStructureReadsOf } from "./graph-structures";
import { hookStatusReadsOf } from "./hook-statuses";
import { labReadsOf } from "./labs-records";
import { namesHeldIn } from "./names-held";
import { nowReadsOf } from "./now-records";
import { projectDisplayName } from "./project-name";
import { rangeReadsOf } from "./range-records";
import { recordingReadsOf } from "./recordings-records";
import { FINISHED_RUN } from "./records-schema";
import { runDollarsReadsOf } from "./run-dollars-records";
import {
	RUN_TIME_COLUMNS,
	runTimeColumnsOf,
	TOLD_BY_SERVER,
	timesOf,
} from "./run-times";
import { recentSaidOnce } from "./said-once-banner";
import { sampleReadsOf } from "./samples-records";
import { setupReadsOf } from "./setups-records";
import { APP_STARTED_BY, SEEDED_STARTED_BY } from "./starters";
import { stateReadsOf } from "./state-records";
import { withStepTimes, withTimes } from "./task-times";
import { versionReadsOf } from "./versions-records";

/** What is worked out of the records alone, and what is kept in them, by the words of their files. */
export type {
	CalibrationPairRecord,
	CalibrationSetRecord,
} from "./calibrations-records";
export type {
	CallChange,
	CallCreation,
	CallRecord,
	ProjectMarks,
} from "./calls-records";
export type {
	CapturedCallCreation,
	CapturedCallRecord,
	PurgedCalls,
} from "./captured-calls-records";
export type {
	CaseParent,
	CaseRecord,
	CaseSeed,
} from "./cases-records";
export {
	ACTIVITY_GONE,
	caseMarkOf,
	versionMarkOf,
} from "./change-topics";
export type { AttachSource, GraphRow, ServerRow } from "./checkout-records";
export type {
	ComparisonRecord,
	ComparisonSetup,
	DrawnPair,
	JudgedSide,
	JudgeFileRecord,
	JudgementRecord,
	LeftAlone,
} from "./comparisons-records";
export { DRAWN_ANSWER_SOURCES } from "./comparisons-records";
export {
	BUDGET_EXTENSION_KEY,
	DAILY_BUDGET_KEY,
	EXPERIMENTS_DROPPED_KEY,
	LINE_MARKS,
	SPENDING_CAP_KEY,
	SPENT_UNKEPT_KEY,
} from "./consts";
export {
	type EntryRecord,
	entryRunOf,
} from "./entries-records";
export {
	forExperiment,
	inEveryPlace,
	inPlace,
	placeOf,
	placeOfFile,
	placesAsKept,
	wholeOf,
} from "./experiment-place";
export type {
	AskedOfVersion,
	ExperimentRecord,
	ExperimentSetup,
	HeldSample,
	Wave,
} from "./experiments-records";
export {
	isListedIn,
	listedIn,
	replayAddressOf,
	replayIdOf,
} from "./experiments-records";
export { graphMarkNow } from "./graph-mark";
export { isSameStructure } from "./graph-structures";
export {
	earlierHookErrorsText,
	type HookErrorsSplit,
	hookErrorsAdvice,
	hookErrorsText,
} from "./hook-statuses";
export type {
	LabRecord,
	ReadRecord,
	SentSettings,
	TryRecord,
	VariantRecord,
} from "./labs-records";
export { importedWhy, isImportedWhy } from "./labs-records";
export { latestRunOf } from "./latest-run";
export type {
	BenchNow,
	HeldNow,
	LabNow,
	LineStep,
	UnderwayNow,
} from "./now-records";
export { memoryOf } from "./project-memory";
export {
	isScriptPath,
	type ScriptPlaces,
	scriptFileOf,
	scriptMarkOf,
} from "./project-scripts";
export type { NestedEntry, RowMarks, RunRecorded } from "./range-records";
export type { RecordingRecord } from "./recordings-records";
export type {
	SampleCallRecord,
	SampleHead,
	SampleRecord,
} from "./samples-records";
export { eachNamespace, runIdsOf, seedTemplated } from "./seed-templated";
export { APP_STARTED_BY, SEEDED_STARTED_BY } from "./starters";
export type {
	CheckpointStateRecord,
	CustomEventRecord,
	GraphSchemasRecord,
	TaskIoRecord,
} from "./state-records";
export { isSameChannel } from "./state-records";
export { NO_TIME } from "./task-times";
export {
	numberedIn,
	versionNumbersOf,
	versionsUntried,
	withStopped,
} from "./version-numbers";
export type {
	VersionAdding,
	VersionRecord,
	VersionServing,
} from "./versions-records";

/** A database written by a newer gbench: refused, exit 2 (see-graph#D10). */
export class RecordsTooNew extends Error {
	constructor(path: string) {
		super(
			`these records were written by a newer gbench (${path}): update gbench`,
		);
	}
}

export interface RunRef {
	graphId: string;
	name: string;
}

/** A graph's recorded runs, counted: all of them, those the app's invocations made (L-7), those nested in another graph's
 * run by that graph, when the newest began, and whether the last finished one failed. */
export interface RunCountOfGraph {
	graphId: string;
	count: number;
	fromApp: number;
	/** By the graph whose run each is nested in: `{ application: 12 }`. */
	nestedIn: Record<string, number>;
	lastRunAt: string;
	/** Its last finished run ended in error or timeout (F17). */
	lastRunFailed: boolean;
}

/** A run made from the hook's lines, its calls captured whole: the app's, or a seeded run's (T83). */
export const isHookRun = (run: { startedBy?: string }): boolean =>
	run.startedBy === APP_STARTED_BY || run.startedBy === SEEDED_STARTED_BY;

/** Where a run came from (store-capture §3): made from the app's captured lines, a seeded run's, or a server's run. */
export const runOriginOf = (run: { startedBy: string }): RunOrigin =>
	run.startedBy === APP_STARTED_BY
		? "app"
		: run.startedBy === SEEDED_STARTED_BY
			? "seeded"
			: "server";

export interface RunRow extends RunRef {
	threadId: string;
	runId: string;
	startedBy: string;
	byBench: boolean;
	label?: string;
	input?: unknown;
	/** The project's folder in the checkout it ran from; empty for an outside run from before checkouts. */
	worktree: string;
	commit: string;
	/** The branch checked out there then; absent when detached, and for a run from before it was kept. */
	branch?: string;
	status: RunStatus;
	threadStatus?: string;
	startedAt: string;
	endedAt?: string;
	interrupt?: RunInterrupt;
	error?: string;
	values?: unknown;
	lastEventId?: string;
	/** The recording it started in (recording#D2); absent for none. */
	recording?: number;
	/** run-node#1247: the node a `run --node` started at; absent for a run started at the graph's start. */
	startedAtNode?: string;
	/** The case the run ran (`--case`, or its `--input-file`'s base name); absent for none. */
	caseName?: string;
	/** run-config#1254: the run's `configurable`, as `--config-file` gave it; absent for none. */
	config?: Record<string, unknown>;
}

/** What a run is, without what it was given and what it came to. */
export type RunFacts = Omit<RunRow, "input" | "values" | "config">;

/**
 * A run as a list reads it: its input, its final state and its config are left in the records. `config` says so, so that a
 * run read without it is never taken for one recorded without any: it is no `RunRow`, and `get` reads the run whole.
 */
export type RunHead = RunFacts & { config: "not read" };

const fromJson = (text: string | null) =>
	text === null ? undefined : (JSON.parse(text) as unknown);
const orUndefined = <T>(value: T | null) =>
	value === null ? undefined : value;

/** Refuses records written by a newer gbench, for the writer and the reader alike (see-graph#D10). */
export function refuseNewer(database: Database, path: string) {
	if ((storedSchema(database) ?? 0) > RECORDS_SCHEMA_VERSION)
		throw new RecordsTooNew(path);
}

export const storedSchema = (database: Database): number | undefined =>
	database
		.query<{ version: number }, []>("SELECT version FROM schema_version")
		.get()?.version;

interface RunRecord {
	graph_id: string;
	name: string;
	thread_id: string;
	run_id: string;
	started_by: string;
	by_bench: number;
	label: string | null;
	input: string | null;
	worktree: string;
	commit_sha: string;
	status: RunStatus;
	thread_status: string | null;
	started_at: string;
	ended_at: string | null;
	input_at?: string | null;
	interrupt: string | null;
	error: string | null;
	run_values: string | null;
	last_event_id: string | null;
	recording: number | null;
	started_at_node: string | null;
	case_name?: string | null;
	config: string | null;
	branch?: string | null;
}

const factsOf = (
	row: Omit<RunRecord, "input" | "run_values" | "config">,
): RunFacts => ({
	graphId: row.graph_id,
	name: row.name,
	threadId: row.thread_id,
	runId: row.run_id,
	startedBy: row.started_by,
	byBench: row.by_bench === 1,
	label: orUndefined(row.label),
	worktree: row.worktree,
	commit: row.commit_sha,
	...(row.branch ? { branch: row.branch } : {}),
	status: row.status,
	threadStatus: orUndefined(row.thread_status),
	...timesOf(row),
	interrupt: fromJson(row.interrupt) as RunInterrupt | undefined,
	error: orUndefined(row.error),
	lastEventId: orUndefined(row.last_event_id),
	...(row.recording === null || row.recording === undefined
		? {}
		: { recording: row.recording }),
	...(row.started_at_node ? { startedAtNode: row.started_at_node } : {}),
	...(row.case_name ? { caseName: row.case_name } : {}),
});

/**
 * G-2: a list's filter written for the options given, so the runs' indexes order and filter it: one `? IS NULL OR` for
 * an option not given reads every run.
 */
function runsWhere(
	options: { graphId?: string; recording?: number },
	alias = "",
): { where: string; values: (string | number)[] } {
	const conditions = [
		...(options.graphId === undefined
			? []
			: [{ sql: `${alias}graph_id = ?`, value: options.graphId }]),
		...(options.recording === undefined
			? []
			: [{ sql: `${alias}recording = ?`, value: options.recording }]),
	];
	return {
		where: conditions.length
			? `WHERE ${conditions.map((each) => each.sql).join(" AND ")}`
			: "",
		values: conditions.map((each) => each.value),
	};
}

/** A run's columns but its heavy ones (input, final state, config): what a list reads. */
const RUN_FACT_COLUMNS = `graph_id, name, thread_id, run_id, started_by, by_bench, label, worktree, commit_sha,
	status, thread_status, started_at, ended_at, interrupt, error, last_event_id, recording, started_at_node, case_name, branch, ${RUN_TIME_COLUMNS}`;

/** A run as stored: its input and values are frames over blocks (recording-storage#1241). */
const runOf =
	(blocks: Blocks) =>
	(row: RunRecord): RunRow => ({
		...factsOf(row),
		input: blocks.load(row.input),
		values: blocks.load(row.run_values),
		...(row.config
			? { config: fromJson(row.config) as Record<string, unknown> }
			: {}),
	});

/** A run as the selector lists it (recording#D7): stored fields, its model calls counted. */
export interface RunListingRow {
	graphId: string;
	name: string;
	threadId: string;
	runId: string;
	status: RunStatus;
	threadStatus?: string;
	startedAt: string;
	endedAt?: string;
	recording?: number;
	byBench: boolean;
	startedBy: string;
	calls: number;
	worktree: string;
	commit: string;
	branch?: string;
	startedAtNode?: string;
	interrupt?: RunInterrupt;
	/** An app run's nodes, distinct, in the order they first ran: a reading aid telling its runs apart. */
	nodes?: string[];
}

interface StoredListing {
	graph_id: string;
	name: string;
	thread_id: string;
	run_id: string;
	status: RunStatus;
	thread_status: string | null;
	started_at: string;
	ended_at: string | null;
	input_at: string | null;
	recording: number | null;
	by_bench: number;
	started_by: string;
	model_calls: number;
	nodes: string | null;
	started_at_node: string | null;
	interrupt: string | null;
	case_name?: string | null;
	worktree: string;
	commit_sha: string;
	branch: string | null;
}

const listedTimesOf = (row: StoredListing) => {
	const { startedAt, endedAt } = timesOf(row);
	return { startedAt, ...(endedAt ? { endedAt } : {}) };
};

const listingOf = (row: StoredListing): RunListingRow => ({
	graphId: row.graph_id,
	name: row.name,
	threadId: row.thread_id,
	runId: row.run_id,
	status: row.status,
	...(row.thread_status === null ? {} : { threadStatus: row.thread_status }),
	...listedTimesOf(row),
	...(row.recording === null ? {} : { recording: row.recording }),
	byBench: row.by_bench === 1,
	startedBy: row.started_by,
	calls: row.model_calls,
	worktree: row.worktree,
	commit: row.commit_sha,
	...(row.branch ? { branch: row.branch } : {}),
	...(row.started_at_node ? { startedAtNode: row.started_at_node } : {}),
	...(row.interrupt
		? { interrupt: fromJson(row.interrupt) as RunInterrupt }
		: {}),
	...(row.nodes ? { nodes: [...new Set(row.nodes.split("\u001f"))] } : {}),
});

/**
 * An outside run's root nodes were once recorded twice: under their real ids, and again as `<checkpoint id>:<node>` from
 * the thread's history. Those second ones are left out where a real task of the same node and step exists. The root's
 * tasks come in order of step, whenever they were recorded, so every reader of a run's nodes sees one order.
 */
function readableTasks(tasks: RunTask[]): RunTask[] {
	const real = new Set(
		tasks
			.filter((task) => !task.taskId.endsWith(`:${task.node}`))
			.map((task) => `${task.namespace}|${task.step}|${task.node}`),
	);
	const kept = tasks.filter(
		(task) =>
			!task.taskId.endsWith(`:${task.node}`) ||
			!real.has(`${task.namespace}|${task.step}|${task.node}`),
	);
	return [
		...kept
			.filter((task) => task.namespace === "")
			.sort((a, b) => a.step - b.step),
		...kept.filter((task) => task.namespace !== ""),
	];
}

/** How much of `meta` is kept parsed: the longest text a project has there, its judge files handed out, is under a million. */
const META_CHARACTERS_KEPT = 8_000_000;

/** What is read of an open database: `openReader`'s, and the reads of the writer's own (`records/index.ts`). */
export function readsOf(
	database: Database,
	at: CheckoutOf,
	path: string,
	{
		clock = () => new Date(),
		isBenchUp = false,
	}: { clock?: () => Date; isBenchUp?: boolean } = {},
) {
	const folder = at.project;
	const blocks = blocksOf(database);
	const entryReads = entryReadsOf(database);
	const keptUntilChanged = keptUntilChangedOf(database);
	const versionReads = versionReadsOf(database);
	const metaParses = parsesKept<unknown, string>(META_CHARACTERS_KEPT);
	const meta = {
		get: (key: string): string | undefined =>
			database
				.query<{ value: string }, [string]>(
					"SELECT value FROM meta WHERE key = ?",
				)
				.get(key)?.value,
		/** Those of these keys there are, in one read; as they are kept, whichever place asks. */
		getAll: (keys: readonly string[]): ReadonlyMap<string, string> =>
			new Map(
				database
					.query<{ key: string; value: string }, [string]>(
						"SELECT key, value FROM meta WHERE key IN (SELECT value FROM json_each(?))",
					)
					.all(JSON.stringify(keys))
					.map(({ key, value }) => [key, value]),
			),
		/**
		 * What a key's JSON says, for one asked for over and over: parsed once for the same text, and the text itself read
		 * again only once a key was written. Shared by everyone who asks: never changed in place.
		 */
		parsed: (key: string): unknown =>
			keptUntilChanged(
				`meta ${key}, parsed`,
				() => {
					const text = meta.get(key);
					return text ? metaParses.parsed(key, text) : undefined;
				},
				() => tablesMarkOf(database, ["meta"]),
			),
	};
	/** Rows after `seq`, oldest first, at most `limit`. */
	const activitySince = (seq: number, limit: number): ActivityRow[] =>
		database
			.query<
				{
					seq: number;
					at: string;
					kind: "verb" | "event";
					act: number;
					graph_id: string | null;
					run: string | null;
					lab: string | null;
					mark: string | null;
					command: string | null;
					text: string;
					said_by_verb: number | null;
				},
				[number, number]
			>("SELECT * FROM activity WHERE seq > ? ORDER BY seq LIMIT ?")
			.all(seq, limit)
			.map((row) => ({
				seq: row.seq,
				at: row.at,
				kind: row.kind,
				act: row.act === 1,
				graphId: orUndefined(row.graph_id),
				run: orUndefined(row.run),
				lab: orUndefined(row.lab),
				// NULL leaves the graph's mark, '' clears it (see-graph#D28); so does an older build's `down`, a failed run's
				// or a silent server's: the graph's runs say it now (F17)
				mark:
					row.mark === null
						? undefined
						: row.mark === "" || row.mark === "down"
							? null
							: (row.mark as ActivityMark),
				command: orUndefined(row.command),
				...(row.said_by_verb === 1 ? { saidByVerb: true as const } : {}),
				text: row.text,
			}));
	const newestSeq = (): number =>
		database
			.query<{ seq: number | null }, []>("SELECT MAX(seq) AS seq FROM activity")
			.get()?.seq ?? 0;
	return {
		project: {
			id: folderHash(folder),
			name: projectDisplayName(folder, checkoutOf(at.checkout)?.main),
			/** The project's folder in the checkout these records are read for. */
			folder: at.checkout,
			/** The project's own folder under `~/.graph-bench/projects/`, where its labs live (call-labs#D12). */
			recordsFolder: dirname(path),
			/** Where the capture hook of every checkout writes (capture-hook#D5, T15b): the project's, as its env file names it. */
			captureFolder: join(dirname(path), "capture"),
			/** The place these records are seen from (`inPlace`): "" the project's own. */
			place: "",
		},
		...attachedReadsOf(database, at),
		checkouts: {
			/** Every checkout the records know, by its runs, its recordings or its servers; the project's own folder first. */
			seen: (): string[] => [
				...new Set([
					folder,
					...database
						.query<{ checkout: string }, []>(
							`SELECT worktree AS checkout FROM runs UNION SELECT checkout FROM recordings
							UNION SELECT checkout FROM checkout_servers`,
						)
						.all()
						.flatMap((row) => row.checkout || []),
				]),
			],
			/** Whether the runs come from more than one: only then is where each ran worth saying. P-2: asked per listed run, read once per change. */
			haveRunsOfSeveral: (): boolean =>
				keptUntilChanged(
					`runs of several ${folder}`,
					() =>
						(database
							.query<{ count: number }, [string]>(
								"SELECT COUNT(*) AS count FROM (SELECT DISTINCT COALESCE(NULLIF(worktree, ''), ?) FROM runs LIMIT 2)",
							)
							.get(folder)?.count ?? 0) > 1,
				),
		},
		runs: {
			get: (run: RunRef): RunRow | undefined => {
				const row = database
					.query<RunRecord, [string, string]>(
						`SELECT *, ${RUN_TIME_COLUMNS} FROM runs WHERE graph_id = ? AND name = ?`,
					)
					.get(run.graphId, run.name);
				return row ? runOf(blocks)(row) : undefined;
			},
			/** As `get`, the run's facts alone: its input and values unread (P-2: a run's calls read per answer need none). */
			factsOf: (run: RunRef): RunFacts | undefined => {
				const row = database
					.query<
						Omit<RunRecord, "input" | "run_values" | "config">,
						[string, string]
					>(
						`SELECT ${RUN_FACT_COLUMNS} FROM runs WHERE graph_id = ? AND name = ?`,
					)
					.get(run.graphId, run.name);
				return row ? factsOf(row) : undefined;
			},
			/** The run the server, or an app's invoke (app-project#1261), gave this id. */
			ofRunId: (runId: string): RunRow | undefined => {
				const row = database
					.query<RunRecord, [string]>(
						`SELECT *, ${RUN_TIME_COLUMNS} FROM runs WHERE run_id = ?`,
					)
					.get(runId);
				return row ? runOf(blocks)(row) : undefined;
			},
			/** G-2: what the bench's own runs stand at, from the start of `since`: how many, the newest, those still open. */
			benchRunsSince: (
				since: string,
			): { stamp: string; open: number; lastEndedAt?: string } => {
				const row = database
					.query<
						{
							held: number;
							last: number | null;
							open: number | null;
							ended: string | null;
							which: string | null;
						},
						[string]
					>(
						`SELECT COUNT(*) AS held, MAX(rowid) AS last, SUM(ended_at IS NULL) AS open, MAX(ended_at) AS ended,
						group_concat(run_id || ':' || IFNULL(ended_at, ''), ' ') AS which FROM runs WHERE by_bench = 1 AND started_at >= ?`,
					)
					.get(since);
				return {
					// which runs and how each ended: a run deleted and another made in its place moves it too
					stamp: `${row?.held ?? 0}:${row?.last ?? 0}:${row?.which ?? ""}`,
					open: row?.open ?? 0,
					...(row?.ended ? { lastEndedAt: row.ended } : {}),
				};
			},
			/** G-2: the runs that were under way at some time between `from` and `to` (ISO), newest first: their facts. */
			headsBetween: (from: string, to: string): RunFacts[] => {
				type Row = Omit<RunRecord, "input" | "run_values" | "config">;
				const between = database
					.query<Row, [string, string]>(
						`SELECT ${RUN_FACT_COLUMNS} FROM runs WHERE started_at <= ? AND (ended_at IS NULL OR ended_at >= ?)
						ORDER BY started_at DESC, rowid DESC`,
					)
					.all(to, from)
					.map(factsOf);
				// a run recorded as begun after `to` may have begun before it
				const seenLate = database
					.query<Row, [string]>(
						`SELECT ${RUN_FACT_COLUMNS} FROM runs WHERE started_at > ? AND ${TOLD_BY_SERVER}`,
					)
					.all(to)
					.map(factsOf)
					.filter(
						({ startedAt, endedAt }) =>
							startedAt <= to && (!endedAt || endedAt >= from),
					);
				return seenLate.length
					? [...between, ...seenLate].sort((a, b) =>
							b.startedAt.localeCompare(a.startedAt),
						)
					: between;
			},
			/** As `ofRunId`, the run's facts alone: its input and values unread (P-2). */
			factsOfRunId: (runId: string): RunFacts | undefined => {
				const row = database
					.query<Omit<RunRecord, "input" | "run_values" | "config">, [string]>(
						`SELECT ${RUN_FACT_COLUMNS} FROM runs WHERE run_id = ?`,
					)
					.get(runId);
				return row ? factsOf(row) : undefined;
			},
			/** The runs the bench started itself (`gbench run`), started at or after `since`: their facts, input and values unread. */
			byBenchSince: (since: string): RunFacts[] =>
				database
					.query<Omit<RunRecord, "input" | "run_values" | "config">, [string]>(
						`SELECT ${RUN_FACT_COLUMNS} FROM runs WHERE by_bench = 1 AND started_at >= ? ORDER BY started_at`,
					)
					.all(since)
					.map(factsOf),
			/**
			 * T71: the rows a seeded run may have been kept as before the intake marked them the bench's: a root entry's row,
			 * not the bench's, whose calls a version server's process made (its capture file under `versions/`, by pid).
			 * Only a pre-filter: `markByBench` takes those whose entry the version's own invoke line names seeded.
			 */
			unmarkedOfVersionPids: (): RunRow[] => {
				const versionPids = database
					.query<{ key: string }, []>(
						"SELECT key FROM meta WHERE key LIKE 'capture_offset:versions/%'",
					)
					.all()
					.map(({ key }) => Number.parseInt(key.split("/").at(-1) ?? "", 10))
					.filter(Number.isInteger);
				if (!versionPids.length) return [];
				return database
					.query<RunRecord, number[]>(
						`SELECT *, ${RUN_TIME_COLUMNS} FROM runs WHERE by_bench = 0 AND started_by = '${APP_STARTED_BY}'
						AND run_id IN (SELECT entry FROM entries WHERE parent_entry IS NULL)
						AND EXISTS (SELECT 1 FROM captured_calls cc WHERE cc.entry IN (SELECT entry FROM entries WHERE root = runs.run_id)
							AND cc.pid IN (${versionPids.map(() => "?").join(", ")}))`,
					)
					.all(...versionPids)
					.map(runOf(blocks));
			},
			/** These runs made the bench's (T71); those it changed. */
			markByBench: (runIds: readonly string[]): RunRow[] =>
				runIds.length
					? database
							.query<RunRecord, string[]>(
								`UPDATE runs SET by_bench = 1 WHERE by_bench = 0 AND run_id IN (${runIds.map(() => "?").join(", ")}) RETURNING *`,
							)
							.all(...runIds)
							.map(runOf(blocks))
					: [],
			/** A graph's newest runs the bench started itself, newest first. */
			recentByBench: (graphId: string, most: number): RunRow[] =>
				database
					.query<RunRecord, [string, number]>(
						`SELECT *, ${RUN_TIME_COLUMNS} FROM runs WHERE graph_id = ? AND by_bench = 1 ORDER BY started_at DESC, rowid DESC LIMIT ?`,
					)
					.all(graphId, most)
					.map(runOf(blocks)),
			/** How many runs one graph has. */
			countOf: (graphId: string): number =>
				database
					.query<{ count: number }, [string]>(
						"SELECT COUNT(*) AS count FROM runs WHERE graph_id = ?",
					)
					.get(graphId)?.count ?? 0,
			/** The graphs that have runs, by name, how many, and how many of them the app's invocations made (L-7). */
			countsByGraph: (): RunCountOfGraph[] => {
				const nested = Map.groupBy(
					database
						.query<{ graphId: string; inGraph: string; count: number }, []>(
							`SELECT r.graph_id AS graphId, p.graph_id AS inGraph, COUNT(*) AS count FROM runs r
							JOIN entries e ON e.entry = r.run_id JOIN entries p ON p.entry = e.parent_entry GROUP BY r.graph_id, p.graph_id`,
						)
						.all(),
					(row) => row.graphId,
				);
				return database
					.query<
						Omit<RunCountOfGraph, "nestedIn" | "lastRunFailed"> & {
							lastFinished: RunStatus | null;
						},
						[]
					>(
						`SELECT graph_id AS graphId, COUNT(*) AS count, SUM(started_by = '${APP_STARTED_BY}') AS fromApp,
						MAX(started_at) AS lastRunAt,
						(SELECT status FROM runs AS finished WHERE finished.graph_id = runs.graph_id AND ${FINISHED_RUN}
							ORDER BY ended_at DESC, rowid DESC LIMIT 1) AS lastFinished
						FROM runs GROUP BY graph_id ORDER BY graph_id`,
					)
					.all()
					.map(({ lastFinished, ...counted }) => ({
						...counted,
						lastRunFailed: lastFinished !== null && lastFinished !== "success",
						nestedIn: Object.fromEntries(
							(nested.get(counted.graphId) ?? []).map((row) => [
								row.inGraph,
								row.count,
							]),
						),
					}));
			},
			/** Newest first; one graph's, one recording's, one checkout's, when given. */
			list: (options: {
				graphId?: string;
				recording?: number;
				checkout?: string;
				limit: number;
			}): RunRow[] =>
				database
					.query<
						RunRecord,
						[
							string | null,
							string | null,
							number | null,
							number | null,
							string | null,
							string,
							string | null,
							number,
						]
					>(
						`SELECT *, ${RUN_TIME_COLUMNS} FROM runs WHERE (? IS NULL OR graph_id = ?) AND (? IS NULL OR recording = ?)
							AND (? IS NULL OR COALESCE(NULLIF(worktree, ''), ?) = ?) ORDER BY started_at DESC, rowid DESC LIMIT ?`,
					)
					.all(
						options.graphId ?? null,
						options.graphId ?? null,
						options.recording ?? null,
						options.recording ?? null,
						options.checkout ?? null,
						folder,
						options.checkout ?? null,
						options.limit,
					)
					.map(runOf(blocks)),
			/** Every run of one thread, newest first: the thread's alone read, never its graph's. */
			ofThread: (thread: { graphId: string; threadId: string }): RunRow[] =>
				database
					.query<RunRecord, [string, string]>(
						`SELECT *, ${RUN_TIME_COLUMNS} FROM runs WHERE graph_id = ? AND thread_id = ? ORDER BY started_at DESC, rowid DESC`,
					)
					.all(thread.graphId, thread.threadId)
					.map(runOf(blocks)),
			/** A thread's runs, oldest first: their facts. */
			factsOfThread: (thread: {
				graphId: string;
				threadId: string;
			}): RunFacts[] =>
				database
					.query<
						Omit<RunRecord, "input" | "run_values" | "config">,
						[string, string]
					>(
						`SELECT ${RUN_FACT_COLUMNS} FROM runs WHERE graph_id = ? AND thread_id = ? ORDER BY started_at, rowid DESC`,
					)
					.all(thread.graphId, thread.threadId)
					.map(factsOf),
			/** The app's root runs captured after `mark` (a runs rowid), oldest first, and the mark to read from next: what
			 * arrived since the last brief, whatever their start time (L-e). */
			appCapturedSince: (
				mark: number,
			): {
				runs: { graphId: string; name: string }[];
				mark: number;
			} => ({
				runs: database
					.query<{ graphId: string; name: string }, [number]>(
						`SELECT graph_id AS graphId, name FROM runs WHERE rowid > ? AND started_by = '${APP_STARTED_BY}'
						AND by_bench = 0 AND run_id NOT IN (SELECT entry FROM entries WHERE parent_entry IS NOT NULL) ORDER BY rowid`,
					)
					.all(mark),
				mark:
					database
						.query<{ mark: number | null }, []>(
							"SELECT MAX(rowid) AS mark FROM runs",
						)
						.get()?.mark ?? 0,
			}),
			/** Every graph a recorded run is of. */
			graphsRecorded: (): string[] =>
				database
					.query<{ graph_id: string }, []>(
						"SELECT DISTINCT graph_id FROM runs ORDER BY graph_id",
					)
					.all()
					.map((row) => row.graph_id),
			/**
			 * What a graph's runs kept of its steps' model calls, counted in the database, no state read: by step, the
			 * threads it called a model in; and the runs whose calls nobody kept, neither the bench nor a hook watching.
			 */
			stepCallsOf: (
				graphId: string,
			): {
				steps: { step: string; threads: number }[];
				callsUnkept: number;
			} => ({
				steps: database
					.query<{ step: string; threads: number }, [string, string, string]>(
						`SELECT node AS step, COUNT(DISTINCT CASE thread_id WHEN '' THEN name ELSE thread_id END) AS threads FROM (
							SELECT r.name, r.thread_id, c.node FROM calls c JOIN runs r ON r.graph_id = c.graph_id AND r.name = c.run_name
								WHERE c.graph_id = ? AND c.kind = 'model'
							UNION SELECT r.name, r.thread_id, c.node FROM runs r JOIN captured_calls c ON c.run_id = r.run_id
								WHERE r.graph_id = ? AND c.node IS NOT NULL
						) called WHERE EXISTS (SELECT 1 FROM task_io t WHERE t.graph_id = ? AND t.run_name = called.name AND t.node = called.node)
						GROUP BY node ORDER BY node`,
					)
					.all(graphId, graphId, graphId),
				callsUnkept:
					database
						.query<{ count: number }, [string]>(
							`SELECT COUNT(*) AS count FROM runs r WHERE r.graph_id = ? AND r.by_bench = 0
								AND EXISTS (SELECT 1 FROM task_io t WHERE t.graph_id = r.graph_id AND t.run_name = r.name)
								AND NOT EXISTS (SELECT 1 FROM calls c WHERE c.graph_id = r.graph_id AND c.run_name = r.name AND (c.kind = 'model' OR c.source <> 'state'))
								AND NOT EXISTS (SELECT 1 FROM captured_calls c WHERE c.run_id = r.run_id)
								AND NOT EXISTS (SELECT 1 FROM entries e WHERE e.run_id = r.run_id)`,
						)
						.get(graphId)?.count ?? 0,
			}),
			/** The selector's rows (recording#D7): stored fields and the model calls counted in the database, nothing parsed. */
			listings: (options: {
				graphId?: string;
				recording?: number;
				limit: number;
			}): RunListingRow[] =>
				database
					.query<StoredListing, (string | number)[]>(
						`SELECT r.graph_id, r.name, r.thread_id, r.run_id, r.status, r.thread_status, r.started_at, r.ended_at, ${runTimeColumnsOf("r")}, r.recording,
							r.by_bench, r.started_by, r.started_at_node, r.interrupt, r.worktree, r.commit_sha, r.branch,
							CASE WHEN r.started_by IN ('app', 'seeded') THEN (SELECT COUNT(*) FROM (SELECT id FROM captured_calls WHERE run_id = r.run_id UNION SELECT id FROM captured_calls WHERE entry IN (WITH RECURSIVE below(entry) AS (
								SELECT entry FROM entries WHERE entry = r.run_id UNION SELECT e.entry FROM entries e JOIN below b ON e.parent_entry = b.entry
							) SELECT entry FROM below)))
								ELSE (SELECT COUNT(*) FROM calls c WHERE c.graph_id = r.graph_id AND c.run_name = r.name AND c.kind = 'model') END AS model_calls,
							CASE WHEN r.started_by IN ('app', 'seeded') THEN (SELECT group_concat(node, char(31)) FROM (SELECT node FROM (SELECT id, node, started_at FROM captured_calls WHERE run_id = r.run_id UNION SELECT id, node, started_at FROM captured_calls WHERE entry = r.run_id) WHERE node IS NOT NULL ORDER BY started_at, id)) END AS nodes
						FROM runs r ${runsWhere(options, "r.").where}
						ORDER BY r.started_at DESC, r.rowid DESC LIMIT ?`,
					)
					.all(...runsWhere(options, "r.").values, options.limit)
					.map(listingOf),
			/**
			 * A graph's runs, newest first, each with the thread it is told by: the app's own, which called the graph from
			 * another one or not; its own name where it had none.
			 */
			withThreads: (
				graphId: string,
				/** Every one, below 0. */
				limit: number,
				/** Those begun since, ISO; or these alone. */
				which: { since: string } | { names: readonly string[] } = { since: "" },
			): {
				run: string;
				runId: string;
				thread: string;
				startedAt: string;
				endedAt: string | null;
				status: RunStatus;
				/** 1: its thread waits for an answer. */
				isAsking: number;
			}[] =>
				database
					.query<
						{
							run: string;
							runId: string;
							thread: string;
							startedAt: string;
							endedAt: string | null;
							status: RunStatus;
							isAsking: number;
						},
						[string, string, number]
					>(
						`SELECT r.name AS run, r.run_id AS runId, r.started_at AS startedAt, r.ended_at AS endedAt, r.status,
							(r.thread_status IS 'interrupted' AND r.interrupt IS NOT NULL) AS isAsking, COALESCE((SELECT NULLIF(t.thread_id, '') FROM entries e JOIN entries t ON t.entry = e.root
							WHERE e.run_id = r.run_id AND e.graph_id = r.graph_id LIMIT 1), NULLIF(r.thread_id, ''), r.name) AS thread
						FROM runs r WHERE r.graph_id = ? AND ${"since" in which ? "r.started_at >= ?" : "r.name IN (SELECT value FROM json_each(?))"} ORDER BY r.started_at DESC, r.rowid DESC LIMIT ?`,
					)
					.all(
						graphId,
						"since" in which ? which.since : JSON.stringify(which.names),
						limit,
					),
			/** As `list`, each run's heavy fields left unread: a final state is tens of kB, and the page's poll serves none of it. */
			heads: (options: {
				graphId?: string;
				recording?: number;
				limit: number;
			}): RunHead[] =>
				database
					.query<
						Omit<RunRecord, "input" | "run_values" | "config">,
						(string | number)[]
					>(
						`SELECT ${RUN_FACT_COLUMNS}
						FROM runs ${runsWhere(options).where} ORDER BY started_at DESC, rowid DESC LIMIT ?`,
					)
					.all(...runsWhere(options).values, options.limit)
					.map((row) => ({ ...factsOf(row), config: "not read" })),
		},
		tasks: {
			list: (run: RunRef): RunTask[] =>
				withStepTimes(
					database,
					run,
					readableTasks(
						database
							.query<
								{
									namespace: string;
									node: string;
									task_id: string;
									step: number;
									started_at: string;
									ended_at: string | null;
									error: string | null;
								},
								[string, string]
							>(
								"SELECT * FROM tasks WHERE graph_id = ? AND run_name = ? ORDER BY rowid",
							)
							.all(run.graphId, run.name)
							.map((row) => ({
								namespace: row.namespace,
								node: row.node,
								taskId: row.task_id,
								step: row.step,
								startedAt: row.started_at,
								endedAt: orUndefined(row.ended_at),
								error: orUndefined(row.error),
							})),
					),
				),
		},
		checkpoints: {
			list: (run: RunRef): RunCheckpoint[] =>
				withTimes(
					database,
					run,
					database
						.query<
							{
								namespace: string;
								checkpoint_id: string;
								parent_id: string | null;
								step: number;
								created_at: string;
							},
							[string, string]
						>(
							"SELECT * FROM checkpoints WHERE graph_id = ? AND run_name = ? ORDER BY rowid",
						)
						.all(run.graphId, run.name)
						.map((row) => ({
							namespace: row.namespace,
							checkpointId: row.checkpoint_id,
							parentId: orUndefined(row.parent_id),
							step: row.step,
							createdAt: row.created_at,
						})),
				),
		},
		activity: {
			since: activitySince,
			/** Which of these verbs was the first to answer from that moment on; none when none did. */
			firstVerbSince: (at: string, verbs: readonly string[]) => {
				const { command } =
					database
						.query<{ command: string }, string[]>(
							`SELECT command FROM activity WHERE kind = 'verb' AND at >= ? AND (${verbs
								.map(() => "command = ? OR command LIKE ?")
								.join(" OR ")}) ORDER BY seq LIMIT 1`,
						)
						.get(
							at,
							...verbs.flatMap((verb) => [
								`gbench ${verb}`,
								`gbench ${verb} %`,
							]),
						) ?? {};
				return verbs.find((verb) => verb === command?.split(" ")[1]);
			},
			/** The newest `limit` rows, oldest first. */
			tail: (limit: number): ActivityRow[] =>
				activitySince(Math.max(0, newestSeq() - limit), limit),
		},
		/** The day the budget counts on, by this machine's midnight. */
		today: () => localDayOf(clock()),
		/** When the first thing that could cost was sent, epoch ms; nothing when none was. */
		firstSpentMs: (): number | undefined => {
			const firsts = database
				.query<{ at: string | number | null }, []>(
					`SELECT MIN(at) AS at FROM samples WHERE cost > 0 UNION ALL SELECT MIN(sent_ms) FROM tries WHERE cost > 0
					 UNION ALL SELECT MIN(started_at) FROM runs WHERE by_bench = 1`,
				)
				.all()
				.flatMap(({ at }) => (at === null ? [] : [new Date(at).getTime()]));
			return firsts.length ? Math.min(...firsts) : undefined;
		},
		/** The newest Activity seq, 0 when none. */
		seq: newestSeq,
		/** What the agent typed and was answered, oldest first; `mark` moves with each one kept. */
		commands: {
			kept: () => keptCommands(dirname(path)),
			mark: () => commandsMark(dirname(path)),
		},
		/** The names a person gave, by what each names. */
		namesHeld: () => namesHeldIn(database),
		/** What the bench did on its own in the last day, said in the page's banner. */
		recentSaidOnce: () => recentSaidOnce(dirname(path)),
		/** Changes on every write, this connection's (`total_changes()`) or another's (`PRAGMA data_version`): the live feed's trigger (see-graph#D25). */
		changeMark: (): string => changeMarkOf(database),
		/** P-2: a read a view repeats, made once until what it is read from is written (`records/change-topics.ts`). */
		keptUntilChanged,
		/** G-2: what a topic's writes stand at (`records/change-topics.ts`). */
		markOf: (topic: ChangeTopic): string => markOfTopic(database, topic),
		/** Every count of writes there is, by name (`records/change-topics.ts`); none where the rows were never counted. */
		everyMark: () => everyMark(database),
		/** Moves as runs come, go or are told to have begun at another time: with a graph's threads. */
		runsMadeMark: (): string => runsMadeMarkOf(database),
		/** Moves with every write of the runs and of their entries. */
		runsMark: (): string => runsMarkOf(database),
		calls: callReadsOf(database),
		captured: capturedCallReadsOf(database),
		state: stateReadsOf(database),
		range: rangeReadsOf(database),
		...entryReads,
		/** Each graph's definition, as its server or its app drew it. */
		structures: graphStructureReadsOf(database),
		/** What the capture hooks said went wrong or fell short (T101). */
		hookStatuses: hookStatusReadsOf(database),
		/** A graph's pool (store-capture §3a). */
		poolOf: (graph: string) => poolOf(database, graph),
		...recordingReadsOf(database, at),
		...labReadsOf(database),
		...versionReads,
		...caseReadsOf(database),
		...sampleReadsOf(database),
		...experimentReadsOf(database),
		...setupReadsOf(database),
		...comparisonReadsOf(database),
		...calibrationReadsOf(database),
		...decisionReadsOf(database),
		...runDollarsReadsOf(database),
		/** What runs now, as the machinery writes it (page-apart#D4). */
		...nowReadsOf(database, isBenchUp),
		/** What an experiment's place has in the stead of the project's (`inPlace`). */
		ownIn: (place: string) => placeReadsOf({ ...versionReads, meta }, place),
		/** Moves when a purge deleted something of the runs: in the key of every reading kept over them. */
		forgotten: (): number => forgottenOf(database),
		/**
		 * `read`, all of it of one moment: what is written meanwhile is seen after it, and what its parts stand at costs a
		 * quarter to ask. For a connection that only reads, and a read that awaits nothing.
		 */
		atOneMoment: <T>(read: () => T): T =>
			database.inTransaction ? read() : database.transaction(read)(),
		meta,
		close: () => database.close(),
	};
}

/**
 * What a project's records give whoever only reads them, a stopped project's on the index too; those a bench holds open
 * are one, and more. A function typed on it writes nothing (F8).
 */
export type RecordsReader = ReturnType<typeof readsOf>;

/** A database opened read-only, refused when a newer gbench wrote it; null when there is none. */
export function openReader(
	path: string,
	of: CheckoutOf,
	/** Whether the bench holding these records is up, as its own page's thread knows: else nothing is under way. */
	{ isBenchUp }: { isBenchUp?: boolean } = {},
): RecordsReader | null {
	let database: Database;
	try {
		database = new Database(path, { readonly: true, strict: true });
	} catch {
		return null;
	}
	database.run(`PRAGMA busy_timeout = ${RECORDS_BUSY_TIMEOUT_MS}`);
	try {
		refuseNewer(database, path);
	} catch (error) {
		database.close();
		throw error;
	}
	return readsOf(database, of, path, { isBenchUp });
}
