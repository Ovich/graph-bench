// The runs a purge leaves whole, whatever it was asked for: each that fills a case, with the runs it called and the one
// that called it, their calls and store (runs-page, Cases are named). Only `purge --all` takes them.
import type { Database } from "bun:sqlite";

/** The run a row of `runs` ran in: the outermost of its root call, itself where nothing called it. */
export const OUTERMOST_RUN = `COALESCE((SELECT root.run_id FROM entries e JOIN entries root ON root.entry = e.root
	WHERE e.run_id = runs.run_id LIMIT 1), runs.run_id)`;

const FILLING_RUNS =
	"SELECT r.run_id FROM cases c JOIN runs r ON r.graph_id = c.graph_id AND r.name = c.source_run";

/** The root calls a run that fills a case ran in. */
export const ROOTS_FILLING_CASES = `SELECT root FROM entries WHERE run_id IN (${FILLING_RUNS})`;

/** The captured calls a purge may take. */
export const CALL_OF_NO_CASE = `id NOT IN (SELECT held.id FROM captured_calls held WHERE held.run_id IN (${FILLING_RUNS})
	OR held.run_id IN (SELECT run_id FROM entries WHERE root IN (${ROOTS_FILLING_CASES}))
	OR held.entry IN (SELECT entry FROM entries WHERE root IN (${ROOTS_FILLING_CASES})))`;

export interface RunKeptForCases {
	/** Its address, `<graph_id>/<run>`. */
	run: string;
	/** The cases it fills, each with the experiments that list it: `refund of exp:3`. */
	cases: string[];
	/** The runs that ran in the same root call, by address. */
	beside: string[];
}

/** The runs that fill a case, of those these runs ran with, or of all. */
export function runsKeptForCases(
	database: Database,
	runIds?: readonly string[],
): RunKeptForCases[] {
	const rows = database
		.query<
			{ run: string; runId: string; outermost: string; cases: string },
			[]
		>(
			`SELECT graph_id || '/' || name AS run, run_id AS runId, ${OUTERMOST_RUN} AS outermost,
				(SELECT json_group_array(DISTINCT c.name || COALESCE((SELECT ' of ' || group_concat('exp:' || e.n, ', ') FROM experiments e
					WHERE json_extract(e.setup, '$.file.read.workOn.graph') = c.graph_id
						AND COALESCE(json_extract(e.setup, '$.file.read.workOn.step'), c.graph_id) = c.node
						AND EXISTS (SELECT 1 FROM json_each(e.setup, '$.file.read.cases') listed WHERE listed.key = c.name)), ''))
					FROM cases c WHERE c.graph_id = runs.graph_id AND c.source_run = runs.name) AS cases
			FROM runs ORDER BY started_at, rowid`,
		)
		.all();
	const asked = runIds && new Set(runIds);
	return [...Map.groupBy(rows, ({ outermost }) => outermost).values()]
		.filter((ran) => !asked || ran.some(({ runId }) => asked.has(runId)))
		.flatMap((ran) =>
			ran.flatMap(({ run, cases }) => {
				const filled = JSON.parse(cases) as string[];
				const beside = ran.map((each) => each.run).filter((at) => at !== run);
				return filled.length ? [{ run, cases: filled, beside }] : [];
			}),
		);
}
