// The decisions on an experiment's versions in the records (node-replay §3 decide/confirm): one row each, never changed;
// what they come to is `keepsOf`'s in contracts.
import type { Database } from "bun:sqlite";
import type { Decision } from "@graph-bench/contracts";

interface DecisionRow {
	n: number;
	version: string;
	kind: Decision["kind"];
	reason: string;
	comparison: number | null;
	words?: string | null;
	at: string;
}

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
						kind: row.kind,
						reason: row.reason,
						...(row.comparison === null ? {} : { comparison: row.comparison }),
						...(row.words ? { words: row.words } : {}),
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
						"INSERT INTO decisions (experiment, version, kind, reason, comparison, words, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
						[
							experiment,
							decision.version,
							decision.kind,
							decision.reason,
							decision.comparison ?? null,
							decision.words ?? null,
							now(),
						],
					).lastInsertRowid,
				),
		},
	};
}
