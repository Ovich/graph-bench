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
		humanWords: [],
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

test("the same edit with no reason is one row over both calls, and rows come newest first", () => {
	const rows = experimentRowsOf(
		detailOf([
			round("l", [], { baseline: true }),
			round("l-2", [], { edit: "e1" }),
			round("l-3", [], { edit: "e1" }),
			round("l-4", [], { why: "later", at: "2026-12-12T11:00:00.000Z" }),
		]),
		new Map(),
	);
	expect(rows.ideas.map((row) => row.variants)).toEqual([
		["l-4"],
		["l-2", "l-3"],
	]);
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

test("a lab brought in with a reason of its own is a version, as the bench says it; every sample and dollar is in one row", () => {
	const sent = (
		lab: string,
		variant: string,
		why: string | undefined,
		more: Partial<ExperimentRound> = {},
	) =>
		round(variant, [], {
			lab,
			...(why ? { why } : {}),
			// the bench marks the original's requests alone
			...(variant === lab && why !== "judge it" ? { baseline: true } : {}),
			tryCount: 3,
			cost: 0.5,
			...more,
		});
	const detail = {
		...detailOf([]),
		calls: [
			// the recorded request, and what was made from it
			{
				lab: "rome",
				rounds: [
					sent("rome", "rome", undefined),
					sent("rome", "rome-2", "shorter"),
				],
			},
			// judges' calls, brought in whole: two labs, one reason
			{ lab: "judge_1", rounds: [sent("judge_1", "judge_1", "judge it")] },
			{
				lab: "judge_2",
				rounds: [sent("judge_2", "judge_2", "judge it", { cost: 20 })],
			},
			// sent again under the reason it was brought in with: still its lab's original
			{
				lab: "oslo",
				rounds: [
					sent("oslo", "oslo", "shorter"),
					sent("oslo", "oslo-2", "shorter"),
				],
			},
		],
	} as unknown as ExperimentDetail;
	const rows = experimentRowsOf(detail, new Map());
	expect(
		rows.ideas.map((row) => [row.title, row.variants.toSorted()]).toSorted(),
	).toEqual([
		["judge it", ["judge_1", "judge_2"]],
		["shorter", ["oslo-2", "rome-2"]],
	]);
	expect(rows.original?.variants.toSorted()).toEqual(["oslo", "rome"]);
	const all = [...rows.ideas, ...(rows.original ? [rows.original] : [])];
	expect(all.reduce((sum, row) => sum + row.tryCount, 0)).toBe(18);
	expect(rows.tryCount).toBe(18);
	expect(all.reduce((sum, row) => sum + row.cost, 0)).toBe(22.5);
});
