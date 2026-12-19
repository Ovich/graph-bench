// The person's calibrations of an experiment's graders (node-replay#D14): each draw with its pairs and labels, each skip in
// their words, and the agent's translations of samples, for the person's eyes alone. Their own tables: nothing a judge
// reads is ever written from them. What the labels mean is `compare/`'s; this is only their rows.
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

/** What the graders were told when a draw or skip was made: a change of any part asks for calibration again. */
export interface CalibrationBasis {
	/** Each LLM-graded criterion's fingerprint (question, anchors, brief, grader, nodes). */
	criteria: Record<string, string>;
	/** The judges' model, as `calibrate --judge-model` named it. */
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

/** The person chose not to calibrate, in their words, under the basis then in force. */
export interface CalibrationSkipRecord {
	n: number;
	experiment: number;
	kind: "skip";
	at: string;
	words: string;
	basis: CalibrationBasis;
}

export type CalibrationRecord = CalibrationSetRecord | CalibrationSkipRecord;

type Body = Omit<CalibrationSetRecord, "n" | "experiment" | "kind" | "at">;
type SkipBody = Omit<CalibrationSkipRecord, "n" | "experiment" | "kind" | "at">;

interface Row {
	n: number;
	experiment: number;
	kind: CalibrationRecord["kind"];
	body: string;
	at: string;
}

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
		/** Draws and skips, oldest first. */
		of: (experiment: number): CalibrationRecord[] =>
			database
				.query<Row, [number]>(
					"SELECT * FROM calibration_draws WHERE experiment = ? ORDER BY n",
				)
				.all(experiment)
				.map(recordOf),
	},
	translations: {
		/** The agent's translations of these samples, by sample id. */
		of: (sampleIds: readonly string[]): Map<string, string> =>
			new Map(
				sampleIds.flatMap((id) => {
					const row = database
						.query<{ text: string }, [string]>(
							"SELECT text FROM sample_translations WHERE sample_id = ?",
						)
						.get(id);
					return row ? [[id, row.text] as const] : [];
				}),
			),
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
		translations: {
			...reads.translations,
			/** Kept, or replaced for a sample translated again. */
			add: (lines: ReadonlyMap<string, string>) =>
				database.transaction(() => {
					for (const [id, text] of lines)
						database.run(
							"INSERT OR REPLACE INTO sample_translations (sample_id, text, at) VALUES (?, ?, ?)",
							[id, text, now()],
						);
				})(),
		},
		calibrations: {
			...reads.calibrations,
			/** A new draw, or a skip, its number given back. */
			add: (
				experiment: number,
				kind: CalibrationRecord["kind"],
				body: Body | SkipBody,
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
