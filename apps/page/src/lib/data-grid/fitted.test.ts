// How columns share the room: whole while there is enough, then each in its turn to its least, a head never cut.
import { expect, test } from "bun:test";
import { type ColumnFit, fitted, headLeast } from "./fitted";

/** A version's name, what it changed, two marks under their names. */
const columns: ColumnFit[] = [
	{},
	{ givesWay: 1, least: 100 },
	{ givesWay: 2, least: 40 },
	{ givesWay: 2, least: 40 },
];
const natural = [60, 400, 70, 110];
const heads = [
	[50, 80, 30, 60],
	[50, 80, 30, 45],
];
const at = (room: number) => fitted(columns, natural, heads, room);

test("everything whole while there is room", () => {
	expect(at(640)).toEqual(natural);
	expect(at(2000)).toEqual(natural);
});

test("then each gives way in its turn, those of one turn alike, none under its least nor its head", () => {
	expect(at(500)).toEqual([60, 260, 70, 110]);
	expect(at(340)).toEqual([60, 100, 70, 110]);
	expect(at(310)).toEqual([60, 100, 55, 95]);
	expect(at(265)).toEqual([60, 100, 40, 65]);
	// no room at all: the least, scrolled
	expect(at(100)).toEqual([60, 100, 40, 45]);
});

test("a column told its width has it whatever it holds, and one that fills has the room left, at its least without any", () => {
	const told: ColumnFit[] = [
		{},
		{ fills: true, least: 100 },
		{ width: 76, givesWay: 1, least: 40 },
	];
	const of = (held: number[], room: number) =>
		fitted(told, held, [[20, 60, 50]], room);
	expect(of([60, 300, 10], 400)).toEqual([60, 264, 76]);
	expect(of([60, 20, 500], 400)).toEqual([60, 264, 76]);
	expect(of([60, 20, 500], 220)).toEqual([60, 100, 60]);
	// no wider than it is read in: the rest stays empty after the last one
	const capped = told.map((each) =>
		each.fills ? { ...each, most: 200 } : each,
	);
	expect(fitted(capped, [60, 20, 10], [[20, 60, 50]], 900)).toEqual([
		60, 200, 76,
	]);
	expect(fitted([{ most: 300 }], [700], [[20]], 900)).toEqual([300]);
	// of two that fill, the one with a widest has the room first, the other what is left; they give way in their order
	const two: ColumnFit[] = [
		{ fills: true, width: 290, least: 220, givesWay: 1 },
		{ fills: true, width: 170, least: 120, most: 260, givesWay: 2 },
	];
	expect(
		[900, 500, 460, 400, 300].map((room) =>
			fitted(two, [10, 10], [[0, 0]], room),
		),
	).toEqual([
		[640, 260],
		[290, 210],
		[290, 170],
		[230, 170],
		[220, 120],
	]);
});

test("a head is read whole in so many lines at most, broken where it is narrowest", () => {
	const letters = (words: string) => words.length;
	expect(headLeast("keeps to the facts", letters, 2)).toBe(9);
	expect(headLeast("keeps to the facts", letters, 3)).toBe(6);
	expect(headLeast("length", letters, 2)).toBe(6);
	expect(headLeast("keeps-to-the-facts", letters, 2)).toBe(9);
	expect(headLeast("under-30", letters, 2)).toBe(6);
});
