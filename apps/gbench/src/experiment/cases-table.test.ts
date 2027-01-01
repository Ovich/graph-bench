// The cases of a version as the agent reads them: the page's signs, those lost first, a reason for each lost replay.
import { expect, test } from "bun:test";
import type {
	CriterionVerdict,
	PairReadingSummary,
} from "@graph-bench/contracts";
import {
	asNumbered,
	type CasesTable,
	casesTableLines,
	sharedOut,
} from "./cases-table";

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
		"  of 5 pairs: says when differs 3 · keeps the facts differs 2 · judges disagree 1",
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
	expect(rows.at(-2)).toBe("    r1  5→4   ✓→✕");
	expect(rows.at(-1)).toBe(
		"  of 1 pair: g differs 1 · c differs 1 · a check fails 1",
	);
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

test("a case whole, after its replays: its change on the first criterion, and that it is unstable, each said in the legend", () => {
	const [, legend, head, one, two, counts] = casesTableLines({
		columns: [column("says when", 1)],
		cases: [
			{
				name: "r1",
				delta: "+33",
				isUnstable: true,
				shows: "a refund",
				replays: replays([pick(1)], [pick(0)], [pick(1)]),
			},
			{ name: "r2", delta: "0", replays: replays([pick(0.5)]) },
		],
	});
	expect(legend).toContain("Δ the case's change on 1; unstable: its replays");
	expect(head).toMatch(/^ +1 +Δ$/);
	expect(one).toBe("    r1  ↑ ↓ ↑   +33     unstable   a refund");
	expect(two).toBe("    r2  =       0");
	expect(counts).toBe(
		"  of 4 pairs: says when differs 3 · in an unstable case 3",
	);
});

test("the main criterion has four of the eight reasons, however many the others lost; what one leaves the other takes", () => {
	const lost = (nth: number, times: number) =>
		Array.from({ length: times }, () => ({ column: { nth } }));
	const nths = (its: { column: { nth: number } }[]) =>
		its.map(({ column }) => column.nth).join("");
	expect(nths(sharedOut([...lost(3, 9), ...lost(1, 18)]))).toBe("11113333");
	expect(nths(sharedOut([...lost(1, 18), ...lost(2, 1)]))).toBe("11111112");
	expect(nths(sharedOut([...lost(2, 9), ...lost(1, 1)]))).toBe("12222222");
});

test("criteria are numbered as the page numbers them: graded after those to improve, unless graded is the main one; guards last; at two steps, what one sees first", () => {
	const asked = (
		reading: string,
		grader: CriterionVerdict["grader"],
		{ guardrail, at = "write" }: { guardrail?: true; at?: string } = {},
	) =>
		({
			reading,
			grader,
			nodes: [at],
			...(guardrail ? { guardrail } : {}),
		}) as CriterionVerdict;
	const names = (its: CriterionVerdict[]) => its.map(({ reading }) => reading);
	const guard = asked("facts", "yes or no", { guardrail: true });
	const [reads, grade, place] = [
		asked("reads", "pairwise"),
		asked("grade", "single"),
		asked("place", "pairwise"),
	];
	expect(names(asNumbered([guard, reads, grade, place], undefined))).toEqual([
		"reads",
		"place",
		"grade",
		"facts",
	]);
	expect(names(asNumbered([grade, reads, guard], undefined))).toEqual([
		"grade",
		"reads",
		"facts",
	]);
	const seen = asked("sent", "pairwise", { at: "send" });
	expect(names(asNumbered([reads, seen], "send"))).toEqual(["sent", "reads"]);
});
