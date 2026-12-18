// The project's records (see-graph#D10): one SQLite database per folder, the instance its only writer.
// Hides SQLite, the schema and its version, the records' id and path, and the project's display name.
import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
	ActivityRow,
	AgentServerState,
	ExperimentAct,
	GraphMark,
	GraphServingState,
	ReachabilityState,
	RunCheckpoint,
	RunInterrupt,
	RunStatus,
	RunTask,
} from "@graph-bench/contracts";
import { benchHomeOf } from "../lib/bench-home";
import { folderHash } from "../lib/folder-hash";
import { restrictToOwner } from "../lib/owner-only-access";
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
import { caseReadsOf, caseWritesOf } from "./cases-records";
import { comparisonReadsOf, comparisonWritesOf } from "./comparisons-records";
import { RECORDS_BUSY_TIMEOUT_MS, RECORDS_SCHEMA_VERSION } from "./consts";
import { experimentReadsOf, experimentWritesOf } from "./experiments-records";
import { gradesOf } from "./grades-records";
import { broughtForward, changeMarkOf, keptUntilWrite } from "./kept-readings";
import { labReadsOf, labWritesOf } from "./labs-records";
import { judgeLinesByCriterion, pairsByCriterion } from "./pairs-by-criterion";
import { projectDisplayName } from "./project-name";
import { deleteRecordings, recordingsBefore } from "./purge-before";
import {
	currentRecordingId,
	recordingReadsOf,
	recordingWritesOf,
} from "./recordings-records";
import { RECORDS_INDEXES, RECORDS_TABLES } from "./records-schema";
import { sampleReadsOf, sampleWritesOf } from "./samples-records";
import { stateReadsOf, stateWritesOf } from "./state-records";
import { summaryAt } from "./summary-at";
import { versionReadsOf, versionWritesOf } from "./versions-records";

export type {
	CalibrationRecord,
	CalibrationSkipRecord,
} from "./calibrations-records";
export type { CallChange, CallCreation, CallRecord } from "./calls-records";
export type {
	CapturedCallCreation,
	CapturedCallRecord,
} from "./captured-calls-records";
export type {
	CaseParent,
	CaseRecord,
	CaseSet,
} from "./cases-records";
export type {
	CheckMark,
	ComparisonRecord,
	ComparisonSetup,
	PairRecord,
	PairSide,
	RanScript,
	RetestAgreement,
	SingleGrade,
	SingleGraderFiles,
} from "./comparisons-records";
export { isJudged } from "./comparisons-records";
export type {
	ExperimentEventRecord,
	ExperimentRecord,
	VerdictRecord,
} from "./experiments-records";
export type { GradeRecord, GradeTarget } from "./grades-records";
export {
	gradeCountLines,
	gradeLine,
	gradesOfTarget,
	roundGradeCounts,
	roundGradeLine,
} from "./grades-records";
export type {
	LabRecord,
	ReadRecord,
	SentSettings,
	TryRecord,
	VariantRecord,
} from "./labs-records";
export { importedWhy, isImportedWhy } from "./labs-records";
export type {
	DeletedRecordings,
	RecordingsBefore,
	RunKey,
} from "./purge-before";
export type { RecordingRecord } from "./recordings-records";
export type { SampleCallRecord, SampleRecord } from "./samples-records";
export type {
	CheckpointStateRecord,
	CustomEventRecord,
	GraphSchemasRecord,
	TaskIoRecord,
} from "./state-records";
export type { HomeSummary } from "./summary-at";
export type {
	VersionAdding,
	VersionFileChange,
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

type ServerLanguage = "js" | "python";

/** How a server was first attached (field-019#D7): the URL given to gbench, the start probe, or `gbench attach`. */
export type AttachSource = NonNullable<AgentServerState["attachedBy"]>;

interface ServerRow {
	url: string;
	language: ServerLanguage;
	state: ReachabilityState;
	since: string;
	/** When it was first attached; absent for a row from before 0.1.9. */
	attachedAt?: string;
	attachedBy?: AttachSource;
}

/** The `servers` table's row as SQLite returns it. */
interface StoredServerRow {
	url: string;
	language: ServerLanguage;
	state: ReachabilityState;
	since: string;
	attached_at: string | null;
	attached_by: AttachSource | null;
}

const serverRow = (row: StoredServerRow): ServerRow => ({
	url: row.url,
	language: row.language,
	state: row.state,
	since: row.since,
	...(row.attached_at ? { attachedAt: row.attached_at } : {}),
	...(row.attached_by ? { attachedBy: row.attached_by } : {}),
});

interface GraphRow {
	graphId: string;
	url: string;
	language: ServerLanguage;
	state: GraphServingState;
	since: string;
}

interface RunRef {
	graphId: string;
	name: string;
}

/** `RunRow.startedBy` of a run built from an app project's captured calls (app-project#1261). */
export const APP_STARTED_BY = "app";

export interface RunRow extends RunRef {
	threadId: string;
	runId: string;
	startedBy: string;
	byBench: boolean;
	label?: string;
	input?: unknown;
	worktree: string;
	commit: string;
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
	/** The experiment open when the bench started it, unless `--no-exp` (exp-spend): its cost reported under that experiment. */
	experiment?: number;
	/** run-node#1247: the node a `run --node` started at; absent for a run started at the graph's start. */
	startedAtNode?: string;
	/** grades#1252: the case the run ran (`--case`, or its `--input-file`'s base name); absent for none. */
	caseName?: string;
	/** run-config#1254: the run's `configurable`, as `--config-file` gave it; absent for none. */
	config?: Record<string, unknown>;
}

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

/** An act as Activity keeps it: 0.1.12 reads `withYou` there. */
type StoredAct = Omit<ExperimentAct, "needsHuman"> & { withYou: boolean };
const actOf = ({ withYou, ...act }: StoredAct): ExperimentAct => ({
	...act,
	needsHuman: withYou,
});
const storedActOf = ({ needsHuman, ...act }: ExperimentAct): StoredAct => ({
	...act,
	withYou: needsHuman,
});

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
	"experiments",
	"experiment_events",
	"verdicts",
	"state_blobs",
	"checkpoint_states",
	"task_io",
	"custom_events",
	"graph_schemas",
	"captured_calls",
	"recordings",
	"grades",
	"comparisons",
	"comparison_pairs",
	"experiment_versions",
	"calibrations",
];

