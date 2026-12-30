// The project's records (see-graph#D10): one SQLite database per folder, the instance its only writer.
// Hides SQLite, the schema and its version, the records' id and path, and the project's display name.

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
	ActivityMark,
	ActivityRow,
	ExperimentsDropped,
	RunCheckpoint,
	RunInterrupt,
	RunOrigin,
	RunStatus,
	RunTask,
	SaidOnceNotice,
} from "@graph-bench/contracts";
import { benchHomeOf } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";
import { localDayOf } from "../lib/local-time";
import { restrictToOwner } from "../lib/owner-only-access";
import { checkoutOf, mainFolderOf } from "../lib/repository";
import { type Blocks, blocksOf, forgetRecentBlocks } from "./blocks";
import {
	calibrationReadsOf,
	calibrationWritesOf,
} from "./calibrations-records";
import { callReadsOf, callWritesOf } from "./calls-records";
import {
	capturedCallReadsOf,
	capturedCallWritesOf,
} from "./captured-calls-records";
import { ROOT_MARKS } from "./case-hashes";
import { caseReadsOf, casesKeyedByGraph, caseWritesOf } from "./cases-records";
import { changeMarkOf } from "./change-mark";
import {
	type ChangeTopic,
	keptUntilChangedOf,
	markOfExperiment,
	markOfTopic,
	TABLE_MARKS,
} from "./change-topics";
import {
	attachedReadsOf,
	attachedWritesOf,
	type CheckoutOf,
	makeCheckoutTables,
} from "./checkout-records";
import {
	COMPARISON_MARKS,
	comparisonReadsOf,
	comparisonWritesOf,
} from "./comparisons-records";
import {
	EXPERIMENTS_DROPPED_KEY,
	LINE_MARKS,
	RECORDS_BUSY_TIMEOUT_MS,
	RECORDS_READ_FROM_SCHEMA,
	RECORDS_SCHEMA_VERSION,
	SPENT_UNKEPT_KEY,
} from "./consts";
import {
	copyBeforeUpgrade,
	type UpgradeCopy,
	upgradeCopiesIn,
} from "./copy-before-upgrade";
import { decisionReadsOf, decisionWritesOf } from "./decisions-records";
import {
	ENTRIES_TABLES,
	entryReadsOf,
	entryWritesOf,
	poolOf,
} from "./entries-records";
import {
	casesListedOnce,
	deleteExperiment,
	experimentReadsOf,
	experimentWritesOf,
} from "./experiments-records";

export {
	isListedIn,
	listedIn,
	replayAddressOf,
	replayIdOf,
} from "./experiments-records";

import {
	commandsMark,
	dropOldCommands,
	forgetCommands,
	keepCommand,
	keptCommands,
} from "./commands-kept";
import {
	forExperiment,
	inEveryPlace,
	inPlace,
	placeOf,
	placeOfFile,
	wholeOf,
} from "./experiment-place";
import {
	dropEmptyHomes,
	earlierBenchesOf,
	gatherCheckouts,
	gatherOrPaused,
	tellSharedRootHome,
} from "./gather-checkouts";
import { GRAPH_STRUCTURES_TABLE, graphStructuresOf } from "./graph-structures";
import { hermeticFromSeedsOnce } from "./hermetic-from-seeds";
import { HOOK_STATUSES_TABLE, hookStatusesOf } from "./hook-statuses";
import {
	checkoutCopiesOf,
	copiesKeptUntil,
	copyFoldersIn,
	dropExpiredCopies,
	dropRegenerableInCopies,
	labsBeforeBlocksOf,
} from "./kept-copies";
import { labReadsOf, labWritesOf } from "./labs-records";
import { forgetMemory, memoryOf } from "./project-memory";
import { folderInRepository, projectDisplayName } from "./project-name";
import { deleteRuns, type RunKey, runsBefore } from "./purge-before";
import { rangeReadsOf } from "./range-records";
import {
	currentRecordingId,
	recordingReadsOf,
	recordingWritesOf,
} from "./recordings-records";
import {
	addMissingColumns,
	CASES_TABLE,
	FINISHED_RUN,
	RECORDS_INDEXES,
	RECORDS_TABLES,
} from "./records-schema";
import {
	RUN_DOLLARS_TABLE,
	runDollarsReadsOf,
	runDollarsWritesOf,
} from "./run-dollars-records";
import {
	RUN_TIME_COLUMNS,
	runTimeColumnsOf,
	TOLD_BY_SERVER,
	timesOf,
} from "./run-times";
import { runsKeptForCases } from "./runs-kept-for-cases";
import {
	recentSaidOnce,
	sayInActivity,
	sayOnce,
	takeSaidByAnyAnswer,
	takeSaidForActivity,
	takeSaidOnce,
} from "./said-once";
import { sampleReadsOf, sampleWritesOf } from "./samples-records";
import { seedsFromReadsOnce } from "./seeds-from-reads";
import { SETUPS_TABLE, setupReadsOf, setupWritesOf } from "./setups-records";
import { APP_STARTED_BY, SEEDED_STARTED_BY } from "./starters";
import { stateReadsOf, stateWritesOf } from "./state-records";
import { purgeStore, type StorePurgeScope } from "./store-purge";
import {
	heldAt,
	holdsNothingAt,
	summaryAt,
	worktreeUsesAt,
} from "./summary-at";
import { NO_TIME, withStepTimes, withTimes } from "./task-times";

