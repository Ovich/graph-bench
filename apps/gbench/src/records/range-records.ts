// What a time range's runs are read from (the Runs page): which run each is nested in, and what each one's rows stand
// at, from the indexes and the counts alone, so a range asked again reads only the runs that moved.
import type { Database } from "bun:sqlite";
import { WHOLE_VALUE } from "./state-records";

/** A served graph's invocation as a run's nesting needs it: its run, and the invocation whose node made it. */
export interface NestedEntry {
	entry: string;
	parentEntry: string | null;
	runId: string;
}

/** What is recorded of one run: `calls` changes with its calls, `moves` with any of its rows. */
export interface RunRecorded {
	calls: string;
	moves: string;
	input: boolean;
	output: boolean;
	steps: boolean;
}

/** The newest row of each table a run's rows are added to. */
export type RowMarks = Record<(typeof RUN_ROWS)[number], number>;
const RUN_ROWS = [
	"calls",
	"captured_calls",
	"tasks",
	"checkpoint_states",
] as const;

export function rangeReadsOf(database: Database) {
	return {
		rowMarks: (): RowMarks =>
			database
				.query<RowMarks, []>(
					`SELECT ${RUN_ROWS.map((table) => `(SELECT IFNULL(MAX(rowid), 0) FROM ${table}) AS ${table}`).join(", ")}`,
				)
				.get() as RowMarks,
		/** The runs that gained a task or a step after these rows, by `<graph>/<run>`. */
		runsWithStepsAfter: (marks: RowMarks): string[] =>
			database
				.query<{ run: string }, [number, number]>(
					`SELECT graph_id || '/' || run_name AS run FROM tasks WHERE rowid > ?
					UNION SELECT graph_id || '/' || run_name FROM checkpoint_states WHERE rowid > ?`,
				)
				.all(marks.tasks, marks.checkpoint_states)
				.map(({ run }) => run),
		/** Every invocation of the trees the runs started in `[from, to)` are part of. */
		entriesBetween: (from: string, to: string): NestedEntry[] =>
			database
				.query<NestedEntry, [string, string]>(
					`SELECT entry, parent_entry AS parentEntry, run_id AS runId FROM entries WHERE root IN (
						SELECT root FROM entries WHERE run_id IN (SELECT run_id FROM runs WHERE started_at >= ? AND started_at < ?)
					) ORDER BY rowid`,
				)
				.all(from, to),
		/** What the run's rows stand at: its calls, its captured calls and those below it, its store calls, steps and values. */
		recordedOf: (run: {
			graphId: string;
			name: string;
			runId: string;
		}): RunRecorded => {
			const row = database
				.query<
					{
						calls: string;
						moves: string;
						input: number;
						output: number;
						steps: number;
					},
					{ graph: string; name: string; run: string }
				>(
					`SELECT
						(SELECT COUNT(*) || ':' || IFNULL(MAX(rowid), 0) || ':' || COUNT(first_content_ms) || ':' || IFNULL(SUM(state = 'ended'), 0) || ':' || COUNT(error)
							FROM calls WHERE graph_id = $graph AND run_name = $name) || '|' ||
						(SELECT COUNT(*) || ':' || IFNULL(MAX(rowid), 0) FROM captured_calls WHERE run_id = $run) || '|' ||
						(SELECT COUNT(*) || ':' || IFNULL(MAX(rowid), 0) FROM captured_calls WHERE entry IN (WITH RECURSIVE below(entry) AS (
							SELECT entry FROM entries WHERE entry = $run UNION SELECT e.entry FROM entries e JOIN below b ON e.parent_entry = b.entry
						) SELECT entry FROM below)) AS calls,
						(SELECT COUNT(*) || ':' || IFNULL(MAX(s.seq), 0) FROM entries e JOIN store_ops s ON s.entry = e.entry WHERE e.run_id = $run) || '|' ||
						(SELECT COUNT(*) || ':' || COUNT(ended_at) FROM tasks WHERE graph_id = $graph AND run_name = $name) || '|' ||
						(SELECT COUNT(*) FROM checkpoint_states WHERE graph_id = $graph AND run_name = $name) AS moves,
						r.input IS NOT NULL OR EXISTS (SELECT 1 FROM entries WHERE run_id = $run AND input IS NOT NULL) AS input,
						r.run_values IS NOT NULL AS output,
						EXISTS (SELECT 1 FROM checkpoint_states WHERE graph_id = $graph AND run_name = $name) AS steps
					FROM runs r WHERE r.graph_id = $graph AND r.name = $name`,
				)
				.get({ graph: run.graphId, name: run.name, run: run.runId });
			return {
				calls: row?.calls ?? "",
				moves: row
					? `${row.calls}|${row.moves}|${row.input}${row.output}${row.steps}`
					: "gone",
				input: row?.input === 1,
				output: row?.output === 1,
				steps: row?.steps === 1,
			};
		},
		/** The state writes of the run's tasks and its store operations, by node; an operation names its node alone. */
		writesByNode: (run: {
			graphId: string;
			name: string;
			runId: string;
		}): {
			namespace: string;
			node: string;
			writes: number;
			storeOps: number;
		}[] =>
			database
				.query<
					{ namespace: string; node: string; writes: number; storeOps: number },
					[string, string, string]
				>(
					`SELECT t.namespace, t.node, COUNT(*) AS writes, 0 AS storeOps FROM task_io t, json_each(t.result) w
						WHERE t.graph_id = ? AND t.run_name = ? AND w.key <> '${WHOLE_VALUE}' GROUP BY t.namespace, t.node
					UNION ALL SELECT '', s.node, 0, COUNT(*) FROM entries e JOIN store_ops s ON s.entry = e.entry
						WHERE e.run_id = ? GROUP BY s.node`,
				)
				.all(run.graphId, run.name, run.runId),
		/** When the newest run began, of those graphs and that thread where given; undefined with none. */
		newestStart: (of: {
			graphs: string[];
			thread?: string;
		}): string | undefined => {
			const where = [
				...(of.graphs.length
					? [`graph_id IN (${of.graphs.map(() => "?").join(", ")})`]
					: []),
				...(of.thread === undefined ? [] : ["thread_id = ?"]),
			].join(" AND ");
			return (
				database
					.query<{ newest: string | null }, string[]>(
						`SELECT MAX(started_at) AS newest FROM runs ${where && `WHERE ${where}`}`,
					)
					.get(...of.graphs, ...(of.thread === undefined ? [] : [of.thread]))
					?.newest ?? undefined
			);
		},
	};
}
