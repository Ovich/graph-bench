// The person's calibrations of an experiment's graders (node-replay#D14): each draw with its pairs and labels.
// Their own table: nothing a judge reads is ever written from it. What the labels mean is `compare/`'s; this is only its rows.
import type { Database } from "bun:sqlite";
import type { CalibrationLabel } from "@graph-bench/contracts";

/** One drawn pair: a comparison's pair, shown with `first`'s sample as output A, and what the grader said of it. */
export interface CalibrationPairRecord {
	id: string;
	comparison: number;
	/** The comparison's pair id. */
	pair: string;
	case: string;
	/** Its two samples' ids, the comparison's a and b. */
	samples: { a: string; b: string };
	first: "a" | "b";
	half: "random" | "split";
	/** By criterion: [output A, output B] as the person reads them. */
	outputs: Record<string, [string, string]>;
	/** By criterion: the grader's pick as A / tie / B, and its reason; never shown while labelling. */
	grader: Record<string, { label: CalibrationLabel; why?: string }>;
	labels: Record<string, CalibrationLabel>;
}

export interface CalibrationChange {
	pair: string;
	criterion: string;
	from: CalibrationLabel;
	to: CalibrationLabel;
	at: string;
}

/** What the graders were told when a draw was made: a change of any part asks for calibration again. */
export interface CalibrationBasis {
	/** Each LLM-graded criterion's fingerprint (question, anchors, brief, grader, nodes). */
	criteria: Record<string, string>;
	/** The judges' model, where an older draw named it. */
	judgeModel?: string;
	/** The fingerprint of the project's brief to the judges. */
	judgeBrief?: string;
}

export interface CalibrationSetRecord {
	n: number;
	experiment: number;
	kind: "calibrate" | "verify";
	at: string;
	criteria: string[];
	basis: CalibrationBasis;
	pairs: CalibrationPairRecord[];
	confirmed?: string;
	changes?: CalibrationChange[];
}

type Body = Omit<CalibrationSetRecord, "n" | "experiment" | "kind" | "at">;

interface Row {
	n: number;
	experiment: number;
	kind: CalibrationSetRecord["kind"];
	body: string;
	at: string;
}

const recordOf = (row: Row): CalibrationSetRecord =>
	({
		...JSON.parse(row.body),
		n: row.n,
		experiment: row.experiment,
		kind: row.kind,
		at: row.at,
	}) as CalibrationSetRecord;

export const calibrationReadsOf = (database: Database) => ({
	calibrations: {
		/** Draws, oldest first. */
		of: (experiment: number): CalibrationSetRecord[] =>
			database
				.query<Row, [number]>(
					"SELECT * FROM calibration_draws WHERE experiment = ? AND kind != 'skip' ORDER BY n",
				)
				.all(experiment)
				.map(recordOf),
	},
});

export function calibrationWritesOf(database: Database, now: () => string) {
	const reads = calibrationReadsOf(database);
	const bodyOf = (n: number): Body | undefined => {
		const row = database
			.query<{ body: string }, [number]>(
				"SELECT body FROM calibration_draws WHERE n = ?",
			)
			.get(n);
		return row ? (JSON.parse(row.body) as Body) : undefined;
	};
	const write = (n: number, body: Body) =>
		database.run("UPDATE calibration_draws SET body = ? WHERE n = ?", [
			JSON.stringify(body),
			n,
		]);
	return {
		calibrations: {
			...reads.calibrations,
			/** A new draw, its number given back. */
			add: (
				experiment: number,
				kind: CalibrationSetRecord["kind"],
				body: Body,
			): number =>
				Number(
					database.run(
						"INSERT INTO calibration_draws (experiment, kind, body, at) VALUES (?, ?, ?, ?)",
						[experiment, kind, JSON.stringify(body), now()],
					).lastInsertRowid,
				),
			/** A draw no one labelled, gone: it is drawn again. */
			remove: (n: number): void => {
				database.run("DELETE FROM calibration_draws WHERE n = ?", [n]);
			},
			/** Pairs no one labelled, out of their draw. */
			leaveOut: (n: number, pairs: readonly { id: string }[]): void => {
				const body = bodyOf(n);
				if (!body) return;
				const ids = new Set(pairs.map(({ id }) => id));
				write(n, {
					...body,
					pairs: body.pairs.filter(({ id }) => !ids.has(id)),
				});
			},
			/** One label of the person's; a label changed is kept with its time. */
			label: (
				n: number,
				pairId: string,
				criterion: string,
				pick: CalibrationLabel,
			): void =>
				database.transaction(() => {
					const body = bodyOf(n);
					const pair = body?.pairs.find((each) => each.id === pairId);
					if (!body || !pair) return;
					const was = pair.labels[criterion];
					if (was && was !== pick)
						body.changes = [
							...(body.changes ?? []),
							{ pair: pairId, criterion, from: was, to: pick, at: now() },
						];
					pair.labels[criterion] = pick;
					write(n, body);
				})(),
			/** The person confirms the draw's labels: none changes after. */
			confirm: (n: number): void =>
				database.transaction(() => {
					const body = bodyOf(n);
					if (!body) return;
					body.confirmed ??= now();
					write(n, body);
				})(),
		},
	};
}