export { APP_STARTED_BY, NO_TIME, SEEDED_STARTED_BY };

import { versionReadsOf, versionWritesOf } from "./versions-records";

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
export { RecordsNotCopied, type UpgradeCopy } from "./copy-before-upgrade";
export {
	type EntryRecord,
	entryRunOf,
} from "./entries-records";
export type {
	AskedOfVersion,
	ExperimentRecord,
	ExperimentSetup,
	HeldSample,
	Wave,
} from "./experiments-records";
export type { GatheredCheckouts } from "./gather-checkouts";
export { GatherPaused } from "./gather-checkouts";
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
export {
	isScriptPath,
	type ScriptPlaces,
	scriptFileOf,
	scriptMarkOf,
} from "./project-scripts";
export type {
	DeletedRuns,
	RunKey,
	RunsBefore,
} from "./purge-before";
export type { NestedEntry, RowMarks, RunRecorded } from "./range-records";
export type { RecordingRecord } from "./recordings-records";
export type {
	SampleCallRecord,
	SampleHead,
	SampleRecord,
} from "./samples-records";
export { eachNamespace, runIdsOf, seedTemplated } from "./seed-templated";
export type {
	CheckpointStateRecord,
	CustomEventRecord,
	GraphSchemasRecord,
	TaskIoRecord,
} from "./state-records";
export { isSameChannel } from "./state-records";
export type { StorePurge, StorePurgeScope } from "./store-purge";
export type { HomeSummary } from "./summary-at";
export { numberedIn, versionNumbersOf, withStopped } from "./version-numbers";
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

interface RunRef {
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

type RunCreation = Omit<RunRow, "status" | "startedAt" | "recording"> &
	Partial<Pick<RunRow, "status" | "startedAt">>;

type RunChange = Partial<
	Pick<
		RunRow,
		| "status"
		| "threadStatus"
		| "endedAt"
		| "interrupt"
		| "error"
		| "values"
		| "lastEventId"
	>
>;

type ActivityEntry = Omit<ActivityRow, "seq" | "at">;

interface RecordsOptions {
	/** The records' time, injected so a test can pin it. */
	clock: () => Date;
	/** Where `.graph-bench` lives; the user's home by default. */
	home?: string;
}

/** What an experiment is made of, under today's names; an older schema's, some under names of its own, are dropped. */
const EXPERIMENT_TABLES = [
	"cases",
	"experiments",
	"experiment_samples",
	"comparisons",
	"judgements",
	"calibration_draws",
	"decisions",
	"versions",
	"samples",
	"sample_calls",
];
/** What an upgrade from before schema 12 drops: every experiment, its cases, made anew from the runs, and the drafts. */
const DROPPED_EXPERIMENT_TABLES = [
	...EXPERIMENT_TABLES,
	"experiment_setups",
	"sample_questions",
	"experiment_events",
	"experiment_versions",
	"comparison_pairs",
	"verdicts",
	"calibrations",
	"grades",
];

const RECORDS_PURGED_TABLES = [
	"runs",
	"tasks",
	"checkpoints",
	"activity",
	"calls",
	"labs",
	"variants",
	"tries",
	"reads",
	"state_blobs",
	"checkpoint_states",
	"task_io",
	"custom_events",
	"graph_schemas",
	"captured_calls",
	"recordings",
	...EXPERIMENT_TABLES,
];

/** The store capture's tables (T95) and the graphs' definitions: `purge --all` empties them too; not in
 * `RECORDS_PURGED_TABLES`, which an upgrade from before schema 8 reads, when they did not exist. */
const STORE_TABLES = [
	"entries",
	"store_ops",
	"snapshots",
	"items",
	"outside_reads",
	"graph_structures",
];

/** The tables an upgrade from `schema` drops or clears: copied first, whatever opens the records. */
const lostFrom = (schema: number): readonly string[] => [
	...(schema < 12 ? DROPPED_EXPERIMENT_TABLES : []),
	...(schema < 8 ? RECORDS_PURGED_TABLES : []),
];

/** The records of the project `folder` names, copied when its upgrade would lose rows; `open` does it itself too. */
const copyBeforeUpgradeOf = (
	folder: string,
	options: { home?: string } = {},
): UpgradeCopy | undefined =>
	copyBeforeUpgrade(recordsPath(folder, options.home), lostFrom);

/** What the dropped replays and questions cost since `day` began, kept as a sum: the day's budget counts it still. */
function keepWhatWasSpent(database: Database, day: string): void {
	const isThere = (table: string) =>
		database.query(`PRAGMA table_info(${table})`).all().length > 0;
	const dollars = ["samples", "sample_questions"]
		.filter(isThere)
		.reduce(
			(sum, table) =>
				sum +
				(database
					.query<{ dollars: number }, [string]>(
						`SELECT TOTAL(cost) AS dollars FROM ${table} WHERE at >= ?`,
					)
					.get(day)?.dollars ?? 0),
			0,
		);
	if (!dollars) return;
	const kept = JSON.parse(
		database
			.query<{ value: string }, [string]>(
				"SELECT value FROM meta WHERE key = ?",
			)
			.get(SPENT_UNKEPT_KEY)?.value ?? "{}",
	);
	const today = kept.day === day ? kept : { day };
	// added to what was counted already (T25); one transaction with the drop, so a rerun finds none of them
	database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
		SPENT_UNKEPT_KEY,
		JSON.stringify({
			...today,
			experiments: (today.experiments ?? 0) + dollars,
		}),
	]);
}

