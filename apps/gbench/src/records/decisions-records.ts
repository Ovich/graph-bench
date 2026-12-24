// What `finish` found of an experiment's versions, in the records: one row each time, never changed.
import type { Database } from "bun:sqlite";
import type { Decision } from "@graph-bench/contracts";

interface DecisionRow {
	n: number;
	version: string;
	kind: Decision["kind"];
	reason: string;
	comparison: number | null;
	at: string;
}

/** One found while there were two words: what could not be told was "not confirmed", its reason says which it was. */
const kindNow = ({ kind, reason }: DecisionRow): Decision["kind"] =>
	kind === "not confirmed" &&
	/^(no clear difference|can't tell|nothing to read)\b/.test(reason)
		? "can't tell"
		: kind;

export function decisionReadsOf(database: Database) {
	return {
		decisions: {
			/** An experiment's decisions, oldest first. */
			of: (experiment: number): Decision[] =>
				database
					.query<DecisionRow, [number]>(
						"SELECT * FROM decisions WHERE experiment = ? ORDER BY n",
					)
					.all(experiment)
					.map((row) => ({
						n: row.n,
						version: row.version,
						kind: kindNow(row),
						reason: row.reason,
						...(row.comparison === null ? {} : { comparison: row.comparison }),
						at: row.at,
					})),
		},
	};
}

export function decisionWritesOf(database: Database, now: () => string) {
	const reads = decisionReadsOf(database);
	return {
		decisions: {
			...reads.decisions,
			add: (experiment: number, decision: Omit<Decision, "n" | "at">): number =>
				Number(
					database.run(
						"INSERT INTO decisions (experiment, version, kind, reason, comparison, at) VALUES (?, ?, ?, ?, ?, ?)",
						[
							experiment,
							decision.version,
							decision.kind,
							decision.reason,
							decision.comparison ?? null,
							now(),
						],
					).lastInsertRowid,
				),
		},
	};
}
