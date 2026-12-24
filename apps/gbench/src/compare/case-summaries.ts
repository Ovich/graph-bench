// Each case of a comparison over its pairs (node-replay T13, research recs 1 and 2): the paired difference per reading as
// `rates` gives it, on the answers in, and how far the case's own samples spread, flagged unstable past a threshold. Worked out on the instance for the page (AGENTS.md rule 0f).
import type {
	CaseSummary,
	CriterionVerdict,
	PairReadingSummary,
	PairRow,
	Way,
} from "@graph-bench/contracts";

/** A spread from here on marks the case unstable: two grade points apart, a check both passing and failing. */
export const UNSTABLE_SPREAD = 0.5;

/** A single grade's range, 1 to 5: what a spread of 1 spans. */
const GRADE_RANGE = 4;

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

const wayOf = (delta: number): Way =>
	delta > 0 ? "better" : delta < 0 ? "worse" : "same";

/** Each case of the pairs, in their order, with its paired differences from the verdicts, the same cases they count, and what they count it with. */
export function caseSummariesOf(
	rows: PairRow[],
	verdicts: CriterionVerdict[],
	conversations: Record<string, string> = {},
	picked: readonly string[] = [],
): CaseSummary[] {
	const main = verdicts.find(({ guardrail }) => !guardrail);
	return [...Map.groupBy(rows, (row) => row.case)].map(([name, held]) => {
		const spread = spreadOf(held);
		const conversation = conversations[name];
		const onGoal = main?.deltas.find((each) => each.case === name)?.delta;
		return {
			case: name,
			...(conversation ? { conversation } : {}),
			pairs: held.length,
			deltas: verdicts.flatMap((verdict) => {
				const found = verdict.deltas.find((each) => each.case === name);
				return found ? [{ reading: verdict.reading, delta: found.delta }] : [];
			}),
			spread,
			...(onGoal === undefined ? {} : { goal: wayOf(onGoal) }),
			unstable: spread.value >= UNSTABLE_SPREAD,
			...(picked.includes(name) ? { picked: true as const } : {}),
		};
	});
}
