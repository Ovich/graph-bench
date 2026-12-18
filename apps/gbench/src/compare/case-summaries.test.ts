// A case over its pairs (node-replay T13): wins, ties and losses over pairs and readings, the paired differences from
// the verdicts, the spread of its own samples and the unstable flag.
import { expect, test } from "bun:test";
import type { CriterionVerdict, PairRow } from "@graph-bench/contracts";
import { caseSummariesOf } from "./case-summaries";

const row = (
	id: string,
	name: string,
	tone: { a: number; b: number },
	pick: number,
): PairRow => ({
	id,
	case: name,
	readings: [
		{ reading: "tone", criterion: "tone", grader: "single", ...tone },
		{ reading: "pick", criterion: "pick", grader: "pairwise", bShare: pick },
	],
});

const verdict = {
	reading: "tone",
	deltas: [
		{ case: "c1", delta: -1.5 },
		{ case: "c2", delta: 0 },
	],
} as CriterionVerdict;

test("a case counts wins, ties and losses over its pairs and readings, and takes its delta from the verdict", () => {
	const [one, two] = caseSummariesOf(
		[
			row("p1", "c1", { a: 4, b: 2 }, 0.5),
			row("p2", "c1", { a: 3, b: 4 }, 1),
			row("p3", "c2", { a: 3, b: 3 }, 0.5),
		],
		[verdict],
	);
	expect(one).toMatchObject({
		case: "c1",
		pairs: 2,
		wtl: { wins: 2, ties: 1, losses: 1 },
		deltas: [{ reading: "tone", delta: -1.5 }],
	});
	expect(two).toMatchObject({
		case: "c2",
		pairs: 1,
		wtl: { wins: 0, ties: 2, losses: 0 },
		unstable: false,
	});
});

test("a case whose own samples spread two grade points or more, or whose picks go both ways, is unstable", () => {
	const [steady] = caseSummariesOf(
		[
			row("p1", "c1", { a: 3, b: 3 }, 0.5),
			row("p2", "c1", { a: 4, b: 3 }, 0.5),
		],
		[],
	);
	expect(steady?.spread.value).toBe(0.25);
	expect(steady?.unstable).toBe(false);
	const [graded] = caseSummariesOf(
		[
			row("p1", "c1", { a: 2, b: 3 }, 0.5),
			row("p2", "c1", { a: 4, b: 3 }, 0.5),
		],
		[],
	);
	expect(graded).toMatchObject({
		spread: { value: 0.5, reading: "tone" },
		unstable: true,
	});
	const [picked] = caseSummariesOf(
		[row("p1", "c1", { a: 3, b: 3 }, 0), row("p2", "c1", { a: 3, b: 3 }, 1)],
		[],
	);
	expect(picked).toMatchObject({
		spread: { value: 1, reading: "pick" },
		unstable: true,
	});
});
