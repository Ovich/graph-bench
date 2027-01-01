// The model calls the capture hook saw, exactly as they went (capture-hook#D24): one row per call, its request and
// response bytes kept raw, tagged by LangGraph's own run context. What a captured call means is `calls/`'s.
import type { Database } from "bun:sqlite";
import { forgetting } from "./forgotten";
import { CALL_OF_NO_CASE } from "./runs-kept-for-cases";

/** Whose calls a purge takes, the runs that fill a case aside. */
export type PurgedCalls =
	| "every-graph"
	| { assistantIds: string[]; runIds: string[] };

/** A captured call as stored; `orderInNode` is its place among the calls of the same run, namespace and node, by start. */
export interface CapturedCallRecord {
	/** `<pid>-<sequence>@<sent at ms>`: stable when a capture file is read again. */
	id: string;
	runId?: string;
	threadId?: string;
	assistantId?: string;
	node?: string;
	checkpointNs?: string;
	taskId?: string;
	step?: number;
	orderInNode: number;
	host: string;
	path: string;
	status?: number;
	requestHeaders: Record<string, string>;
	requestBody?: Uint8Array;
	responseHeaders?: Record<string, string>;
	/** Raw, as the wire carried it (possibly compressed: `responseHeaders["content-encoding"]`). */
	responseBody?: Uint8Array;
	startedAt: string;
	firstByteAt?: string;
	doneAt?: string;
	retry: number;
	/** `incomplete` when the hook's `done` never came. */
	error?: string;
	pid: number;
	/** The call's own labels (run name, tags) when the code set them; absent in older captures. */
	labels?: string[];
	/** store-capture: the innermost served-graph invocation the call ran in (`InvokeLine.entry`); an entry's cost is its
	 * calls' and its descendants'. */
	entry?: string;
}

export type CapturedCallCreation = Omit<CapturedCallRecord, "orderInNode"> & {
	/** app-project#1261: keyed by process and thread, LangGraph's run marker not found; never stored. */
	groupedByProcess?: boolean;
};

interface CapturedRow {
	id: string;
	run_id: string | null;
	thread_id: string | null;
	assistant_id: string | null;
	node: string | null;
	checkpoint_ns: string | null;
	task_id: string | null;
	step: number | null;
	order_in_node: number;
	host: string;
	path: string;
	status: number | null;
	request_headers_json: string;
	request_body: Uint8Array | null;
	response_headers_json: string | null;
	response_body: Uint8Array | null;
	started_at: string;
	first_byte_at: string | null;
	done_at: string | null;
	retry: number;
	error: string | null;
	pid: number;
	labels_json: string | null;
	entry: string | null;
}

const orUndefined = <T>(value: T | null): T | undefined =>
	value === null ? undefined : value;

const capturedOf = (row: CapturedRow): CapturedCallRecord => ({
	id: row.id,
	runId: orUndefined(row.run_id),
	threadId: orUndefined(row.thread_id),
	assistantId: orUndefined(row.assistant_id),
	node: orUndefined(row.node),
	checkpointNs: orUndefined(row.checkpoint_ns),
	taskId: orUndefined(row.task_id),
	step: orUndefined(row.step),
	orderInNode: row.order_in_node,
	host: row.host,
	path: row.path,
	status: orUndefined(row.status),
	requestHeaders: JSON.parse(row.request_headers_json),
	requestBody: orUndefined(row.request_body),
	responseHeaders:
		row.response_headers_json === null
			? undefined
			: JSON.parse(row.response_headers_json),
	responseBody: orUndefined(row.response_body),
	startedAt: row.started_at,
	firstByteAt: orUndefined(row.first_byte_at),
	doneAt: orUndefined(row.done_at),
	retry: row.retry,
	error: orUndefined(row.error),
	pid: row.pid,
	...(row.labels_json ? { labels: JSON.parse(row.labels_json) } : {}),
	...(row.entry ? { entry: row.entry } : {}),
});

/** Capture files are read up to this byte; kept per file so a restart never reads a record twice (and a purged one never returns). */
const fileOffsetKey = (file: string) => `capture_offset:${file}`;
/** The record ids purged while a running process's file still held their lines (T60): the intake skips them until the file goes. */
const filePurgedKey = (file: string) => `capture_purged:${file}`;
/** L-1: the roots the file's process began and has not said ended, so its end closes their runs, whichever instance reads it. */
const fileOpenRootsKey = (file: string) => `capture_open_roots:${file}`;

/**
 * The calls of these assistants or these runs: by their LangGraph run id, and, as `ofRun` reads a run, an entry's run by
 * its own and its descendants' entries (V1-48: a seeded run's calls name the version server's run id, not the run's).
 * Never those of a run that fills a case, nor of the runs it ran with.
 */