/** The last number a table gave its rows, whatever became of them; none for one that numbers nothing. */
function lastNumberIn(database: Database, table: string): number | undefined {
	const isNumbered = database
		.query<{ name: string }, []>(`PRAGMA table_info(${table})`)
		.all()
		.some(({ name }) => name === "n");
	const given = database
		.query<{ seq: number }, [string]>(
			"SELECT seq FROM sqlite_sequence WHERE name = ?",
		)
		.get(table)?.seq;
	const newest = isNumbered
		? database
				.query<{ n: number | null }, []>(`SELECT MAX(n) AS n FROM ${table}`)
				.get()?.n
		: undefined;
	return Math.max(given ?? 0, newest ?? 0) || undefined;
}

/**
 * The experiments of an older schema dropped, whatever build made them, and their cases, which `start` makes anew from the
 * runs: none is read, and the copy made first holds them.
 * Two things of theirs go on. Dollars they spent stay spent: the cap is the project's, and no one gave it anew. And the
 * next experiment and the next comparison take the number after the last, as its report and its judges' files stand
 * under it.
 */
function dropOlderExperiments(
	database: Database,
	upgrade: Omit<ExperimentsDropped, "count">,
): void {
	keepWhatWasSpent(database, localDayOf(new Date(upgrade.at)).startedAt);
	// what was dropped is said where one of them was open (the page's gone notice)
	const count = database
		.query<{ name: string }, []>(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'experiments'",
		)
		.get()
		? (database
				.query<{ count: number }, []>(
					"SELECT COUNT(*) AS count FROM experiments",
				)
				.get()?.count ?? 0)
		: 0;
	if (count)
		database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
			EXPERIMENTS_DROPPED_KEY,
			JSON.stringify({ ...upgrade, count }),
		]);
	const lastOf = ["experiments", "comparisons"].map(
		(table) => [table, lastNumberIn(database, table)] as const,
	);
	for (const table of DROPPED_EXPERIMENT_TABLES)
		database.run(`DROP TABLE IF EXISTS ${table}`);
	for (const [table, last] of lastOf)
		if (last)
			database.run("INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)", [
				table,
				last,
			]);
	// a version's folder is made ready from nothing: what was copied there was told by the rows that went
	database.run("DELETE FROM meta WHERE key LIKE 'ready:%'");
	// no line goes on with what is gone
	for (const mark of Object.values(LINE_MARKS))
		database.run("DELETE FROM meta WHERE key = ?", [mark]);
}

/** What the bench recorded before blocks: cleared on the upgrade to schema 8, servers and graphs kept, one Activity row saying so. */
export const CLEARED_BEFORE_BLOCKS =
	"recordings made before blocks were cleared by this upgrade (records schema 8)";

function clearBeforeBlocks(database: Database, at: string) {
	for (const table of RECORDS_PURGED_TABLES)
		database.run(`DELETE FROM ${table}`);
	database.run("DELETE FROM blocks");
	forgetRecentBlocks(database);
	database.run(
		"INSERT INTO activity (at, kind, act, text) VALUES (?, 'event', 0, ?)",
		[at, CLEARED_BEFORE_BLOCKS],
	);
	database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
		"blocks_cleared_at",
		at,
	]);
}

