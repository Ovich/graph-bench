// The person's calibrations of an experiment's graders (criterion-verdicts#D4–D8): each draw with its labels, and each
// skip with their words. Its own table: nothing a judge reads is ever written from it (criterion-verdicts#D6).
import type { Database } from "bun:sqlite";
import type {
	CalibrationBasis,
	CalibrationLabel,
	CalibrationSet,
} from "@graph-bench/contracts";

/** The person chose not to calibrate, in their words, under the basis then in force. */
export interface CalibrationSkipRecord {
	n: number;
	experiment: number;
	kind: "skip";
	words: string;
	basis: CalibrationBasis;
	at: string;
}

export type CalibrationRecord = CalibrationSet | CalibrationSkipRecord;

type Row = {
	n: number;
	experiment: number;
	kind: string;
	body: string;
	at: string;
};

const recordOf = (row: Row): CalibrationRecord =>
	({
		...JSON.parse(row.body),
		n: row.n,
		experiment: row.experiment,
		kind: row.kind,
		at: row.at,
	}) as CalibrationRecord;

export const calibrationReadsOf = (database: Database) => ({
	calibrations: {
		/** Oldest first. */
		of: (experiment: number): CalibrationRecord[] =>
			database
				.query<Row, [number]>(
					"SELECT * FROM calibrations WHERE experiment = ? ORDER BY n",
				)
				.all(experiment)
				.map(recordOf),
	},
});

export function calibrationWritesOf(database: Database, now: () => string) {
	return {
		calibrations: {
			...calibrationReadsOf(database).calibrations,
			/** A draw or a skip, its number given back. */
			add: (
				experiment: number,
				kind: CalibrationRecord["kind"],
				body: Omit<CalibrationRecord, "n" | "experiment" | "kind" | "at">,
			): number =>
				Number(
					database.run(
						"INSERT INTO calibrations (experiment, kind, body, at) VALUES (?, ?, ?, ?)",
						[experiment, kind, JSON.stringify(body), now()],
					).lastInsertRowid,
				),
			/** One label of the person's, on one pair of a draw. */
			label: (
				n: number,
				id: string,
				criterion: string,
				pick: CalibrationLabel,
			): void =>
				database.transaction(() => {
					const row = database
						.query<{ body: string }, [number]>(
							"SELECT body FROM calibrations WHERE n = ?",
						)
						.get(n);
					if (!row) return;
					const body = JSON.parse(row.body) as Pick<
						CalibrationSet,
						"pairs" | "changes"
					>;
					for (const pair of body.pairs) {
						if (pair.id !== id) continue;
						const was = pair.labels[criterion];
						if (was && was !== pick)
							body.changes = [
								...(body.changes ?? []),
								{
									pair: id,
									criterion,
									from: was,
									to: pick,
									by: "person",
									at: now(),
								},
							];
						pair.labels[criterion] = pick;
					}
					database.run("UPDATE calibrations SET body = ? WHERE n = ?", [
						JSON.stringify(body),
						n,
					]);
				})(),
			/** The person confirms the draw's labels: none changes after. */
			confirm: (n: number): void =>
				database.transaction(() => {
					const row = database
						.query<{ body: string }, [number]>(
							"SELECT body FROM calibrations WHERE n = ?",
						)
						.get(n);
					if (!row) return;
					const body = JSON.parse(row.body) as Pick<
						CalibrationSet,
						"confirmed"
					>;
					body.confirmed ??= now();
					database.run("UPDATE calibrations SET body = ? WHERE n = ?", [
						JSON.stringify(body),
						n,
					]);
				})(),
		},
	};
}
