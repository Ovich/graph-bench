// The calls' table: what a line shows where not all of it fits, and in which order the calls come.
import { expect, test } from "bun:test";
import type { ExperimentDetail, ExperimentRound } from "@graph-bench/contracts";
import { distinctTitles } from "../lib/distinct-titles";
import { columnsOf, drawnTo } from "./calls-table";
import { type CallLane, experimentRowsOf } from "./idea-rows";

const round = (
	lab: string,
	at: string,
	more: Partial<ExperimentRound> = {},
): ExperimentRound => ({
	lab,
	variant: lab,
	round: 1,
	kind: "try",
	at: `2026-12-14T${at}:00.000Z`,
	tryCount: 2,
	cost: null,
	dot: "open",
	peers: [],
	disagreement: false,
	grades: [],
	baseline: true,
	...more,
});

const lanesOf = (rounds: ExperimentRound[][]): CallLane[] =>
	experimentRowsOf(
		{
			id: "exp:1",
			mandate: { involve: { mode: "at-end" }, peers: [], checks: [] },
			calls: rounds.map((each) => ({ lab: each[0]?.lab, rounds: each })),
			verdicts: [],
			events: [],
			personWords: [],
		} as unknown as ExperimentDetail,
		new Map(),
	).original?.lanes ?? [];

test("the calls come by when their newest round started, the newest first; a reply that came in moves none", () => {
	const named = (lanes: CallLane[]) => lanes.map((lane) => lane.lab);
	const first = round("first", "10:00");
	const second = round("second", "10:05");
	expect(named(lanesOf([[first], [second]]))).toEqual(["second", "first"]);
	expect(named(lanesOf([[{ ...first, tryCount: 9 }], [second]]))).toEqual([
		"second",
		"first",
	]);
	const again = round("first", "10:09", { round: 2 });
	expect(named(lanesOf([[first, again], [second]]))).toEqual([
		"first",
		"second",
	]);
});

const lane = (counts: Record<string, [number, number]>) =>
	({
		lab: "l",
		variant: "l",
		at: new Date().toISOString(),
		own: [{ out: [40], tryCount: 1 }],
		counts: new Map(Object.entries(counts)),
		originalCounts: new Map(Object.entries(counts)),
	}) as unknown as CallLane;

test("narrower, a column goes and the name keeps its room: never a second line", () => {
	const checks = ["dates", "length", "tone", "closed"];
	const lanes = [
		lane({ dates: [3, 6], length: [4, 6], tone: [5, 6], closed: [6, 6] }),
	];
	const seen = [1000, 620, 480, 400, 300, 220].map((width) => {
		const { columns, nameWidth } = columnsOf(lanes, checks, true, width);
		expect(nameWidth).toBeGreaterThanOrEqual(width > 220 ? 128 : 60);
		return (
			columns.checks.length * 10 +
			columns.checks.filter((check) => check.from).length +
			Number(columns.tries)
		);
	});
	expect(seen).toEqual([...seen].sort((a, b) => b - a));
	expect(seen[0]).toBe(45);
	expect(seen.at(-1)).toBeLessThan(40);
});

test("fifty are drawn; a call being read that others push down keeps fifty under it", () => {
	expect(drawnTo(50, -1)).toBe(50);
	expect(drawnTo(50, 48)).toBe(99);
	expect(drawnTo(50, 300)).toBe(351);
	expect(drawnTo(400, 300)).toBe(400);
});

test("a check none of the calls drawn has a mark for has no column", () => {
	const { columns } = columnsOf(
		[lane({ dates: [1, 1], tone: [0, 0] })],
		["dates", "length", "tone"],
		false,
		700,
	);
	expect(columns.checks.map((check) => check.name)).toEqual(["dates"]);
});

test("names cut to the room stay apart by the words that tell them apart", () => {
	const names = [
		"wb-r5-vs-r4b-day-plan-bergen-night-lost-1-b-4",
		"wb-r5-vs-r4b-day-plan-bergen-night-lost-1-a-4",
		"wb-r5-vs-r4b-day-plan-accra-date-moved-1-a-4",
	];
	for (const room of [50, 34, 24]) {
		const cut = distinctTitles(names, room);
		expect(new Set(cut).size).toBe(3);
		for (const name of cut) expect(name.length).toBeLessThanOrEqual(room);
	}
});
