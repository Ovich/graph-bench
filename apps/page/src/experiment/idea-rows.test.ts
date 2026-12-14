import { expect, test } from "bun:test";
import type {
	ExperimentDetail,
	ExperimentRound,
	RoundGrades,
} from "@graph-bench/contracts";
import { experimentRowsOf } from "./idea-rows";

const round = (
	variant: string,
	grades: RoundGrades[],
	more: Partial<ExperimentRound> = {},
): ExperimentRound => ({
	lab: "l",
	variant,
	round: 1,
	kind: "try",
	at: "2026-12-12T10:00:00.000Z",
	tryCount: 1,
	cost: null,
	dot: "open",
	peers: [],
	disagreement: false,
	grades,
	...more,
});

const detailOf = (
	rounds: ExperimentRound[],
	verdicts: ExperimentDetail["verdicts"] = [],
) =>
	({
		id: "exp:1",
		mandate: { involve: { mode: "at-end" }, peers: [], checks: [] },
		calls: [{ lab: "l", rounds }],
		verdicts,
		events: [],
		personWords: [],
	}) as unknown as ExperimentDetail;

const mark = (by: string, pass: number, graded: number): RoundGrades => ({
	by,
	pass,
	graded,
});

test("two graders who disagree: the row counts one grader's marks, names it, and lists the other's; the original is read from the same grader", () => {
	const rows = experimentRowsOf(
		detailOf([
			round("l", [mark("judge-a", 1, 2), mark("judge-b", 1, 1)], {
				baseline: true,
			}),
			round("l-2", [mark("judge-a", 1, 1), mark("judge-b", 0, 1)], {
				why: "shorter",
			}),
		]),
		new Map(),
	);
	const [row] = rows.ideas;
	expect(row?.counts.get("passed")).toEqual([
		1,
		1,
		{ by: "judge-a", others: "judge-b 0/1" },
	]);
	// judge-a's, not judge-b's, who graded the original once
	expect(row?.originalCounts.get("passed")?.slice(0, 2)).toEqual([1, 2]);
});

test("one grader has no title", () => {
	const rows = experimentRowsOf(
		detailOf([round("l-2", [mark("judge-a", 1, 1)], { why: "shorter" })]),
		new Map(),
	);
	expect(rows.ideas[0]?.counts.get("passed")).toEqual([1, 1]);
});

test("the same edit with no reason is one row over both calls; a waiting original is the row that speaks", () => {
	const rows = experimentRowsOf(
		detailOf(
			[
				round("l", [], { baseline: true }),
				round("l-2", [], { edit: "e1" }),
				round("l-3", [], { edit: "e1" }),
			],
			[
				{
					variant: "l",
					kind: "keep",
					what: "as recorded",
					by: "agent",
					state: "waiting",
					at: "2026-12-12T10:05:00.000Z",
				} as never,
			],
		),
		new Map(),
	);
	expect(rows.ideas).toHaveLength(1);
	expect(rows.ideas[0]?.variants).toEqual(["l-2", "l-3"]);
	expect(rows.original?.verdict?.standing).toBe("to confirm");
});

test("where the original context has no reply there is nothing to compare: no figure from it, and the idea's row counts only the calls where both have one", () => {
	const original = (lab: string, more: Partial<ExperimentRound>) =>
		round(lab, [], { lab, baseline: true, ...more });
	const idea = (lab: string, pass: number) =>
		round(`${lab}-2`, [mark("judge", pass, 1)], {
			lab,
			why: "shorter",
			out: [10],
		});
	const rowsOf = (lost: Partial<ExperimentRound>) =>
		experimentRowsOf(
			{
				...detailOf([]),
				calls: [
					{
						lab: "answered",
						rounds: [
							original("answered", {
								grades: [mark("judge", 1, 1)],
								out: [20],
							}),
							idea("answered", 1),
						],
					},
					{ lab: "lost", rounds: [original("lost", lost), idea("lost", 0)] },
				],
			} as unknown as ExperimentDetail,
			new Map(),
		).ideas[0];
	for (const lost of [{ failed: 1 }, { sending: 1 }]) {
		const row = rowsOf(lost);
		expect(row?.counts.get("passed")).toEqual([1, 1]);
		expect(row?.originalCounts.get("passed")).toEqual([1, 1]);
		expect(row?.leftOut).toBe(1);
		const alone = row?.lanes.find((lane) => lane.lab === "lost");
		expect(alone?.compared).toBe(false);
		expect(alone?.counts.get("passed")).toEqual([0, 1]);
		expect(alone?.originalCounts.size).toBe(0);
	}
	expect(rowsOf({ out: [20] })?.counts.get("passed")).toEqual([1, 2]);
});

test("an idea whose only call has no original reply keeps its own count, with nothing beside it", () => {
	const [row] = experimentRowsOf(
		detailOf([
			round("l", [], { baseline: true, failed: 1 }),
			round("l-2", [mark("judge", 1, 1)], { why: "shorter", out: [10] }),
		]),
		new Map(),
	).ideas;
	expect(row?.counts.get("passed")).toEqual([1, 1]);
	expect(row?.originalCounts.size).toBe(0);
	expect(row?.leftOut).toBe(0);
});
