// Pairs judged in the old format (criterion-verdicts#D2, T11): the picking judge graded each side per criterion and
// picked the pair as a whole (`better`, one `why`). Rewritten once, at the records' open, to a pick per criterion: the
// side its grade is higher on, a tie where equal, the pair's why kept as each criterion's why. `better` and the pair's
// `why` go; the grades stay (a criterion's bar and a calibration read them). Imported comparisons keep their whole pick.
import type { Database } from "bun:sqlite";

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

/** The pair with a pick per pairwise criterion its two sides were graded on; undefined when it was not of the old format. */
export function pairByCriterion(
	pair: OldPair,
	pairwise: ReadonlySet<string>,
): OldPair | undefined {
	if (pair.criteria || !pair.grades) return undefined;
	const { better: _whole, why, ...rest } = pair;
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

/** Every stored pair of the old format, rewritten in place; a second open finds none. */
export function pairsByCriterion(database: Database) {
	const comparisons = database
		.query<{ id: number; setup: string }, []>(
			`SELECT id, setup FROM comparisons WHERE id IN (SELECT DISTINCT comparison FROM comparison_pairs WHERE pair LIKE '%"grades":%' AND pair NOT LIKE '%"criteria":%') AND json_extract(setup, '$.kind') IS NOT 'imported'`,
		)
		.all();
	database.transaction(() => {
		for (const comparison of comparisons) {
			const setup = JSON.parse(comparison.setup) as {
				criteria?: StoredCriterion[];
			};
			const pairwise = new Set(
				(setup.criteria ?? [])
					.filter((each) => (each.grader ?? "pairwise") === "pairwise")
					.map((each) => each.name),
			);
			const rows = database
				.query<{ n: number; pair: string }, [number]>(
					"SELECT n, pair FROM comparison_pairs WHERE comparison = ?",
				)
				.all(comparison.id);
			for (const row of rows) {
				const next = pairByCriterion(JSON.parse(row.pair), pairwise);
				if (next)
					database.run(
						"UPDATE comparison_pairs SET pair = ? WHERE comparison = ? AND n = ?",
						[JSON.stringify(next), comparison.id, row.n],
					);
			}
		}
	})();
}
