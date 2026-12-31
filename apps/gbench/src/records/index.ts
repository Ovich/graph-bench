// The project's records (see-graph#D10): one SQLite database per folder, the instance its only writer.
// Hides SQLite, the schema and its version, the records' id and path, and the project's display name.

import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
	ActivityRow,
	ExperimentsDropped,
	RunCheckpoint,
	RunTask,
	SaidOnceNotice,
} from "@graph-bench/contracts";
import { benchHomeOf } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";
import { localDayOf } from "../lib/local-time";
import { restrictToOwner } from "../lib/owner-only-access";
import { mainFolderOf } from "../lib/repository";
import { blocksOf, forgetRecentBlocks } from "./blocks";
import { calibrationWritesOf } from "./calibrations-records";
import { callWritesOf } from "./calls-records";
import { capturedCallWritesOf } from "./captured-calls-records";
import { ROOT_MARKS } from "./case-hashes";
import { casesKeyedByGraph, caseWritesOf } from "./cases-records";
import { TABLE_MARKS } from "./change-topics";
import { attachedWritesOf, makeCheckoutTables } from "./checkout-records";
import { COMPARISON_MARKS, comparisonWritesOf } from "./comparisons-records";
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
import { decisionWritesOf } from "./decisions-records";
import { ENTRIES_TABLES, entryWritesOf } from "./entries-records";
import {
	casesListedOnce,
	deleteExperiment,
	experimentWritesOf,
} from "./experiments-records";
import { countForgotten } from "./forgotten";
import { NOW_TABLE, nowWritesOf } from "./now-records";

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
	placesAsKept,
	wholeOf,
} from "./experiment-place";
import {
	dropEmptyHomes,
	earlierBenchesOf,
	gatherCheckouts,
	gatherOrPaused,
	tellSharedRootHome,
} from "./gather-checkouts";
import {
	GRAPH_STRUCTURES_TABLE,
	graphStructureWritesOf,
} from "./graph-structures";
import { hermeticFromSeedsOnce } from "./hermetic-from-seeds";
import { HOOK_STATUSES_TABLE, hookStatusWritesOf } from "./hook-statuses";
import {
	checkoutCopiesOf,
	copiesKeptUntil,
	copyFoldersIn,
	dropExpiredCopies,
	dropRegenerableInCopies,
	labsBeforeBlocksOf,
} from "./kept-copies";
import { labWritesOf } from "./labs-records";
import { forgetMemory, memoryOf } from "./project-memory";
import { folderInRepository, projectDisplayName } from "./project-name";
import { deleteRuns, type RunKey, runsBefore } from "./purge-before";
import {
	openReader,
	type RecordsReader,
	type RunRef,
	type RunRow,
	readsOf,
	refuseNewer,
	storedSchema,
} from "./reader";
import { currentRecordingId, recordingWritesOf } from "./recordings-records";
import {
	addMissingColumns,
	CASES_TABLE,
	RECORDS_INDEXES,
	RECORDS_TABLES,
} from "./records-schema";
import { RUN_DOLLARS_TABLE, runDollarsWritesOf } from "./run-dollars-records";
import { runsKeptForCases } from "./runs-kept-for-cases";
import {
	recentSaidOnce,
	sayInActivity,
	sayOnce,
	takeSaidByAnyAnswer,
	takeSaidForActivity,
	takeSaidOnce,
} from "./said-once";
import { sampleWritesOf } from "./samples-records";
import { seedsFromReadsOnce } from "./seeds-from-reads";
import { SETUPS_TABLE, setupWritesOf } from "./setups-records";
import { APP_STARTED_BY, SEEDED_STARTED_BY } from "./starters";
import { stateWritesOf } from "./state-records";
import { purgeStore, type StorePurgeScope } from "./store-purge";
import {
	heldAt,
	holdsNothingAt,
	summaryAt,
	worktreeUsesAt,
} from "./summary-at";
import { NO_TIME } from "./task-times";

export {
	isHookRun,
	type RecordsReader,
	RecordsTooNew,
	type RunCountOfGraph,
	type RunFacts,
	type RunHead,
	type RunListingRow,
	type RunRow,
	runOriginOf,
} from "./reader";
export { APP_STARTED_BY, NO_TIME, SEEDED_STARTED_BY };

import { versionWritesOf } from "./versions-records";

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
export type {
	BenchNow,
	HeldNow,
	LabNow,
	LineStep,
	UnderwayNow,
} from "./now-records";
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
function recordsPath(folder: string, home?: string): string {
	return join(
		benchHomeOf(home),
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
}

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
	database.run(NOW_TABLE);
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
	const reads = readsOf(database, { checkout: folder, project: folder }, path, {
		clock: options.clock,
		isBenchUp: true,
	});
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
		structures: graphStructureWritesOf(database),
		hookStatuses: hookStatusWritesOf(database),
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
		...nowWritesOf(database),
		/** T92: `work`'s writes all made or none, as a gather carries a checkout's spend with its journal. */
		transaction: <T>(work: () => T): T => database.transaction(work)(),
		/** `gbench purge --all` (capture-hook#D14): every record of this folder but the servers and graphs it is attached to; the capture files' offsets stay, so a purged call is never read again. */
		purgeEverything: () => {
			database
				.transaction(() => {
					for (const table of [...RECORDS_PURGED_TABLES, ...STORE_TABLES])
						database.run(`DELETE FROM ${table}`);
					blocks.sweep();
					countForgotten(database);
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

/** Read-only (doctor, with no instance running); null when the folder has no records yet. */
const read = (
	folder: string,
	options: { home?: string; checkout?: string } = {},
): RecordsReader | null =>
	openReader(recordsPath(folder, options.home), {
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
	return openReader(join(homeDir, "records.sqlite"), {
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
	placesAsKept,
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