/** What the bench recorded before blocks: cleared on the upgrade to schema 8, servers and graphs kept, one Activity row saying so. */
export const CLEARED_BEFORE_BLOCKS =
	"recordings made before blocks were cleared by this upgrade (records schema 8); recording is off until Record is pressed or `gbench record on` is run";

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
	const stored = database
		.query<{ version: number }, []>("SELECT version FROM schema_version")
		.get();
	if (stored && stored.version > RECORDS_SCHEMA_VERSION)
		throw new RecordsTooNew(path);
}

/** The writer's side (c1-F9): the version table made and stamped once, refused if newer, an older one upgraded in place (calls#D10): its tables are created after, all `IF NOT EXISTS`. Returns the version found, undefined for a new database. */
function createVersion(database: Database, path: string): number | undefined {
	database.run(
		"CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)",
	);
	refuseNewer(database, path);
	const stored = database
		.query<{ version: number }, []>("SELECT version FROM schema_version")
		.get();
	if (!stored)
		database.run("INSERT INTO schema_version (version) VALUES (?)", [
			RECORDS_SCHEMA_VERSION,
		]);
	// an older version is stamped last, once its upgrade has committed (`open`): a crash leaves it to run again
	return stored?.version;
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
	interrupt: string | null;
	error: string | null;
	run_values: string | null;
	last_event_id: string | null;
	recording: number | null;
	experiment: number | null;
	started_at_node: string | null;
	case_name?: string | null;
	config?: string | null;
}

/** A run as stored: its input and values are frames over blocks (recording-storage#1241). */
const runOf =
	(blocks: Blocks) =>
	(row: RunRecord): RunRow => ({
		graphId: row.graph_id,
		name: row.name,
		threadId: row.thread_id,
		runId: row.run_id,
		startedBy: row.started_by,
		byBench: row.by_bench === 1,
		label: orUndefined(row.label),
		input: blocks.load(row.input),
		worktree: row.worktree,
		commit: row.commit_sha,
		status: row.status,
		threadStatus: orUndefined(row.thread_status),
		startedAt: row.started_at,
		endedAt: orUndefined(row.ended_at),
		interrupt: fromJson(row.interrupt) as RunInterrupt | undefined,
		error: orUndefined(row.error),
		values: blocks.load(row.run_values),
		lastEventId: orUndefined(row.last_event_id),
		...(row.recording === null || row.recording === undefined
			? {}
			: { recording: row.recording }),
		...(row.experiment === null || row.experiment === undefined
			? {}
			: { experiment: row.experiment }),
		...(row.started_at_node ? { startedAtNode: row.started_at_node } : {}),
		...(row.case_name ? { caseName: row.case_name } : {}),
		...(row.config
			? { config: fromJson(row.config) as Record<string, unknown> }
			: {}),
	});

/** A run as the selector lists it (recording#D7): stored fields, its model calls counted. */
export interface RunListingRow {
	graphId: string;
	name: string;
	threadId: string;
	status: RunStatus;
	threadStatus?: string;
	startedAt: string;
	endedAt?: string;
	recording?: number;
	byBench: boolean;
	startedBy: string;
	calls: number;
	startedAtNode?: string;
	interrupt?: RunInterrupt;
	/** An app run's nodes, distinct, in the order they first ran: a reading aid telling its runs apart. */
	nodes?: string[];
}

interface StoredListing {
	graph_id: string;
	name: string;
	thread_id: string;
	status: RunStatus;
	thread_status: string | null;
	started_at: string;
	ended_at: string | null;
	recording: number | null;
	by_bench: number;
	started_by: string;
	model_calls: number;
	nodes: string | null;
	started_at_node: string | null;
	interrupt: string | null;
	case_name?: string | null;
}

