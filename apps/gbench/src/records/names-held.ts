// The names a person gave their graphs, steps, cases, experiments, labs and runs, as the records hold them: what a note
// about the bench leaves out (`feedback/left-out.ts`).
import type { Database } from "bun:sqlite";

type Named = "graph" | "step" | "case" | "experiment" | "lab" | "run";

export interface NameHeld {
	of: Named;
	name: string;
}

const NAMES: readonly { of: Named; sql: string }[] = [
	{ of: "graph", sql: "SELECT graph_id AS name FROM graphs" },
	{ of: "graph", sql: "SELECT DISTINCT graph_id AS name FROM runs" },
	{ of: "graph", sql: "SELECT DISTINCT graph_id AS name FROM cases" },
	{ of: "step", sql: "SELECT DISTINCT node AS name FROM tasks" },
	{ of: "step", sql: "SELECT DISTINCT node AS name FROM cases" },
	{
		of: "step",
		sql: "SELECT DISTINCT each.value ->> 'id' AS name FROM graph_structures, json_each(xray, '$.nodes') AS each",
	},
	{ of: "case", sql: "SELECT name FROM cases" },
	{ of: "case", sql: "SELECT DISTINCT case_name AS name FROM runs" },
	{
		of: "case",
		sql: "SELECT DISTINCT each.key AS name FROM experiments, json_each(setup, '$.file.read.cases') AS each",
	},
	{
		of: "experiment",
		sql: "SELECT setup ->> '$.file.read.see' AS name FROM experiments",
	},
	{ of: "lab", sql: "SELECT name FROM labs" },
	{ of: "run", sql: "SELECT DISTINCT label AS name FROM runs" },
];

/** LangGraph's own steps, `__start__` and `__end__`, are nobody's. */
const isLangGraphs = (name: string) => /^__.*__$/.test(name);

export const namesHeldIn = (database: Database): NameHeld[] =>
	NAMES.flatMap(({ of, sql }) =>
		rowsOf(database, sql)
			// a drawing names a step inside a subgraph `<subgraph>:<step>`
			.flatMap(({ name }) => (of === "step" ? name?.split(":") : name) ?? [])
			.filter((name) => name && !isLangGraphs(name))
			.map((name) => ({ of, name })),
	);

/** None where an older bench's records have no such table or column yet. */
function rowsOf(database: Database, sql: string): { name: string | null }[] {
	try {
		return database.query<{ name: string | null }, []>(sql).all();
	} catch (error) {
		if (/no such (table|column)/.test(String(error))) return [];
		throw error;
	}
}
