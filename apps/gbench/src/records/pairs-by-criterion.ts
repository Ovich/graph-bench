// Pairs judged in the old format (criterion-verdicts#D2, T11): the picking judge graded each side per criterion and
// picked the pair as a whole (`better`, one `why`). Rewritten once, at the records' open, to a pick per criterion: the
// side its grade is higher on, a tie where equal, the pair's why kept as each criterion's why. `better` and the pair's
// `why` go; the grades stay (a criterion's bar and a calibration read them). A whole pick with no grades (two equal
// replies, an empty one, an import of before) stands on every criterion of its comparison (T30).
import type { Database } from "bun:sqlite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

type Side = "a" | "b";
type CriterionPicks = Record<string, { pick: Side | "tie"; why?: string }>;

interface OldPair {
	criteria?: CriterionPicks;
	better?: Side | "tie";
	grades?: Record<Side, Record<string, number>>;
	why?: string;
	[key: string]: unknown;
}

interface StoredCriterion {
	name: string;
	grader?: string;
}

/** An import of before named no criterion: its whole pick stands as one. */
const WHOLE_PICK = "the judge's pick";

/**
 * The pair with a pick per pairwise criterion its two sides were graded on, or its whole pick on each of `named`;
 * undefined when it was not of the old format.
 */
export function pairByCriterion(
	pair: OldPair,
	pairwise: ReadonlySet<string>,
	named: readonly string[] = [],
): OldPair | undefined {
	if (pair.criteria) return undefined;
	const { better: whole, why, ...rest } = pair;
	if (!pair.grades) {
		if (!whole) return undefined;
		const settled = { pick: whole, ...(why ? { why } : {}) };
		const names = named.length ? named : [WHOLE_PICK];
		return {
			...rest,
			criteria: Object.fromEntries(names.map((name) => [name, settled])),
		};
	}
	const { a, b } = pair.grades;
	const criteria: CriterionPicks = {};
	for (const name of Object.keys(a)) {
		const [onA, onB] = [a[name], b[name]];
		if (!pairwise.has(name) || onA === undefined || onB === undefined) continue;
		criteria[name] = {
			pick: onA > onB ? "a" : onA < onB ? "b" : "tie",
			...(why ? { why } : {}),
		};
	}
	return { ...rest, criteria };
}

const pairwiseOf = (criteria: readonly StoredCriterion[] = []) =>
	new Set(
		criteria
			.filter((each) => (each.grader ?? "pairwise") === "pairwise")
			.map((each) => each.name),
	);

/** A judge's answer line of the old format (`grades_1`, `grades_2`, one `why`) as the line asked now; else undefined. */
export function judgeLineByCriterion(
	line: string,
	pairwise: ReadonlySet<string>,
): string | undefined {
	let said: {
		pair?: unknown;
		criteria?: unknown;
		grades_1?: Record<string, number>;
		grades_2?: Record<string, number>;
		why?: string;
	};
	try {
		said = JSON.parse(line);
	} catch {
		return undefined;
	}
	if (!said || said.criteria || !said.grades_1 || !said.grades_2)
		return undefined;
	const picked = pairByCriterion(
		{ grades: { a: said.grades_1, b: said.grades_2 }, why: said.why },
		pairwise,
	)?.criteria as CriterionPicks;
	const criteria = Object.fromEntries(
		Object.entries(picked).map(([name, { pick, why }]) => [
			name,
			{ ...(why ? { why } : {}), pick: { a: "A", b: "B", tie: "tie" }[pick] },
		]),
	);
	return JSON.stringify({ pair: said.pair, criteria });
}

/** Every picking judge's answer file of the old format, rewritten on disk once; a later open finds none. */
export function judgeLinesByCriterion(database: Database) {
	const comparisons = database
		.query<{ setup: string }, []>(
			`SELECT setup FROM comparisons WHERE json_array_length(json_extract(setup, '$.files')) > 0`,
		)
		.all();
	for (const comparison of comparisons) {
		const setup = JSON.parse(comparison.setup) as {
			criteria?: StoredCriterion[];
			files: string[];
		};
		const pairwise = pairwiseOf(setup.criteria);
		for (const file of setup.files) {
			// beside the judge's file, as the compare module names it: `judge-1.txt`, `picks-1.jsonl`
			const answers = file.replace(/judge-(\d+)\.txt$/, "picks-$1.jsonl");
			if (answers === file || !existsSync(answers)) continue;
			const text = readFileSync(answers, "utf8");
			if (!text.includes('"grades_1"')) continue;
			const lines = text
				.split("\n")
				.map((line) => judgeLineByCriterion(line, pairwise) ?? line);
			writeFileSync(answers, lines.join("\n"));
		}
	}
}

/** Every stored pair of the old format, rewritten in place; a second open finds none. */
export function pairsByCriterion(database: Database) {
	const comparisons = database
		.query<{ id: number; setup: string }, []>(
			`SELECT id, setup FROM comparisons WHERE id IN (SELECT DISTINCT comparison FROM comparison_pairs WHERE (pair LIKE '%"grades":%' OR pair LIKE '%"better":%') AND pair NOT LIKE '%"criteria":%')`,
		)
		.all();
	database.transaction(() => {
		for (const comparison of comparisons) {
			const setup = JSON.parse(comparison.setup) as {
				criteria?: StoredCriterion[];
			};
			const pairwise = pairwiseOf(setup.criteria);
			const rows = database
				.query<{ n: number; pair: string }, [number]>(
					"SELECT n, pair FROM comparison_pairs WHERE comparison = ?",
				)
				.all(comparison.id);
			for (const row of rows) {
				const next = pairByCriterion(
					JSON.parse(row.pair),
					pairwise,
					(setup.criteria ?? []).map((each) => each.name),
				);
				if (next)
					database.run(
						"UPDATE comparison_pairs SET pair = ? WHERE comparison = ? AND n = ?",
						[JSON.stringify(next), comparison.id, row.n],
					);
			}
		}
	})();
}