/** The space freed rows leave in the file, given back to the disk (a clear's or a purge's end): the WAL folded in, then one VACUUM. Best effort: a reader holding the file makes it wait for the next purge. */
function reclaimSpace(database: Database): boolean {
	try {
		database.run("PRAGMA wal_checkpoint(TRUNCATE)");
		database.run("VACUUM");
		database.run("PRAGMA wal_checkpoint(TRUNCATE)");
		return true;
	} catch {
		return false;
	}
}

const asJson = (value: unknown) =>
	value === undefined ? null : JSON.stringify(value);
const fromJson = (text: string | null) =>
	text === null ? undefined : (JSON.parse(text) as unknown);
const orUndefined = <T>(value: T | null) =>
	value === null ? undefined : value;

function recordsPath(folder: string, home?: string): string {
	return join(
		benchHomeOf(home),
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
}

/** Refuses records written by a newer gbench, for the writer and the reader alike (see-graph#D10). */
function refuseNewer(database: Database, path: string) {
	if ((storedSchema(database) ?? 0) > RECORDS_SCHEMA_VERSION)
		throw new RecordsTooNew(path);
}

const storedSchema = (database: Database): number | undefined =>
	database
		.query<{ version: number }, []>("SELECT version FROM schema_version")
		.get()?.version;

/** The writer's side (c1-F9): the version table made and stamped once, refused if newer, an older one upgraded in place (calls#D10): its tables are created after, all `IF NOT EXISTS`. Returns the version found, undefined for a new database. */
function createVersion(database: Database, path: string): number | undefined {
	database.run(
		"CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)",
	);
	refuseNewer(database, path);
	const stored = storedSchema(database);
	if (stored === undefined)
		database.run("INSERT INTO schema_version (version) VALUES (?)", [
			RECORDS_SCHEMA_VERSION,
		]);
	// an older version is stamped last, once its upgrade has committed (`open`): a crash leaves it to run again
	return stored;
}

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

const runChangeColumns: Record<keyof RunChange, string> = {
	status: "status",
	threadStatus: "thread_status",
	endedAt: "ended_at",
	interrupt: "interrupt",
	error: "error",
	values: "run_values",
	lastEventId: "last_event_id",
};
const jsonChanges = new Set<keyof RunChange>(["interrupt", "values"]);

function readsOf(
	database: Database,
	at: CheckoutOf,
	path: string,
	clock: () => Date = () => new Date(),
) {
	const folder = at.project;
	const blocks = blocksOf(database);
	const entryReads = entryReadsOf(database);
	const keptUntilChanged = keptUntilChangedOf(database);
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
		/** The newest Activity seq, 0 when none. */
		seq: newestSeq,
		/** Changes on every write, this connection's (`total_changes()`) or another's (`PRAGMA data_version`): the live feed's trigger (see-graph#D25). */
		changeMark: (): string => changeMarkOf(database),
		/** P-2: a read a view repeats, made once until what it is read from is written (`records/change-topics.ts`). */
		keptUntilChanged,
		/** G-2: what a topic's writes stand at (`records/change-topics.ts`). */
		markOf: (topic: ChangeTopic): string => markOfTopic(database, topic),
		/** Moves with what experiment `n` alone is read from. */
		markOfExperiment: (n: number): string => markOfExperiment(database, n),
		calls: callReadsOf(database),
		captured: capturedCallReadsOf(database),
		state: stateReadsOf(database),
		range: rangeReadsOf(database),
		...entryReads,
		/** Each graph's definition, as its server or its app drew it. */
		structures: graphStructuresOf(database),
		/** What the capture hooks said went wrong or fell short (T101). */
		hookStatuses: hookStatusesOf(database),
		/** A graph's pool (store-capture §3a). */
		poolOf: (graph: string) => poolOf(database, graph),
		...recordingReadsOf(database, at),
		...labReadsOf(database),
		...versionReadsOf(database),
		...caseReadsOf(database),
		...sampleReadsOf(database),
		...experimentReadsOf(database),
		...setupReadsOf(database),
		...comparisonReadsOf(database),
		...calibrationReadsOf(database),
		...decisionReadsOf(database),
		...runDollarsReadsOf(database),
		meta: {
			get: (key: string): string | undefined =>
				database
					.query<{ value: string }, [string]>(
						"SELECT value FROM meta WHERE key = ?",
					)
					.get(key)?.value,
		},
		close: () => database.close(),
	};
}

/**
 * What a project's records give whoever only reads them, a stopped project's on the index too; those a bench holds open
 * are one, and more. A function typed on it writes nothing, unless `Records.canWrite` says it may (F8).
 */
export type RecordsReader = ReturnType<typeof readsOf>;

