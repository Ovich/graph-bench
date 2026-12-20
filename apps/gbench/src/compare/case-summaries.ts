// Each case of a comparison over its pairs (node-replay T13, research recs 1 and 2): wins, ties and losses of the second
// version over every pair and reading, the paired difference per reading as `rates` gives it, and how far the case's
// own samples spread, flagged unstable past a threshold. Worked out on the instance for the page (AGENTS.md rule 0f).
import type {
	CaseSummary,
	CriterionVerdict,
	PairReadingSummary,
	PairRow,
	WinsTiesLosses,
} from "@graph-bench/contracts";

/** A spread from here on marks the case unstable: two grade points apart, a check both passing and failing. */
export const UNSTABLE_SPREAD = 0.5;

/** A single grade's range, 1 to 5: what a spread of 1 spans. */
const GRADE_RANGE = 4;

/** Which way one pair's answers on one reading lean: the second version better, even, worse; none unanswered. */
function leanOf(reading: PairReadingSummary): "win" | "tie" | "loss" | "none" {
	if (reading.bShare !== undefined)
		return reading.bShare > 0.5 ? "win" : reading.bShare < 0.5 ? "loss" : "tie";
	if (reading.a === undefined || reading.b === undefined) return "none";
	return reading.b > reading.a ? "win" : reading.b < reading.a ? "loss" : "tie";
}

const scaleOf = (reading: PairReadingSummary) => (value: number) =>
	reading.grader === "single" ? (value - 1) / GRADE_RANGE : value;

const rangeOf = (values: number[]) =>
	values.length > 1 ? Math.max(...values) - Math.min(...values) : 0;

/** The range one reading's answers take over the case's pairs, on a scale of 0 to 1: the picks' share, or each side's
 * grade or pass apart, the wider. */
function readingSpread(on: PairReadingSummary[]): number {
	const valuesOf = (pick: (each: PairReadingSummary) => number | undefined) =>
		on.flatMap((each) => {
			const value = pick(each);
			return value === undefined ? [] : [scaleOf(each)(value)];
		});
	if (on.some((each) => each.bShare !== undefined))
		return rangeOf(valuesOf((each) => each.bShare));
	return Math.max(
		rangeOf(valuesOf((each) => each.a)),
		rangeOf(valuesOf((each) => each.b)),
	);
}

/** The widest spread of any reading over the case's pairs, and that reading. */
function spreadOf(rows: PairRow[]): CaseSummary["spread"] {
	const byReading = Map.groupBy(
		rows.flatMap((row) => row.readings),
		(each) => each.reading,
	);
	let widest: CaseSummary["spread"] = { value: 0 };
	for (const [reading, on] of byReading) {
		const value = readingSpread(on);
		if (value > widest.value) widest = { value, reading };
	}
	return widest;
}

/** Wins, ties and losses of the second version over these answers; an unanswered one counts in none. */
function tallyOf(readings: PairReadingSummary[]): WinsTiesLosses {
	const wtl = { wins: 0, ties: 0, losses: 0 };
	for (const reading of readings) {
		const lean = leanOf(reading);
		if (lean === "win") wtl.wins++;
		else if (lean === "tie") wtl.ties++;
		else if (lean === "loss") wtl.losses++;
	}
	return wtl;
}

/** Each case of the pairs, in their order, with its paired differences from the verdicts, each once all its pairs have it, and what they count it with. */
export function caseSummariesOf(
	rows: PairRow[],
	verdicts: CriterionVerdict[],
	conversations: Record<string, string> = {},
): CaseSummary[] {
	return [...Map.groupBy(rows, (row) => row.case)].map(([name, held]) => {
		const wtl = tallyOf(held.flatMap((row) => row.readings));
		const spread = spreadOf(held);
		const conversation = conversations[name];
		const pending = new Set(
			held.flatMap(({ readings }) =>
				readings.filter((each) => each.pending).map(({ reading }) => reading),
			),
		);
		return {
			case: name,
			...(conversation ? { conversation } : {}),
			pairs: held.length,
			wtl,
			deltas: verdicts.flatMap((verdict) => {
				const found = verdict.deltas.find((each) => each.case === name);
				return found && !pending.has(verdict.reading)
					? [{ reading: verdict.reading, delta: found.delta }]
					: [];
			}),
			spread,
			unstable: spread.value >= UNSTABLE_SPREAD,
		};
	});
}
