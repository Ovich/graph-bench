// When a run began, on reading. A run the bench did not start was once recorded as begun when the bench first saw it: later
// than its own first step, by a moment or by as long as the bench was down.
import type { Database } from "bun:sqlite";
import { APP_STARTED_BY, SEEDED_STARTED_BY } from "./starters";

/** The runs a server told of: not the bench's own, nor those an app's capture gives, begun when they were called. */
export const TOLD_BY_SERVER = `by_bench = 0 AND started_by NOT IN ('${APP_STARTED_BY}', '${SEEDED_STARTED_BY}')`;

/** The columns a run's times are read from, beside its own: when its input was taken, the server's first word of it. */
export const runTimeColumnsOf = (runs: string) =>
	`CASE WHEN ${TOLD_BY_SERVER} THEN (SELECT MIN(created_at) FROM checkpoint_states s
	WHERE s.graph_id = ${runs}.graph_id AND s.run_name = ${runs}.name AND s.namespace = '' AND s.source = 'input' AND s.created_at <> '') END AS input_at`;

export const RUN_TIME_COLUMNS = runTimeColumnsOf("runs");

export interface StoredTimes {
	status: string;
	started_at: string;
	ended_at: string | null;
	input_at?: string | null;
}

/** A start later than the run's input is that; the end, kept as so long after the start, moves with it. */
export function timesOf(row: StoredTimes): {
	startedAt: string;
	endedAt: string | undefined;
} {
	const { started_at: startedAt, ended_at, input_at: inputAt } = row;
	const endedAt = ended_at ?? undefined;
	const lateMs = inputAt ? Date.parse(startedAt) - Date.parse(inputAt) : 0;
	if (!inputAt || !(lateMs > 0)) return { startedAt, endedAt };
	// the bench's own word, by its clock: the run was cut, or its end never read
	const isBenchsEnd = row.status === "cut" || row.status === "unknown";
	return {
		startedAt: inputAt,
		endedAt:
			endedAt && !isBenchsEnd
				? new Date(Date.parse(endedAt) - lateMs).toISOString()
				: endedAt,
	};
}

/** When a run began; undefined for one not recorded. */
export function startOfRun(
	database: Database,
	run: { graphId: string; name: string },
): string | undefined {
	const row = database
		.query<StoredTimes, [string, string]>(
			`SELECT status, started_at, ended_at, ${RUN_TIME_COLUMNS} FROM runs WHERE graph_id = ? AND name = ?`,
		)
		.get(run.graphId, run.name);
	return row ? timesOf(row).startedAt : undefined;
}