function callsOfWhere(of: PurgedCalls): [string, string[]] {
	if (of === "every-graph") return [CALL_OF_NO_CASE, []];
	const marks = (values: string[]) => values.map(() => "?").join(", ");
	return [
		`${CALL_OF_NO_CASE} AND (assistant_id IN (${marks(of.assistantIds)}) OR run_id IN (${marks(of.runIds)}) OR entry IN (WITH RECURSIVE below(entry) AS (
			SELECT entry FROM entries WHERE entry IN (${marks(of.runIds)}) UNION SELECT e.entry FROM entries e JOIN below b ON e.parent_entry = b.entry
		) SELECT entry FROM below))`,
		[...of.assistantIds, ...of.runIds, ...of.runIds],
	];
}

/** A run's calls: its LangGraph run id's, then its entry's and those below it (each its run id), in the order sent. */
const OF_RUN = `WHERE rowid IN (SELECT rowid FROM captured_calls WHERE run_id = ? UNION SELECT rowid FROM captured_calls WHERE entry IN (WITH RECURSIVE below(entry) AS (
					SELECT entry FROM entries WHERE entry = ? UNION SELECT e.entry FROM entries e JOIN below b ON e.parent_entry = b.entry
				) SELECT entry FROM below)) ORDER BY started_at, id`;

/** The calls started before a time (ISO, its one parameter) and of no run kept: neither theirs, nor one their entry's root
 * call holds, a graph with no name called inside it. */
const OF_NO_RUN_BEFORE = `started_at < ? AND NOT EXISTS (SELECT 1 FROM runs r WHERE r.run_id = captured_calls.run_id)
	AND NOT EXISTS (SELECT 1 FROM entries e JOIN entries held ON held.root = e.root JOIN runs r ON r.run_id = held.run_id
		WHERE e.entry = captured_calls.entry)`;

