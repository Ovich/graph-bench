// The recordings (recording#D2, #D6): each start to stop of the project's bench, for all its checkouts (T15b), each run
// naming the one it was read in. What was kept before recordings existed is one closed recording, `before recordings`.
import type { Database } from "bun:sqlite";
import type { CheckoutOf } from "./checkout-records";

export interface RecordingRecord {
	id: number;
	/** The checkout it was switched on from. */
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

/** The project's open recording, the one runs created now belong to; undefined while no bench runs. */
export function currentRecordingId(database: Database): number | undefined {
	return (
		database
			.query<{ id: number }, []>(
				"SELECT id FROM recordings WHERE ended_at IS NULL AND before = 0 ORDER BY id DESC LIMIT 1",
			)
			.get()?.id ?? undefined
	);
}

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
				const id = currentRecordingId(database);
				return id === undefined ? undefined : get(id);
			},
			get,
			/** Since when what the hook wrote is this bench's to read: the end of the one before, or its start. */
			keptSince: (): string | undefined =>
				database
					.query<{ since: string }, []>(
						"SELECT COALESCE(LEAD(ended_at) OVER (ORDER BY id DESC), started_at) AS since FROM recordings ORDER BY id DESC LIMIT 1",
					)
					.get()?.since,
			/** Newest first. */
			list: (): RecordingRecord[] =>
				database
					.query<StoredRecording, []>(`${SELECT_RECORDINGS} ORDER BY r.id DESC`)
					.all()
					.map((row) => recordingOf(row, at)),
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
			/** Opens a recording as the bench starts; one left open by a bench that died ends with its last run. */
			start: (): RecordingRecord => {
				database.run(
					`UPDATE recordings SET ended_at = COALESCE((SELECT MAX(COALESCE(ended_at, started_at)) FROM runs WHERE recording = recordings.id), started_at)
						WHERE ended_at IS NULL AND before = 0`,
				);
				const id = Number(
					database.run(
						"INSERT INTO recordings (started_at, checkout) VALUES (?, ?)",
						[now(), at.checkout],
					).lastInsertRowid,
				);
				return reads.recordings.get(id) as RecordingRecord;
			},
			/** Closes the open one as the bench stops. */
			stop: (): void => {
				database.run(
					"UPDATE recordings SET ended_at = ? WHERE ended_at IS NULL AND before = 0",
					[now()],
				);
			},
		},
	};
}
