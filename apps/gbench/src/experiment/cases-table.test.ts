// The cases of a version as the agent reads them: the page's signs, those lost first, a reason for each lost replay.
import { expect, test } from "bun:test";
import type { PairReadingSummary } from "@graph-bench/contracts";
import { type CasesTable, casesTableLines } from "./cases-table";

const column = (name: string, nth: number, mustNotWorsen = false) => ({
	name,
	nth,
	mustNotWorsen,
});
const replays = (...each: PairReadingSummary[][]) =>
	each.map((readings, at) => ({
		at: at + 1,
		row: { id: `p${at}`, case: "r1", readings },
	}));
const pick = (bShare: number, more = {}): PairReadingSummary => ({
	reading: "says when",
	grader: "pairwise",
	bShare,
	...more,
});
const yes = (a: number, b: number): PairReadingSummary => ({
	reading: "keeps the facts",
	grader: "yes or no",
	a,
	b,
});

test("a sign a replay, a column a criterion: better, worse, same, judges apart; an answer where both agree, the change alone with an arrow", () => {
	const table: CasesTable = {
		columns: [column("says when", 1), column("keeps the facts", 2, true)],
		cases: [
			{
				name: "refund",
				shows: "a refund refused",
				replays: replays(
					[pick(0), yes(1, 1)],
					[pick(0.5), yes(1, 0)],
					[pick(1), yes(0, 0)],
				),
			},
			{
				name: "r2",
				replays: replays(
					[pick(0.5, { ordersDisagree: true }), yes(1, 1)],
					[pick(1), yes(0, 1)],
				),
			},
		],
	};
	const [head, legend, ...rows] = casesTableLines(table);
	expect(head).toContain(
		"1 says when · 2 keeps the facts (must not get worse)",
	);
	expect(legend).toContain("lost on what must not get worse first");
	expect(rows).toEqual([
		"            1       2",
		"    refund  ↓ = ↑   Y Y→N N   a refund refused",
		"    r2      ± ↑     Y N→Y",
	]);
});

test("grades and checks as the page has them; nothing before a judge has answered", () => {
	const graded: PairReadingSummary = {
		reading: "g",
		grader: "single",
		a: 5,
		b: 4,
	};
	const check: PairReadingSummary = {
		reading: "c",
		grader: "programmatic",
		a: 1,
		b: 0,
	};
	const columns = [column("g", 1), column("c", 2, true)];
	const rows = casesTableLines({
		columns,
		cases: [{ name: "r1", replays: replays([graded, check]) }],
	});
	expect(rows.at(-1)).toBe("    r1  5→4   ✓→✕");
	expect(
		casesTableLines({
			columns,
			cases: [
				{
					name: "r1",
					replays: replays([{ reading: "g", grader: "single", pending: true }]),
				},
			],
		}),
	).toEqual([]);
});