export function capturedCallReadsOf(database: Database) {
	const rowsWhere = (where: string, ...parameters: (string | number)[]) =>
		database
			.query<CapturedRow, (string | number)[]>(
				`SELECT * FROM captured_calls ${where}`,
			)
			.all(...parameters)
			.map(capturedOf);
	return {
		/** One run's captured calls, in the order they were sent: by its LangGraph run id, and an entry's run its own calls and
		 * its descendants' (store-capture §3). */
		ofRun: (runId: string): CapturedCallRecord[] =>
			// two indexed reads, not one OR that scans every call (T38: each run start priced the runs since the cap); joined
			// by row, so no body is compared to drop the calls both find
			rowsWhere(OF_RUN, runId, runId),
		/** The ids of the same, in the same order, their bodies unread: for a reader that takes them one at a time. */
		idsOfRun: (runId: string): string[] =>
			database
				.query<{ id: string }, [string, string]>(
					`SELECT id FROM captured_calls ${OF_RUN}`,
				)
				.all(runId, runId)
				.map(({ id }) => id),
		/** The ids and capture-file pids of the calls of these assistants or LangGraph runs (as `removeOf` takes), or of
		 * every call, to find their lines in the raw files. */
		identifiersOf: (of?: PurgedCalls): Array<{ id: string; pid: number }> => {
			const query = (where: string, values: string[]) =>
				database
					.query<{ id: string; pid: number }, string[]>(
						`SELECT id, pid FROM captured_calls ${where}`,
					)
					.all(...values);
			if (of === undefined) return query("", []);
			const [where, values] = callsOfWhere(of);
			return query(`WHERE ${where}`, values);
		},
		/** The same, of the calls `removeStartedBefore` takes. */
		identifiersOfNoRunBefore: (
			cutoff: string,
		): Array<{ id: string; pid: number }> =>
			database
				.query<{ id: string; pid: number }, [string]>(
					`SELECT id, pid FROM captured_calls WHERE ${OF_NO_RUN_BEFORE}`,
				)
				.all(cutoff),
		/** The ids and capture-file pids of the calls kept with `error`, as `incomplete` (T151). */
		identifiersWithError: (error: string): Array<{ id: string; pid: number }> =>
			database
				.query<{ id: string; pid: number }, [string]>(
					"SELECT id, pid FROM captured_calls WHERE error = ?",
				)
				.all(error),
		get: (id: string): CapturedCallRecord | undefined =>
			rowsWhere("WHERE id = ?", id)[0],
		count: (): number =>
			database
				.query<{ count: number }, []>(
					"SELECT COUNT(*) AS count FROM captured_calls",
				)
				.get()?.count ?? 0,
		/** Whether a hook caught any call: a project without one reads its streams alone. */
		isAny: (): boolean =>
			database.query("SELECT 1 FROM captured_calls LIMIT 1").get() !== null,
		/**
		 * What changed in one run's captured calls, as `ofRun` reads them (its run id's, its entries' below), from the
		 * indexes alone: a call added or removed moves it (P-2: the project's calls read again only for the runs it moved).
		 */
		/**
		 * G-2: the runs whose captured calls grew after the rowid given, by run id: each call's LangGraph run, and its entry's
		 * run with every run its entry is nested in (`ofRun` reads an entry's descendants too).
		 */
		runIdsWithCapturedAfter: (rowid: number): Set<string> =>
			new Set(
				database
					.query<{ run: string | null }, [number, number]>(
						`SELECT DISTINCT run_id AS run FROM captured_calls WHERE rowid > ?
						UNION SELECT entry FROM (WITH RECURSIVE above(entry) AS (
							SELECT DISTINCT entry FROM captured_calls WHERE rowid > ? AND entry IS NOT NULL
							UNION SELECT e.parent_entry FROM entries e JOIN above a ON e.entry = a.entry WHERE e.parent_entry IS NOT NULL
						) SELECT entry FROM above)`,
					)
					.all(rowid, rowid)
					.flatMap((row) => (row.run === null ? [] : [row.run])),
			),
		changeStampOfRun: (runId: string): string =>
			database
				.query<{ stamp: string }, [string, string]>(
					`SELECT (SELECT COUNT(*) || ':' || IFNULL(MAX(rowid), 0) FROM captured_calls WHERE run_id = ?) || '/' ||
					(SELECT COUNT(*) || ':' || IFNULL(MAX(rowid), 0) FROM captured_calls WHERE entry IN (WITH RECURSIVE below(entry) AS (
						SELECT entry FROM entries WHERE entry = ? UNION SELECT e.entry FROM entries e JOIN below b ON e.parent_entry = b.entry
					) SELECT entry FROM below)) AS stamp`,
				)
				.get(runId, runId)?.stamp ?? "",
		/** How many captured calls one LangGraph run has, from the run id's index alone. */
		countOfRun: (runId: string): number =>
			database
				.query<{ count: number }, [string]>(
					"SELECT COUNT(*) AS count FROM captured_calls WHERE run_id = ?",
				)
				.get(runId)?.count ?? 0,
		/** How many captured calls a run has as `ofRun` reads them: by its LangGraph run id, and an entry's run its own calls
		 * and its descendants' (L-3: what the page's run header counts moves with its calls). */
		countOfRunTree: (runId: string): number =>
			database
				.query<{ count: number }, [string, string]>(
					`SELECT COUNT(*) AS count FROM (SELECT id FROM captured_calls WHERE run_id = ? UNION SELECT id FROM captured_calls WHERE entry IN (WITH RECURSIVE below(entry) AS (
						SELECT entry FROM entries WHERE entry = ? UNION SELECT e.entry FROM entries e JOIN below b ON e.parent_entry = b.entry
					) SELECT entry FROM below))`,
				)
				.get(runId, runId)?.count ?? 0,
		/** The roots the file's process began and has not said ended (L-1). */
		openRootsOfFile: (file: string): Set<string> => {
			const stored = database
				.query<{ value: string }, [string]>(
					"SELECT value FROM meta WHERE key = ?",
				)
				.get(fileOpenRootsKey(file))?.value;
			return new Set(stored === undefined ? [] : JSON.parse(stored));
		},
		fileOffset: (file: string): number => {
			const stored = database
				.query<{ value: string }, [string]>(
					"SELECT value FROM meta WHERE key = ?",
				)
				.get(fileOffsetKey(file))?.value;
			return stored === undefined ? 0 : Number(stored);
		},
		/** The calls purged from the records whose lines the file still holds: never read in again. */
		purgedOfFile: (file: string): Set<string> => {
			const stored = database
				.query<{ value: string }, [string]>(
					"SELECT value FROM meta WHERE key = ?",
				)
				.get(filePurgedKey(file))?.value;
			return new Set(stored === undefined ? [] : JSON.parse(stored));
		},
	};
}