function open(folder: string, options: RecordsOptions) {
	const path = recordsPath(folder, options.home);
	const projectFolder = join(path, "..");
	mkdirSync(projectFolder, { recursive: true, mode: 0o700 });
	restrictToOwner(projectFolder, 0o700);
	const copied = copyBeforeUpgrade(path, lostFrom);
	const database = new Database(path, { create: true, strict: true });
	restrictToOwner(path, 0o600);
	let foundVersion: number | undefined;
	try {
		database.run(`PRAGMA busy_timeout = ${RECORDS_BUSY_TIMEOUT_MS}`);
		database.run("PRAGMA journal_mode = WAL");
		// G-2: under WAL a commit syncs at the checkpoint, never on each write; a crash keeps the database whole, losing at most
		// the last commits, which the intake reads again from the capture files
		database.run("PRAGMA synchronous = NORMAL");
		foundVersion = createVersion(database, path);
	} catch (error) {
		database.close();
		throw error;
	}
	// runs-cases-waves#D12: every experiment made before schema 12; runs, calls, recordings and labs stay
	if (foundVersion !== undefined && foundVersion < 12) {
		const fromSchema = foundVersion;
		database.transaction(() =>
			dropOlderExperiments(database, {
				at: options.clock().toISOString(),
				fromSchema,
				toSchema: RECORDS_SCHEMA_VERSION,
				...(copied ? { copy: copied.path } : {}),
			}),
		)();
	}
	database.run(RECORDS_TABLES);
	casesKeyedByGraph(database, CASES_TABLE);
	database.run(ENTRIES_TABLES);
	database.run(HOOK_STATUSES_TABLE);
	database.run(GRAPH_STRUCTURES_TABLE);
	database.run(SETUPS_TABLE);
	database.run(RUN_DOLLARS_TABLE);
	database.run(TABLE_MARKS);
	const added = addMissingColumns(database);
	// a recording made before its checkout was named is the project folder's
	if (added.has("recordings.checkout"))
		database.run("UPDATE recordings SET checkout = ?", [folder]);
	makeCheckoutTables(database, folder);
	// after the columns: an index names some of them
	database.run(RECORDS_INDEXES);
	database.run(ROOT_MARKS);
	database.run(COMPARISON_MARKS);
	casesListedOnce(database);
	const now = () => options.clock().toISOString();
	// One format only (recording-storage#1241): the clear and the version's stamp commit together, the stamp last, so a
	// crash before it leaves an older version whose clear runs again at the next open; the tables and columns above are
	// made `IF NOT EXISTS`, so they run again too.
	const clearedBeforeBlocks = foundVersion !== undefined && foundVersion < 8;
	if (foundVersion !== undefined && foundVersion < RECORDS_SCHEMA_VERSION)
		database.transaction(() => {
			if (clearedBeforeBlocks) clearBeforeBlocks(database, now());
			database.run("UPDATE schema_version SET version = ?", [
				RECORDS_SCHEMA_VERSION,
			]);
		})();
	if (clearedBeforeBlocks) reclaimSpace(database);
	const blocks = blocksOf(database);
	const reads = readsOf(
		database,
		{ checkout: folder, project: folder },
		path,
		options.clock,
	);
	const capturedWrites = capturedCallWritesOf(database);
	/** What each checkout writes as its own; every other write is the project's. */
	const writesAt = (checkout: string) => {
		const at = { checkout, project: folder };
		return {
			...attachedWritesOf(database, at, now),
			...recordingWritesOf(database, now, at),
			captured: capturedWrites,
			runs: {
				...reads.runs,
				/** The run belongs to its checkout's open recording (recording#D2). */
				create: (run: RunCreation) => {
					database.run(
						`INSERT INTO runs (graph_id, name, thread_id, run_id, started_by, by_bench, label, input,
							worktree, commit_sha, status, thread_status, started_at, ended_at, interrupt, error, run_values, last_event_id, recording, started_at_node, case_name, config, branch)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						[
							run.graphId,
							run.name,
							run.threadId,
							run.runId,
							run.startedBy,
							run.byBench ? 1 : 0,
							run.label ?? null,
							blocks.store(run.input),
							run.worktree,
							run.commit,
							run.status ?? "pending",
							run.threadStatus ?? null,
							run.startedAt ?? now(),
							run.endedAt ?? null,
							asJson(run.interrupt),
							run.error ?? null,
							blocks.store(run.values),
							run.lastEventId ?? null,
							currentRecordingId(database) ?? null,
							run.startedAtNode ?? null,
							run.caseName ?? null,
							asJson(run.config),
							run.branch ?? null,
						],
					);
				},
				update: (run: RunRef, change: RunChange) => {
					const keys = (Object.keys(change) as (keyof RunChange)[]).filter(
						(key) => key in runChangeColumns,
					);
					if (keys.length === 0) return;
					database.run(
						`UPDATE runs SET ${keys.map((key) => `${runChangeColumns[key]} = ?`).join(", ")} WHERE graph_id = ? AND name = ?`,
						[
							...keys.map((key) =>
								key === "values"
									? blocks.store(change[key])
									: jsonChanges.has(key)
										? asJson(change[key])
										: ((change[key] as string | undefined) ?? null),
							),
							run.graphId,
							run.name,
						],
					);
				},
			},
		};
	};
	const project = {
		...reads,
		...writesAt(folder),
		tasks: {
			...reads.tasks,
			add: (run: RunRef, task: Omit<RunTask, "endedAt" | "error">) => {
				database.run(
					"INSERT OR IGNORE INTO tasks (graph_id, run_name, namespace, node, task_id, step, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					[
						run.graphId,
						run.name,
						task.namespace,
						task.node,
						task.taskId,
						task.step,
						task.startedAt,
					],
				);
			},
			end: (
				run: RunRef,
				taskId: string,
				/** No `endedAt` where nothing told when. */
				ending: { endedAt?: string; error?: string },
			) => {
				database.run(
					"UPDATE tasks SET ended_at = ?, error = ? WHERE graph_id = ? AND run_name = ? AND task_id = ?",
					[
						ending.endedAt ?? null,
						ending.error ?? null,
						run.graphId,
						run.name,
						taskId,
					],
				);
			},
		},
		checkpoints: {
			...reads.checkpoints,
			add: (run: RunRef, checkpoint: RunCheckpoint) => {
				database.run(
					"INSERT OR IGNORE INTO checkpoints (graph_id, run_name, namespace, checkpoint_id, parent_id, step, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					[
						run.graphId,
						run.name,
						checkpoint.namespace,
						checkpoint.checkpointId,
						checkpoint.parentId ?? null,
						checkpoint.step,
						checkpoint.createdAt ?? NO_TIME,
					],
				);
			},
		},
		activity: {
			...reads.activity,
			/** Returns the row's seq. */
			add: (entry: ActivityEntry): number =>
				Number(
					database.run(
						"INSERT INTO activity (at, kind, act, graph_id, run, lab, mark, command, text, said_by_verb) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
						[
							now(),
							entry.kind,
							entry.act ? 1 : 0,
							entry.graphId ?? null,
							entry.run ?? null,
							entry.lab ?? null,
							entry.mark === undefined ? null : (entry.mark ?? ""),
							entry.command ?? null,
							entry.text,
							entry.saidByVerb ? 1 : null,
						],
					).lastInsertRowid,
				),
			/** T151b: each line said once that no row holds yet made a row, at when it was said: the page's for good. */
			addSaidOnce: () =>
				takeSaidForActivity(
					dirname(path),
					database.transaction((notices: SaidOnceNotice[]) => {
						for (const said of notices)
							database.run(
								"INSERT INTO activity (at, kind, act, text) VALUES (?, 'event', 0, ?)",
								[said.at, said.text],
							);
					}),
				),
		},
		calls: callWritesOf(database),
		state: stateWritesOf(database, now),
		entries: { ...reads.entries, ...entryWritesOf(database).entries },
		...labWritesOf(database, now),
		...versionWritesOf(database, now),
		...caseWritesOf(database, now),
		...sampleWritesOf(database, now),
		...experimentWritesOf(database, now),
		...setupWritesOf(database),
		...comparisonWritesOf(database, now),
		...calibrationWritesOf(database, now),
		...decisionWritesOf(database, now),
		...runDollarsWritesOf(database),
		/** T92: `work`'s writes all made or none, as a gather carries a checkout's spend with its journal. */
		transaction: <T>(work: () => T): T => database.transaction(work)(),
		/** `gbench purge --all` (capture-hook#D14): every record of this folder but the servers and graphs it is attached to; the capture files' offsets stay, so a purged call is never read again. */
		purgeEverything: () => {
			database
				.transaction(() => {
					for (const table of [...RECORDS_PURGED_TABLES, ...STORE_TABLES])
						database.run(`DELETE FROM ${table}`);
					blocks.sweep();
				})
				.immediate();
			reclaimSpace(database);
		},
		/** Purge older than, its select (index slice #1242 §5.2): the runs before the cutoff and their labs; nothing deleted. */
		runsBefore: (cutoff: Date) => runsBefore(database, cutoff),
		/** What a purge of these runs, or of all, leaves whole. */
		runsKeptForCases: (runIds?: readonly string[]) =>
			runsKeptForCases(database, runIds),
		/** Purge older than, its delete (§5.3): every row of those runs in one transaction, the sweeps inside it, then the space reclaimed. */
		deleteRuns: (runs: RunKey[]) => {
			const deleted = deleteRuns(database, blocks, runs);
			reclaimSpace(database);
			return deleted;
		},
		/** `purge exp:<n>` (T59b): the experiment and its own rows, the blocks no frame holds since swept, the space reclaimed. */
		deleteExperiment: (n: number) => {
			const deleted = deleteExperiment(database, n);
			blocks.sweep();
			reclaimSpace(database);
			return deleted;
		},
		/** T95: the store rows of a purge's roots (those a case or a sample needs kept), then the items no snapshot holds. */
		purgeStore: (scope: StorePurgeScope, itemsInUse?: ReadonlySet<string>) => {
			// a run that stays loses rows, and a range looks again only at a run that gained some
			forgetMemory({ project: { recordsFolder: dirname(path) } }, "range");
			return purgeStore(database, scope, itemsInUse);
		},
		/** True when this open cleared what was recorded before blocks (the upgrade to schema 8): its files go too (the instance's start). */
		clearedBeforeBlocks,
		/** T101, at the instance's start: the cases kept with no seed seeded once from their recorded reads, said once; the
		 * tags then run again on them, their seed's hash changed (T52's path). */
		saySeedsFromReadsOnce: () => {
			const seeded = seedsFromReadsOnce(database);
			if (seeded)
				sayOnce(
					dirname(path),
					`${seeded} app case${seeded === 1 ? "" : "s"} seeded from their recorded reads`,
				);
			// T115: a not-hermetic flag only a missing seed raised goes once the seed holds what its read found
			const hermetic = hermeticFromSeedsOnce(database);
			if (hermetic)
				sayOnce(
					dirname(path),
					`${hermetic} case${hermetic === 1 ? "" : "s"} no longer not hermetic: ${hermetic === 1 ? "its read found" : "their reads found"} what the seed rebuilt from the reads holds, no other writer`,
				);
		},
		/** The freed space given back to the disk after a purge; false when a reader held the file. */
		reclaimSpace: () => reclaimSpace(database),
		/** The blocks no frame references deleted (a purge's sweep, recording-storage#1241); returns how many went. */
		sweepBlocks: () => blocks.sweep(),
		meta: {
			...reads.meta,
			set: (key: string, value: string) => {
				database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
					key,
					value,
				]);
			},
		},
	};
	viewMakers.set(project, (checkout) => ({
		...project,
		project: readsOf(database, { checkout, project: folder }, path).project,
		...writesAt(checkout),
	}));
	return project;
}

export type Records = ReturnType<typeof open>;

/** How a project's records make the view of one checkout, and each view's project. */
const viewMakers = new WeakMap<object, (checkout: string) => unknown>();
const projectOfView = new WeakMap<object, Records>();

/** The project's records themselves: what its checkouts share in memory (names given, sends in flight) is kept by them. */
const ofProject = (records: Records): Records =>
	projectOfView.get(records) ?? records;

/** Each checkout's view, made once: the watches ask for every checkout's each second (T19). */
const viewsOfProject = new WeakMap<object, Map<string, Records>>();

/** The same records as one checkout sees them: its own servers, record switch and capture folder, its runs its own. */
function at(records: Records, checkout: string): Records {
	const project = ofProject(records);
	const views = viewsOfProject.get(project) ?? new Map<string, Records>();
	viewsOfProject.set(project, views);
	const kept = views.get(checkout);
	if (kept) return kept;
	const view = viewMakers.get(project)?.(checkout) as Records;
	projectOfView.set(view, project);
	views.set(checkout, view);
	return view;
}

/** A database opened read-only, refused when a newer gbench wrote it; null when there is none. */
function readDatabase(path: string, of: CheckoutOf): RecordsReader | null {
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
	return readsOf(database, of, path);
}

/** Read-only (doctor, with no instance running); null when the folder has no records yet. */
const read = (
	folder: string,
	options: { home?: string; checkout?: string } = {},
): RecordsReader | null =>
	readDatabase(recordsPath(folder, options.home), {
		checkout: options.checkout ?? folder,
		project: folder,
	});

/**
 * A project's records by its home's folder, read-only: no git asked, its own folder gone or not. None of an older schema:
 * the experiments they hold are not read, and go once their bench opens them.
 */
function readHome(homeDir: string, folder: string): RecordsReader | null {
	const held = heldAt(homeDir);
	if (held && held.schema < RECORDS_READ_FROM_SCHEMA) return null;
	return readDatabase(join(homeDir, "records.sqlite"), {
		checkout: folder,
		project: folder,
	});
}

/**
 * What `reading` takes from the records of the project `folder` belongs to, as its checkout sees them; undefined when it
 * has none yet. Closed at once: a connection a command leaves open is closed by its end, which keeps the bench from
 * writing for seconds.
 */
function readFor<T>(
	folder: string,
	options: { home?: string },
	reading: (records: RecordsReader) => T,
): T | undefined {
	const records = read(mainFolderOf(folder), { ...options, checkout: folder });
	if (!records) return undefined;
	try {
		return reading(records);
	} finally {
		records.close();
	}
}

/** The project's records folder, for a caller with no records open (a CLI saying what its start did, T151b). */
function recordsFolderOf(
	folder: string,
	options: { home?: string } = {},
): string {
	return dirname(recordsPath(mainFolderOf(folder), options.home));
}

/** The folder the hook is told as `GBENCH_CAPTURE_DIR`, for a caller with no records open (capture-hook#D5): the project's. */
function captureFolder(
	folder: string,
	options: { home?: string } = {},
): string {
	return join(recordsFolderOf(folder, options), "capture");
}

/** Whether these are open for writing: the project's bench holds them, no mere reader. */
const canWrite = (records: RecordsReader): records is Records =>
	"transaction" in records;

/** The records for reading many runs: what the hooks wrote is taken in once before it, never again before each run. */
const readerOf = (records: Records): RecordsReader => {
	const { transaction: _writes, ...reader } = records;
	return reader;
};

export const Records = {
	open,
	canWrite,
	readerOf,
	at,
	/** Several experiments open at once: the records as the one open in a place sees them (experiment-place.ts). */
	inPlace,
	inEveryPlace,
	forExperiment,
	placeOf,
	placeOfFile,
	wholeOf,
	ofProject,
	memoryOf,
	forgetMemory,
	read,
	readHome,
	readFor,
	recordsFolderOf,
	captureFolder,
	copyBeforeUpgrade: copyBeforeUpgradeOf,
	/** The upgrade the project's records' next open makes, as words (`10 → 11`); undefined when they are current. */
	pendingUpgrade: (folder: string): string | undefined => {
		const schema = heldAt(dirname(recordsPath(folder)))?.schema;
		return schema !== undefined && schema < RECORDS_SCHEMA_VERSION
			? `${schema} → ${RECORDS_SCHEMA_VERSION}`
			: undefined;
	},
	upgradeCopiesIn,
	summaryAt,
	/** Whether a project home holds nothing a person would lose (T63): no run, experiment, lab, spend or capture. */
	holdsNothingAt,
	worktreeUsesAt,
	/** The project's name, as its own records say it. */
	displayName: projectDisplayName,
	folderInRepository,
	/** The folder naming the records of the project `folder` belongs to: the same folder in the main checkout (T15b). */
	keyOf: mainFolderOf,
	earlierBenchesOf: (key: string, options: { home?: string } = {}) =>
		earlierBenchesOf(key, benchHomeOf(options.home)),
	gatherCheckouts: (
		key: string,
		options: RecordsOptions,
		carrySpend: (from: Records, into: Records) => void,
		retireCaptureFolder: (folder: string) => void,
		dropVersionsFolder: (folder: string) => number,
	) =>
		gatherOrPaused(() =>
			gatherCheckouts(
				key,
				benchHomeOf(options.home),
				(folder) => open(folder, options),
				{ carrySpend, retireCaptureFolder, dropVersionsFolder },
				options.clock(),
			),
		),
	tellSharedRootHome: (
		key: string,
		options: { home?: string },
		sharedRoot: string,
		hubUrl: string | undefined,
	) => tellSharedRootHome(key, benchHomeOf(options.home), sharedRoot, hubUrl),
	/** T63: the other homes that hold nothing, removed at a start, said once in the key's. */
	dropEmptyHomes: (
		key: string,
		options: { home?: string },
		dropVersionsFolder: (folder: string) => number,
	) => dropEmptyHomes(key, benchHomeOf(options.home), dropVersionsFolder),
	/** T56, T59a, T151b: what the bench did on its own, said by the first bare gbench or doctor; undefined after. */
	takeSaidByAnyAnswer,
	takeSaidOnce,
	keepCommand,
	keptCommands,
	commandsMark,
	dropOldCommands,
	forgetCommands,
	sayOnce,
	sayInActivity,
	/** T151b: the page banner's notices of the last day, never taken. */
	recentSaidOnce,
	checkoutCopiesOf,
	labsBeforeBlocksOf,
	/** T63: the copies the bench keeps of the records, a gather's and an upgrade's, and when each goes. */
	copyFoldersIn,
	copiesKeptUntil,
	dropExpiredCopies,
	dropRegenerableInCopies,
};