const listingOf = (row: StoredListing): RunListingRow => ({
	graphId: row.graph_id,
	name: row.name,
	threadId: row.thread_id,
	status: row.status,
	...(row.thread_status === null ? {} : { threadStatus: row.thread_status }),
	startedAt: row.started_at,
	...(row.ended_at === null ? {} : { endedAt: row.ended_at }),
	...(row.recording === null ? {} : { recording: row.recording }),
	byBench: row.by_bench === 1,
	startedBy: row.started_by,
	calls: row.model_calls,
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

function readsOf(database: Database, folder: string, path: string) {
	const blocks = blocksOf(database);
	const graphRow = (row: {
		graph_id: string;
		url: string;
		language: ServerLanguage;
		state: GraphServingState;
		since: string;
	}): GraphRow => ({
		graphId: row.graph_id,
		url: row.url,
		language: row.language,
		state: row.state,
		since: row.since,
	});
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
					experiment: string | null;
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
				// NULL leaves the graph's mark, '' clears it (see-graph#D28).
				mark:
					row.mark === null
						? undefined
						: row.mark === ""
							? null
							: (row.mark as GraphMark),
				command: orUndefined(row.command),
				experiment:
					row.experiment === null
						? undefined
						: actOf(JSON.parse(row.experiment) as StoredAct),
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
			name: projectDisplayName(folder),
			folder,
			/** The project's own folder under `~/.graph-bench/projects/`, where its labs live (call-labs#D12). */
			recordsFolder: dirname(path),
			/** Where the capture hook writes this folder's records (capture-hook#D5). */
			captureFolder: captureFolderOf(path),
		},
		servers: {
			list: (): ServerRow[] =>
				database
					.query<StoredServerRow, []>("SELECT * FROM servers ORDER BY url")
					.all()
					.map(serverRow),
		},
		graphs: {
			list: (): GraphRow[] =>
				database
					.query<Parameters<typeof graphRow>[0], []>(
						"SELECT * FROM graphs ORDER BY graph_id",
					)
					.all()
					.map(graphRow),
			get: (graphId: string): GraphRow | undefined => {
				const row = database
					.query<Parameters<typeof graphRow>[0], [string]>(
						"SELECT * FROM graphs WHERE graph_id = ?",
					)
					.get(graphId);
				return row ? graphRow(row) : undefined;
			},
		},
		runs: {
			get: (run: RunRef): RunRow | undefined => {
				const row = database
					.query<RunRecord, [string, string]>(
						"SELECT * FROM runs WHERE graph_id = ? AND name = ?",
					)
					.get(run.graphId, run.name);
				return row ? runOf(blocks)(row) : undefined;
			},
			/** The run the server, or an app's invoke (app-project#1261), gave this id. */
			ofRunId: (runId: string): RunRow | undefined => {
				const row = database
					.query<RunRecord, [string]>("SELECT * FROM runs WHERE run_id = ?")
					.get(runId);
				return row ? runOf(blocks)(row) : undefined;
			},
			/** How many runs one graph has. */
			countOf: (graphId: string): number =>
				database
					.query<{ count: number }, [string]>(
						"SELECT COUNT(*) AS count FROM runs WHERE graph_id = ?",
					)
					.get(graphId)?.count ?? 0,
			/** Newest first; one graph's, one recording's, when given. */
			list: (options: {
				graphId?: string;
				recording?: number;
				limit: number;
			}): RunRow[] =>
				database
					.query<
						RunRecord,
						[string | null, string | null, number | null, number | null, number]
					>(
						"SELECT * FROM runs WHERE (? IS NULL OR graph_id = ?) AND (? IS NULL OR recording = ?) ORDER BY started_at DESC, rowid DESC LIMIT ?",
					)
					.all(
						options.graphId ?? null,
						options.graphId ?? null,
						options.recording ?? null,
						options.recording ?? null,
						options.limit,
					)
					.map(runOf(blocks)),
			/** Whether one of a graph's newest `scan` runs took an input: answered in the database, no run's state read. */
			hasRecordedInput: (graphId: string, scan: number): boolean =>
				database
					.query<{ found: number }, [string, number]>(
						`SELECT 1 AS found FROM (SELECT input FROM runs WHERE graph_id = ? ORDER BY started_at DESC, rowid DESC LIMIT ?)
						WHERE input IS NOT NULL AND input != 'null' LIMIT 1`,
					)
					.get(graphId, scan) !== null,
			/** The bench runs started under any experiment asking this question, trimmed (exp-spend), oldest first; input and values left unread. */
			ofQuestion: (question: string): RunRow[] =>
				database
					.query<RunRecord, [string]>(
						`SELECT r.graph_id, r.name, r.thread_id, r.run_id, r.started_by, r.by_bench, r.label, NULL AS input, r.worktree, r.commit_sha,
							r.status, r.thread_status, r.started_at, r.ended_at, r.interrupt, r.error, NULL AS run_values, r.last_event_id, r.recording, r.experiment
						FROM runs r JOIN experiments e ON r.experiment = e.id
						WHERE TRIM(e.question) = ? ORDER BY r.started_at, r.rowid`,
					)
					.all(question.trim())
					.map(runOf(blocks)),
			/** The selector's rows (recording#D7): stored fields and the model calls counted in the database, nothing parsed. */
			listings: (options: {
				graphId?: string;
				recording?: number;
				limit: number;
			}): RunListingRow[] =>
				database
					.query<
						StoredListing,
						[string | null, string | null, number | null, number | null, number]
					>(
						`SELECT r.graph_id, r.name, r.thread_id, r.status, r.thread_status, r.started_at, r.ended_at, r.recording,
							r.by_bench, r.started_by, r.started_at_node, r.interrupt,
							CASE WHEN r.started_by = 'app' THEN (SELECT COUNT(*) FROM captured_calls cc WHERE cc.run_id = r.run_id)
								ELSE (SELECT COUNT(*) FROM calls c WHERE c.graph_id = r.graph_id AND c.run_name = r.name AND c.kind = 'model') END AS model_calls,
							CASE WHEN r.started_by = 'app' THEN (SELECT group_concat(node, char(31)) FROM (SELECT cc.node FROM captured_calls cc WHERE cc.run_id = r.run_id AND cc.node IS NOT NULL ORDER BY cc.started_at, cc.id)) END AS nodes
						FROM runs r WHERE (? IS NULL OR r.graph_id = ?) AND (? IS NULL OR r.recording = ?)
						ORDER BY r.started_at DESC, r.rowid DESC LIMIT ?`,
					)
					.all(
						options.graphId ?? null,
						options.graphId ?? null,
						options.recording ?? null,
						options.recording ?? null,
						options.limit,
					)
					.map(listingOf),
			/** As `list`, but `input` and `values` left unread (a run's final state is tens of kB, the page's poll serves none of it). */
			listWithoutValues: (options: {
				graphId?: string;
				recording?: number;
				limit: number;
			}): RunRow[] =>
				database
					.query<
						RunRecord,
						[string | null, string | null, number | null, number | null, number]
					>(
						`SELECT graph_id, name, thread_id, run_id, started_by, by_bench, label, NULL AS input, worktree, commit_sha,
							status, thread_status, started_at, ended_at, interrupt, error, NULL AS run_values, last_event_id, recording, experiment, started_at_node, case_name
						FROM runs WHERE (? IS NULL OR graph_id = ?) AND (? IS NULL OR recording = ?) ORDER BY started_at DESC, rowid DESC LIMIT ?`,
					)
					.all(
						options.graphId ?? null,
						options.graphId ?? null,
						options.recording ?? null,
						options.recording ?? null,
						options.limit,
					)
					.map(runOf(blocks)),
		},
		tasks: {
			list: (run: RunRef): RunTask[] =>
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
		},
		checkpoints: {
			list: (run: RunRef): RunCheckpoint[] =>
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
		},
		activity: {
			since: activitySince,
			/** The seqs of the rows that mark a graph since its mark was last cleared (see-graph#D28). */
			markSeqsOf: (graphId: string): number[] => {
				const marking = database
					.query<{ seq: number; mark: string }, [string]>(
						"SELECT seq, mark FROM activity WHERE graph_id = ? AND mark IS NOT NULL ORDER BY seq",
					)
					.all(graphId);
				const lastClear = marking.findLastIndex((row) => row.mark === "");
				return marking.slice(lastClear + 1).map((row) => row.seq);
			},
			/** The newest `limit` rows, oldest first. */
			tail: (limit: number): ActivityRow[] =>
				activitySince(Math.max(0, newestSeq() - limit), limit),
		},
		/** The newest Activity seq, 0 when none. */
		seq: newestSeq,
		/** Changes on every write, this connection's (`total_changes()`) or another's (`PRAGMA data_version`): the live feed's trigger (see-graph#D25). */
		changeMark: (): string => changeMarkOf(database),
		/** A reading made once between two writes, shared by every answer that asks it: what it returns is never changed. */
		kept: <Reading>(name: string, read: () => Reading): Reading =>
			keptUntilWrite(database, name, read),
		/** A reading kept over writes, made again only from the variants they touched. */
		broughtForward: <Reading>(
			name: string,
			whole: () => Reading,
			forward: (held: Reading, touched: ReadonlySet<string>) => Reading,
		): Reading => broughtForward(database, name, whole, forward),
		calls: callReadsOf(database),
		captured: capturedCallReadsOf(database),
		state: stateReadsOf(database),
		...recordingReadsOf(database),
		...labReadsOf(database),
		...experimentReadsOf(database),
		...comparisonReadsOf(database),
		...calibrationReadsOf(database),
		...versionReadsOf(database),
		...caseReadsOf(database),
		...sampleReadsOf(database),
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

type RecordsReader = ReturnType<typeof readsOf>;

function open(folder: string, options: RecordsOptions) {
	const path = recordsPath(folder, options.home);
	const projectFolder = join(path, "..");
	mkdirSync(projectFolder, { recursive: true, mode: 0o700 });
	restrictToOwner(projectFolder, 0o700);
	const database = new Database(path, { create: true, strict: true });
	restrictToOwner(path, 0o600);
	let foundVersion: number | undefined;
	try {
		database.run("PRAGMA journal_mode = WAL");
		foundVersion = createVersion(database, path);
	} catch (error) {
		database.close();
		throw error;
	}
	database.run(RECORDS_TABLES);
	// Records written before the activity's mark (same sprint, schema 1): the column added.
	const activityColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(activity)")
		.all();
	if (!activityColumns.some((column) => column.name === "mark"))
		database.run("ALTER TABLE activity ADD COLUMN mark TEXT");
	if (!activityColumns.some((column) => column.name === "command"))
		database.run("ALTER TABLE activity ADD COLUMN command TEXT");
	// A lab's act names its lab apart from any graph (call-labs#D15, c1-F3): the column added in place.
	if (!activityColumns.some((column) => column.name === "lab"))
		database.run("ALTER TABLE activity ADD COLUMN lab TEXT");
	// A v2 database: the calls' raw input added in place (call-labs#D13, #D34); its rows have none.
	const callColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(calls)")
		.all();
	if (!callColumns.some((column) => column.name === "raw_input"))
		database.run("ALTER TABLE calls ADD COLUMN raw_input TEXT");
	// A v3 database: a try names its experiment, an Activity row its experiment act (experiments#D13, #D21); the old rows none.
	if (!activityColumns.some((column) => column.name === "experiment"))
		database.run("ALTER TABLE activity ADD COLUMN experiment TEXT");
	// A server's attach source (field-019#D7): the columns added in place; the old rows have none.
	const serverColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(servers)")
		.all();
	if (!serverColumns.some((column) => column.name === "attached_at"))
		database.run("ALTER TABLE servers ADD COLUMN attached_at TEXT");
	if (!serverColumns.some((column) => column.name === "attached_by"))
		database.run("ALTER TABLE servers ADD COLUMN attached_by TEXT");
	// An event the verb that follows says (experience-fixes#D16): the column added in place; the old rows none.
	if (!activityColumns.some((column) => column.name === "said_by_verb"))
		database.run("ALTER TABLE activity ADD COLUMN said_by_verb INTEGER");
	const tryColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(tries)")
		.all();
	if (!tryColumns.some((column) => column.name === "experiment"))
		database.run("ALTER TABLE tries ADD COLUMN experiment INTEGER");
	// from-runs labels: a captured call's own labels (run name, tags); the old rows none.
	const capturedColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(captured_calls)")
		.all();
	if (!capturedColumns.some((column) => column.name === "labels_json"))
		database.run("ALTER TABLE captured_calls ADD COLUMN labels_json TEXT");
	// A v6 database: each run names its recording (recording#D2, #D6); its runs are cleared below with the rest (recording-storage#1241).
	const runColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(runs)")
		.all();
	if (!runColumns.some((column) => column.name === "recording"))
		database.run("ALTER TABLE runs ADD COLUMN recording INTEGER");
	// exp-spend: the experiment a bench run was started under, its cost reported there
	if (!runColumns.some((column) => column.name === "experiment"))
		database.run("ALTER TABLE runs ADD COLUMN experiment INTEGER");
	// run-node#1247: the node a `run --node` started at; the old rows none.
	if (!runColumns.some((column) => column.name === "started_at_node"))
		database.run("ALTER TABLE runs ADD COLUMN started_at_node TEXT");
	// grades#1252: the case a run ran; the old rows none.
	if (!runColumns.some((column) => column.name === "case_name"))
		database.run("ALTER TABLE runs ADD COLUMN case_name TEXT");
	if (!runColumns.some((column) => column.name === "config"))
		database.run("ALTER TABLE runs ADD COLUMN config TEXT");
	// A variant's sent request, kept as a frame over blocks (recording-storage#1241): the column added in place.
	const variantColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(variants)")
		.all();
	if (!variantColumns.some((column) => column.name === "request"))
		database.run("ALTER TABLE variants ADD COLUMN request TEXT");
	// lab-tags#1256: a lab's tags, added in place; the old rows none.
	const labColumns = database
		.query<{ name: string }, []>("PRAGMA table_info(labs)")
		.all();
	if (!labColumns.some((column) => column.name === "tags"))
		database.run("ALTER TABLE labs ADD COLUMN tags TEXT");
	// ideas-and-judge#1265: a verdict's next move and what the human overruled; a grade's check and whether it was filed on a neutral id. Old rows none.
	for (const [table, column, type] of [
		["verdicts", "next_move", "TEXT"],
		["verdicts", "proposed", "TEXT"],
		["grades", "check_name", "TEXT"],
		["grades", "blind", "INTEGER"],
		["tries", "cost_estimated", "INTEGER"],
		["verdicts", "rests_on", "TEXT"],
		["verdicts", "comparison", "INTEGER"],
		["experiments", "rubrics", "TEXT"],
		["experiments", "rubric_proposed", "TEXT"],
	] as const)
		if (
			!database
				.query<{ name: string }, []>(`PRAGMA table_info(${table})`)
				.all()
				.some((held) => held.name === column)
		)
			database.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
	rubricsOutOfMandates(database);
	baselinesIntoCases(database);
	heldCasesAsTest(database);
	gatesAsGuardrails(database);
	correctionsDropped(database);
	gradersNamed(database);
	pairsByCriterion(database);
	judgeLinesByCriterion(database);
	singleGradesNamed(database);
	// after the columns: an index names some of them
	database.run(RECORDS_INDEXES);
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
	const reads = readsOf(database, folder, path);
	const upsertState = (
		table: "servers" | "graphs",
		key: string,
		row: {
			url: string;
			language: ServerLanguage;
			state: GraphServingState;
			attachedBy?: AttachSource;
		},
	) => {
		const keyColumn = table === "servers" ? "url" : "graph_id";
		const current = database
			.query<{ state: string; since: string }, [string]>(
				`SELECT state, since FROM ${table} WHERE ${keyColumn} = ?`,
			)
			.get(key);
		const since =
			current && current.state === row.state ? current.since : now();
		if (table === "servers") {
			// the first attach's source and time are kept by every later write of the row
			const first = database
				.query<Pick<StoredServerRow, "attached_at" | "attached_by">, [string]>(
					"SELECT attached_at, attached_by FROM servers WHERE url = ?",
				)
				.get(key);
			const attachedBy = first?.attached_by ?? row.attachedBy ?? null;
			const attachedAt =
				first?.attached_at ?? (attachedBy === null ? null : now());
			database.run(
				"INSERT OR REPLACE INTO servers (url, language, state, since, attached_at, attached_by) VALUES (?, ?, ?, ?, ?, ?)",
				[row.url, row.language, row.state, since, attachedAt, attachedBy],
			);
		} else
			database.run(
				"INSERT OR REPLACE INTO graphs (graph_id, url, language, state, since) VALUES (?, ?, ?, ?, ?)",
				[key, row.url, row.language, row.state, since],
			);
	};
	return {
		...reads,
		servers: {
			...reads.servers,
			upsert: (server: Omit<ServerRow, "since" | "attachedAt">) =>
				upsertState("servers", server.url, server),
			/** A server no graph is attached from any more is not kept (see-graph#D1, v4-F2). */
			remove: (url: string) => {
				database.run("DELETE FROM servers WHERE url = ?", [url]);
			},
			/** A server that answers at another URL (field-019#D17): its row and its graphs' rows re-pointed together, its attach source kept. */
			moveTo: (from: string, to: string) =>
				database.transaction(() => {
					database.run("UPDATE servers SET url = ? WHERE url = ?", [to, from]);
					database.run("UPDATE graphs SET url = ? WHERE url = ?", [to, from]);
				})(),
		},
		graphs: {
			...reads.graphs,
			/** `since` moves only when the state changes. */
			upsert: (graph: Omit<GraphRow, "since">) =>
				upsertState("graphs", graph.graphId, graph),
			/** `gbench detach` (field-019#D16): the attachment only; the graph's runs, calls, labs and captures stay. */
			remove: (graphId: string) => {
				database.run("DELETE FROM graphs WHERE graph_id = ?", [graphId]);
			},
		},
		runs: {
			...reads.runs,
			/** The run belongs to the recording open now (recording#D2). */
			create: (run: RunCreation) => {
				database.run(
					`INSERT INTO runs (graph_id, name, thread_id, run_id, started_by, by_bench, label, input,
						worktree, commit_sha, status, thread_status, started_at, ended_at, interrupt, error, run_values, last_event_id, recording, experiment, started_at_node, case_name, config)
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
						run.experiment ?? null,
						run.startedAtNode ?? null,
						run.caseName ?? null,
						asJson(run.config),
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
				ending: { endedAt: string; error?: string },
			) => {
				database.run(
					"UPDATE tasks SET ended_at = ?, error = ? WHERE graph_id = ? AND run_name = ? AND task_id = ?",
					[ending.endedAt, ending.error ?? null, run.graphId, run.name, taskId],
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
						checkpoint.createdAt,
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
						"INSERT INTO activity (at, kind, act, graph_id, run, lab, mark, command, text, experiment, said_by_verb) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
							entry.experiment
								? JSON.stringify(storedActOf(entry.experiment))
								: null,
							entry.saidByVerb ? 1 : null,
						],
					).lastInsertRowid,
				),
		},
		calls: callWritesOf(database),
		captured: capturedCallWritesOf(database),
		state: stateWritesOf(database, now),
		...recordingWritesOf(database, now),
		...labWritesOf(database, now),
		...experimentWritesOf(database, now),
		...comparisonWritesOf(database, now),
		...calibrationWritesOf(database, now),
		...versionWritesOf(database, now),
		...caseWritesOf(database, now),
		...sampleWritesOf(database, now),
		/** grades#1252: the grades graders attach; the newest per grader and target. */
		grades: gradesOf(database, now),
		/** `gbench purge --all` (capture-hook#D14): every record of this folder but the servers and graphs it is attached to; the capture files' offsets stay, so a purged call is never read again. */
		purgeEverything: () => {
			database
				.transaction(() => {
					for (const table of RECORDS_PURGED_TABLES)
						database.run(`DELETE FROM ${table}`);
					blocks.sweep();
				})
				.immediate();
			reclaimSpace(database);
		},
		/** Purge older than, its select (index slice #1242 §5.2): the recordings before the cutoff, their runs and labs; nothing deleted. */
		recordingsBefore: (cutoff: Date) => recordingsBefore(database, cutoff),
		/** Purge older than, its delete (§5.3): every row of those recordings in one transaction, the sweeps inside it, then the space reclaimed. */
		deleteRecordings: (recordingIds: number[]) => {
			const deleted = deleteRecordings(database, blocks, recordingIds);
			reclaimSpace(database);
			return deleted;
		},
		/** True when this open cleared what was recorded before blocks (the upgrade to schema 8): its files go too (the instance's start). */
		clearedBeforeBlocks,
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
}

export type Records = ReturnType<typeof open>;

/** Read-only (doctor, with no instance running); null when the folder has no records yet. */
function read(
	folder: string,
	options: { home?: string } = {},
): RecordsReader | null {
	const path = recordsPath(folder, options.home);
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
	return readsOf(database, folder, path);
}

function captureFolderOf(recordsPath: string): string {
	return join(dirname(recordsPath), "capture");
}

/** The folder the hook is told as `GBENCH_CAPTURE_DIR`, for a caller with no records open (capture-hook#D5). */
function captureFolder(
	folder: string,
	options: { home?: string } = {},
): string {
	return captureFolderOf(recordsPath(folder, options.home));
}

export const Records = { open, read, captureFolder, summaryAt };

/**
 * A draft's baseline is not a part: it is its cases' current requests. A draft from before named it apart: its name moved
 * once into its cases (what they are), its own why and step dropped.
 */
/** "Held-out" cases are "test" cases: an experiment's stored `held` and `heldOf` renamed once, in place, nothing else kept. */
function heldCasesAsTest(database: Database) {
	const rows = database
		.query<{ id: number; mandate: string }, []>(
			`SELECT id, mandate FROM experiments WHERE mandate LIKE '%"held%'`,
		)
		.all();
	database.transaction(() => {
		for (const row of rows) {
			const mandate = JSON.parse(row.mandate);
			const cases = mandate.cases;
			if (!cases || !("held" in cases || "heldOf" in cases)) continue;
			const { held, heldOf, ...rest } = cases;
			const next = {
				...mandate,
				cases: {
					...rest,
					testCount: held ?? 0,
					...(heldOf !== undefined ? { testOf: heldOf } : {}),
				},
			};
			database.run("UPDATE experiments SET mandate = ? WHERE id = ?", [
				JSON.stringify(next),
				row.id,
			]);
		}
	})();
}

/**
 * The person's correction of compare:N of before, dropped (criterion-verdicts#D9): its overall picks on a comparison's
 * pairs have no criterion to stand for, so no per-criterion calibration can be made of them. Runs at every open.
 */
function correctionsDropped(database: Database) {
	database.run(
		"UPDATE comparisons SET setup = json_remove(setup, '$.calibration', '$.calibrationSeen', '$.human', '$.humanSaw') WHERE COALESCE(json_extract(setup, '$.calibration'), json_extract(setup, '$.calibrationSeen'), json_extract(setup, '$.human'), json_extract(setup, '$.humanSaw')) IS NOT NULL",
	);
}

/** Where a rubric's criteria are stored: the mandate, the rubrics agreed and proposed, a comparison's setup. */
const RUBRIC_COLUMNS = [
	["experiments", "mandate"],
	["experiments", "rubrics"],
	["experiments", "rubric_proposed"],
	["comparisons", "setup"],
] as const;

/**
 * One name for who grades a criterion (criterion-verdicts T5): a stored criterion's `by: "judge" | "script"` and `own: true`
 * become `grader: "pairwise" | "single" | "script"`, once, in place; a criterion is an object that asks (`passesWhen`, `asks`),
 * and one stored with neither was the pairwise judge's.
 */
function gradersNamed(database: Database) {
	const named = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(named);
		if (value === null || typeof value !== "object") return value;
		const isCriterion = "passesWhen" in value || "asks" in value;
		const { by, own, ...rest } = value as Record<string, unknown>;
		const kept = isCriterion ? rest : (value as Record<string, unknown>);
		const inner = Object.fromEntries(
			Object.entries(kept).map(([key, each]) => [key, named(each)]),
		);
		if (!isCriterion || "grader" in inner) return inner;
		return {
			...inner,
			grader: by === "script" ? "script" : own ? "single" : "pairwise",
		};
	};
	database.transaction(() => {
		for (const [table, column] of RUBRIC_COLUMNS) {
			const rows = database
				.query<{ id: number; text: string }, []>(
					`SELECT id, ${column} AS text FROM ${table} WHERE ${column} LIKE '%"by":"judge"%' OR ${column} LIKE '%"by":"script"%' OR ${column} LIKE '%"own":true%' OR (${column} LIKE '%"asks"%' AND ${column} NOT LIKE '%"grader"%')`,
				)
				.all();
			for (const row of rows)
				database.run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, [
					JSON.stringify(named(JSON.parse(row.text))),
					row.id,
				]);
		}
	})();
}

/**
 * A single grader's grades and files as the contracts name the grader (criterion-verdicts T32): a pair's and a setup's
 * stored `own` become `single`, once, in place. A judge file keeps its name (T5).
 */
function singleGradesNamed(database: Database) {
	database.transaction(() => {
		for (const [table, column] of [
			["comparison_pairs", "pair"],
			["comparisons", "setup"],
		] as const)
			database.run(
				`UPDATE ${table} SET ${column} = json_remove(json_set(${column}, '$.single', ${column} -> '$.own'), '$.own') WHERE ${column} -> '$.own' IS NOT NULL`,
			);
	})();
}

/** A rubric's "gate" is a "guardrail": stored keys renamed once, in place, a dry run's "holds"/"broken" as "held"/"breached". */
function gatesAsGuardrails(database: Database) {
	const STATES: Record<string, string> = { holds: "held", broken: "breached" };
	const renamed = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(renamed);
		if (value === null || typeof value !== "object") return value;
		return Object.fromEntries(
			Object.entries(value).map(([key, inner]) =>
				key === "gate"
					? [
							"guardrail",
							typeof inner === "string" ? (STATES[inner] ?? inner) : inner,
						]
					: key === "isGate"
						? ["isGuardrail", inner]
						: [key, renamed(inner)],
			),
		);
	};
	database.transaction(() => {
		for (const [table, column] of RUBRIC_COLUMNS) {
			const rows = database
				.query<{ id: number; text: string }, []>(
					`SELECT id, ${column} AS text FROM ${table} WHERE ${column} LIKE '%"gate"%' OR ${column} LIKE '%"isGate"%'`,
				)
				.all();
			for (const row of rows)
				database.run(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, [
					JSON.stringify(renamed(JSON.parse(row.text))),
					row.id,
				]);
		}
	})();
}

function baselinesIntoCases(database: Database) {
	const rows = database
		.query<{ id: number; mandate: string }, []>(
			"SELECT id, mandate FROM experiments WHERE state = 'draft'",
		)
		.all();
	database.transaction(() => {
		for (const row of rows) {
			const mandate = JSON.parse(row.mandate);
			if (!(mandate.parts && "baseline" in mandate.parts)) continue;
			const named: string | undefined = mandate.baseline;
			const { baseline: _why, ...parts } = mandate.parts;
			const next = {
				...mandate,
				parts,
				...(mandate.touched === "baseline" ? { touched: "cases" } : {}),
				...(named && mandate.cases && !mandate.cases.of
					? { cases: { ...mandate.cases, of: named } }
					: {}),
			};
			database.run("UPDATE experiments SET mandate = ? WHERE id = ?", [
				JSON.stringify(next),
				row.id,
			]);
		}
	})();
}

/**
 * The rubric is the comparisons', not the mandate's: an experiment from before holds it in its mandate (`good`, `checks`,
 * `judge`, `rubrics`, `proposed`); moved once into its own series, rubric 1 the mandate's, and `proposed` read as `draft`.
 */
function rubricsOutOfMandates(database: Database) {
	const rows = database
		.query<
			{
				id: number;
				mandate: string;
				opened: string;
				agreed_at: string | null;
				agreed_words: string | null;
			},
			[]
		>(
			"SELECT id, mandate, opened, agreed_at, agreed_words FROM experiments WHERE rubrics IS NULL",
		)
		.all();
	database.transaction(() => {
		for (const row of rows) {
			const { good, checks, judge, rubrics, proposed, ...mandate } = JSON.parse(
				row.mandate,
			);
			const series =
				rubrics ??
				(good
					? [
							{
								good,
								...(checks ? { checks } : {}),
								...(judge ? { judge } : {}),
								at: row.agreed_at ?? row.opened,
								humanWords: row.agreed_words ?? "",
							},
						]
					: []);
			database.run(
				"UPDATE experiments SET mandate = ?, rubrics = ?, rubric_proposed = ? WHERE id = ?",
				[
					JSON.stringify(mandate),
					JSON.stringify(series),
					proposed ? JSON.stringify(proposed) : null,
					row.id,
				],
			);
		}
		database.run(
			"UPDATE experiments SET state = 'draft' WHERE state = 'proposed'",
		);
	})();
}