export function capturedCallWritesOf(database: Database) {
	const meta = (key: string, value: string) =>
		database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
			key,
			value,
		]);
	/** The run's calls in one namespace and node numbered by their start (D23): a late-finishing earlier call renumbers the later ones. */
	const renumber = (call: CapturedCallCreation) =>
		database.run(
			`UPDATE captured_calls SET order_in_node = (
				SELECT COUNT(*) FROM captured_calls earlier
				WHERE earlier.run_id IS captured_calls.run_id AND earlier.checkpoint_ns IS captured_calls.checkpoint_ns
					AND earlier.node IS captured_calls.node
					AND (earlier.started_at, earlier.id) < (captured_calls.started_at, captured_calls.id))
			WHERE run_id IS ? AND checkpoint_ns IS ? AND node IS ?`,
			[call.runId ?? null, call.checkpointNs ?? null, call.node ?? null],
		);
	const reads = capturedCallReadsOf(database);
	return {
		...reads,
		/** False when this call is already held (its file was read again). */
		add: (call: CapturedCallCreation): boolean => {
			const added =
				database.run(
					`INSERT OR IGNORE INTO captured_calls (id, run_id, thread_id, assistant_id, node, checkpoint_ns, task_id, step,
						order_in_node, host, path, status, request_headers_json, request_body, response_headers_json, response_body,
						started_at, first_byte_at, done_at, retry, error, pid, labels_json, entry)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[
						call.id,
						call.runId ?? null,
						call.threadId ?? null,
						call.assistantId ?? null,
						call.node ?? null,
						call.checkpointNs ?? null,
						call.taskId ?? null,
						call.step ?? null,
						call.host,
						call.path,
						call.status ?? null,
						JSON.stringify(call.requestHeaders),
						call.requestBody ?? null,
						call.responseHeaders ? JSON.stringify(call.responseHeaders) : null,
						call.responseBody ?? null,
						call.startedAt,
						call.firstByteAt ?? null,
						call.doneAt ?? null,
						call.retry,
						call.error ?? null,
						call.pid,
						call.labels?.length ? JSON.stringify(call.labels) : null,
						call.entry ?? null,
					],
				).changes > 0;
			if (added) renumber(call);
			return added;
		},
		/** T151: a call kept with `cutAs` (an earlier intake cut it) completed from its file's lines; false when none was. */
		completeCut: (call: CapturedCallCreation, cutAs: string): boolean =>
			database.run(
				`UPDATE captured_calls SET status = ?, request_body = ?, response_headers_json = ?, response_body = ?,
					first_byte_at = ?, done_at = ?, error = ? WHERE id = ? AND error = ?`,
				[
					call.status ?? null,
					call.requestBody ?? null,
					call.responseHeaders ? JSON.stringify(call.responseHeaders) : null,
					call.responseBody ?? null,
					call.firstByteAt ?? null,
					call.doneAt ?? null,
					call.error ?? null,
					call.id,
					cutAs,
				],
			).changes > 0,
		/** A capture file was deleted: its offset and purged ids go with it, so a file of the same name (a reused pid) is read from its start. */
		forgetFile: (file: string) => {
			database.run("DELETE FROM meta WHERE key IN (?, ?, ?)", [
				fileOffsetKey(file),
				filePurgedKey(file),
				fileOpenRootsKey(file),
			]);
		},
		/** Purged calls whose lines stay in the file (T60): kept out of the records until the file is forgotten. */
		keepOutOfFile: (file: string, recordIds: string[]) => {
			const purged = reads.purgedOfFile(file);
			for (const id of recordIds) purged.add(id);
			meta(filePurgedKey(file), JSON.stringify([...purged]));
		},
		setFileOffset: (file: string, offset: number) =>
			meta(fileOffsetKey(file), String(offset)),
		/** The file's open roots, none forgetting the key (L-1). */
		setOpenRootsOfFile: (file: string, roots: ReadonlySet<string>) => {
			if (roots.size) meta(fileOpenRootsKey(file), JSON.stringify([...roots]));
			else
				database.run("DELETE FROM meta WHERE key = ?", [
					fileOpenRootsKey(file),
				]);
		},
		/** Deletes the calls started before `cutoff` (ISO) attached to no kept run (store-capture §4: a kept run's calls go
		 * with it); returns how many. */
		removeStartedBefore: (cutoff: string): number =>
			forgetting(
				database,
				() =>
					database.run(`DELETE FROM captured_calls WHERE ${OF_NO_RUN_BEFORE}`, [
						cutoff,
					]).changes,
			),
		/** Deletes the calls of these assistants or of these runs (as `identifiersOf` finds them); returns how many. */
		removeOf: (of: PurgedCalls): number => {
			const [where, values] = callsOfWhere(of);
			return forgetting(
				database,
				() =>
					database.run(`DELETE FROM captured_calls WHERE ${where}`, values)
						.changes,
			);
		},
		removeAll: (): number =>
			forgetting(
				database,
				() => database.run("DELETE FROM captured_calls").changes,
			),
	};
}
