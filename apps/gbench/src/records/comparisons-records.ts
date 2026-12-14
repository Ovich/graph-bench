// The comparisons of versions and their pairs (the compare spec): what was set up, and what the judges picked. What the
// picks come to is worked out where it is read, never stored.
import type { Database } from "bun:sqlite";
import type { CaseFacts, Comparison, Side } from "@graph-bench/contracts";

/** What a comparison was started with. */
export interface ComparisonSetup
	extends Pick<
		Comparison,
		| "kind"
		| "fresh"
		| "choseBy"
		| "fromStart"
		| "replies"
		| "failed"
		| "messagesLeftOut"
	> {
	criteria: { name: string; asks: string }[];
	/** The project's own instructions to the judge: their name, `coach@3f2a`. */
	judge?: string;
	/** Too many sends failed on one side. */
	isShort: boolean;
	/** By case. */
	facts: Record<string, CaseFacts>;
	/** The judges' files, in order: the pair at `file` 1 is in the first. */
	files: string[];
	/** Pairs with no usable pick went to a fresh judge once. */
	askedAgain?: true;
}

export interface ComparisonRecord {
	id: number;
	experiment: number;
	/** Versions' keys. */
	a: string;
	b: string;
	at: string;
	ended?: string;
	setup: ComparisonSetup;
}

export interface PairSide {
	variant: string;
	n: number;
	/** As the judge read it. */
	text: string;
}

export interface PairRecord {
	n: number;
	/** What the judge calls it; another for each order. */
	blindId: string;
	case: string;
	a: PairSide;
	b: PairSide;
	/** The side shown first. */
	first: Side;
	/** Its file's place from 1; absent for a pair no judge has to read. */
	file?: number;
	better?: Side | "tie";
	grades?: Record<Side, Record<string, number>>;
	why?: string;
}

type Row = Record<string, string | number | null>;
const json = (value: unknown) =>
	value === undefined ? null : JSON.stringify(value);
const parsed = <Value>(value: string | number | null | undefined) =>
	value == null ? undefined : (JSON.parse(String(value)) as Value);

const comparisonOf = (row: Row): ComparisonRecord => ({
	id: Number(row.id),
	experiment: Number(row.experiment),
	a: String(row.a),
	b: String(row.b),
	at: String(row.at),
	...(row.ended ? { ended: String(row.ended) } : {}),
	setup: parsed<ComparisonSetup>(row.setup ?? null) as ComparisonSetup,
});

const pairOf = (row: Row): PairRecord => {
	const sideOf = (side: Side): PairSide => ({
		variant: String(row[`${side}_variant`]),
		n: Number(row[`${side}_n`]),
		text: String(row[`${side}_text`]),
	});
	return {
		n: Number(row.n),
		blindId: String(row.blind_id),
		case: String(row.case_name),
		a: sideOf("a"),
		b: sideOf("b"),
		first: row.first as Side,
		file: row.file === null ? undefined : Number(row.file),
		better: (row.better ?? undefined) as PairRecord["better"],
		grades: parsed<PairRecord["grades"]>(row.grades ?? null),
		why: row.why === null ? undefined : String(row.why),
	};
};

export const comparisonReadsOf = (database: Database) => ({
	comparisons: {
		get: (id: number): ComparisonRecord | undefined => {
			const row = database
				.query<Row, [number]>("SELECT * FROM comparisons WHERE id = ?")
				.get(id);
			return row ? comparisonOf(row) : undefined;
		},
		/** Oldest first. */
		of: (experiment: number): ComparisonRecord[] =>
			database
				.query<Row, [number]>(
					"SELECT * FROM comparisons WHERE experiment = ? ORDER BY id",
				)
				.all(experiment)
				.map(comparisonOf),
		pairsOf: (id: number): PairRecord[] =>
			database
				.query<Row, [number]>(
					"SELECT * FROM comparison_pairs WHERE comparison = ? ORDER BY n",
				)
				.all(id)
				.map(pairOf),
	},
});

export function comparisonWritesOf(database: Database, now: () => string) {
	const reads = comparisonReadsOf(database);
	return {
		comparisons: {
			...reads.comparisons,
			/** With its pairs, whole or not at all; `setupOf` is told the number it got. */
			add: (
				made: Pick<ComparisonRecord, "experiment" | "a" | "b">,
				pairs: PairRecord[],
				setupOf: (id: number) => ComparisonSetup,
			): number =>
				database.transaction(() => {
					const id = Number(
						database.run(
							"INSERT INTO comparisons (experiment, a, b, at, setup) VALUES (?, ?, ?, ?, '{}')",
							[made.experiment, made.a, made.b, now()],
						).lastInsertRowid,
					);
					for (const { n, blindId, a, b, first, ...pair } of pairs)
						database.run(
							"INSERT INTO comparison_pairs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
							[
								...[id, n, blindId, pair.case, a.variant, a.n, a.text],
								...[b.variant, b.n, b.text, first, pair.file ?? null],
								...[pair.better ?? null, json(pair.grades), pair.why ?? null],
							],
						);
					database.run("UPDATE comparisons SET setup = ? WHERE id = ?", [
						JSON.stringify(setupOf(id)),
						id,
					]);
					return id;
				})(),
			/** What the judges said, and what became of the comparison with it. */
			pick: (
				id: number,
				picked: PairRecord[],
				change: { setup?: ComparisonSetup; isEnded?: boolean },
			): void =>
				database.transaction(() => {
					for (const pair of picked)
						database.run(
							"UPDATE comparison_pairs SET blind_id = ?, file = ?, better = ?, grades = ?, why = ? WHERE comparison = ? AND n = ?",
							[
								...[pair.blindId, pair.file ?? null, pair.better ?? null],
								...[json(pair.grades), pair.why ?? null, id, pair.n],
							],
						);
					if (change.setup)
						database.run("UPDATE comparisons SET setup = ? WHERE id = ?", [
							JSON.stringify(change.setup),
							id,
						]);
					if (change.isEnded)
						database.run("UPDATE comparisons SET ended = ? WHERE id = ?", [
							now(),
							id,
						]);
				})(),
		},
	};
}
