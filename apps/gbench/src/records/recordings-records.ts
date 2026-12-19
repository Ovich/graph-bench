// The recordings (recording#D2, #D6): one start-to-stop session of a checkout at a time, each run naming the one it
// started in. What was kept before recordings existed is one closed recording, `before recordings`.
import type { Database } from "bun:sqlite";
import type { CheckoutOf } from "./checkout-records";

export interface RecordingRecord {
	id: number;
	/** The checkout it records. */
	checkout: string;
	startedAt: string;
	endedAt?: string;
	/** The recording made by the upgrade for the runs kept before recordings existed. */
	before: boolean;
	runCount: number;
	graphs: string[];
	/** Runs of it cut by its stop. */
	cut: number;
}

interface StoredRecording {
	id: number;
	checkout: string | null;
	started_at: string;
	ended_at: string | null;
	before: number;
	run_count: number;
	graphs: string | null;
	cut: number;
}

const recordingOf = (
	row: StoredRecording,
	{ project }: CheckoutOf,
): RecordingRecord => ({
	id: row.id,
	checkout: row.checkout ?? project,
	startedAt: row.started_at,
	...(row.ended_at ? { endedAt: row.ended_at } : {}),
	before: row.before === 1,
	runCount: row.run_count,
	graphs: row.graphs ? row.graphs.split(",").sort() : [],
	cut: row.cut,
});

const SELECT_RECORDINGS = `SELECT r.id, r.checkout, r.started_at, r.ended_at, r.before,
	(SELECT COUNT(*) FROM runs WHERE recording = r.id) AS run_count,
	(SELECT GROUP_CONCAT(DISTINCT graph_id) FROM runs WHERE recording = r.id) AS graphs,
	(SELECT COUNT(*) FROM runs WHERE recording = r.id AND status = 'cut') AS cut
	FROM recordings r`;

/** The checkout's open recording, the one its runs created now belong to; undefined when it does not record. */
export function currentRecordingId(
	database: Database,
	{ checkout, project }: CheckoutOf,
): number | undefined {
	return (
		database
			.query<{ id: number }, [string, string]>(
				"SELECT id FROM recordings WHERE ended_at IS NULL AND before = 0 AND COALESCE(checkout, ?) = ? ORDER BY id DESC LIMIT 1",
			)
			.get(project, checkout)?.id ?? undefined
	);
}

/** Every checkout's open recording. */
export const openRecordingIds = (database: Database): number[] =>
	database
		.query<{ id: number }, []>(
			"SELECT MAX(id) AS id FROM recordings WHERE ended_at IS NULL AND before = 0 GROUP BY checkout",
		)
		.all()
		.map((row) => row.id);

export function recordingReadsOf(database: Database, at: CheckoutOf) {
	const get = (id: number): RecordingRecord | undefined => {
		const row = database
			.query<StoredRecording, [number]>(`${SELECT_RECORDINGS} WHERE r.id = ?`)
			.get(id);
		return row ? recordingOf(row, at) : undefined;
	};
	return {
		recordings: {
			current: (): RecordingRecord | undefined => {
				const id = currentRecordingId(database, at);
				return id === undefined ? undefined : get(id);
			},
			get,
			/** Newest first. */
			list: (): RecordingRecord[] =>
				database
					.query<StoredRecording, []>(`${SELECT_RECORDINGS} ORDER BY r.id DESC`)
					.all()
					.map((row) => recordingOf(row, at)),
			/** The bytes its runs keep (calls, run state, node I/O, checkpoints, captures), approximate: shared state blobs are not counted. */
			bytesOf: (id: number): number =>
				database
					.query<
						{ bytes: number | null },
						[number, number, number, number, number]
					>(
						`SELECT
							(SELECT COALESCE(SUM(LENGTH(c.context) + COALESCE(LENGTH(c.response), 0) + COALESCE(LENGTH(c.raw_input), 0)), 0)
								FROM calls c JOIN runs r ON r.graph_id = c.graph_id AND r.name = c.run_name WHERE r.recording = ?)
							+ (SELECT COALESCE(SUM(COALESCE(LENGTH(input), 0) + COALESCE(LENGTH(run_values), 0)), 0) FROM runs WHERE recording = ?)
							+ (SELECT COALESCE(SUM(COALESCE(LENGTH(t.input), 0) + COALESCE(LENGTH(t.result), 0)), 0)
								FROM task_io t JOIN runs r ON r.graph_id = t.graph_id AND r.name = t.run_name WHERE r.recording = ?)
							+ (SELECT COALESCE(SUM(LENGTH(s.channels)), 0)
								FROM checkpoint_states s JOIN runs r ON r.graph_id = s.graph_id AND r.name = s.run_name WHERE r.recording = ?)
							+ (SELECT COALESCE(SUM(COALESCE(LENGTH(k.request_body), 0) + COALESCE(LENGTH(k.response_body), 0)), 0)
								FROM captured_calls k JOIN runs r ON r.run_id = k.run_id WHERE r.recording = ?)
						AS bytes`,
					)
					.get(id, id, id, id, id)?.bytes ?? 0,
		},
	};
}

export function recordingWritesOf(
	database: Database,
	now: () => string,
	at: CheckoutOf,
) {
	const reads = recordingReadsOf(database, at);
	return {
		recordings: {
			...reads.recordings,
			/** Opens a recording; the open one when one is. */
			start: (): RecordingRecord => {
				const open = currentRecordingId(database, at);
				if (open !== undefined)
					return reads.recordings.get(open) as RecordingRecord;
				const id = Number(
					database.run(
						"INSERT INTO recordings (started_at, checkout) VALUES (?, ?)",
						[now(), at.checkout],
					).lastInsertRowid,
				);
				return reads.recordings.get(id) as RecordingRecord;
			},
			/** Closes the open recording; undefined when none was open. */
			stop: (): RecordingRecord | undefined => {
				const open = currentRecordingId(database, at);
				if (open === undefined) return undefined;
				database.run("UPDATE recordings SET ended_at = ? WHERE id = ?", [
					now(),
					open,
				]);
				return reads.recordings.get(open);
			},
		},
	};
}
