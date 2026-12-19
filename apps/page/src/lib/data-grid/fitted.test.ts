// How columns share the room: whole while there is enough, the spare one gone first, then each in its turn to its least.
import { expect, test } from "bun:test";
import { type ColumnFit, fitted } from "./fitted";

/** A version's name, what it changed, two marks under their names, how many comparisons it is in. */
const columns: ColumnFit[] = [
	{},
	{ givesWay: 1, least: 100, reads: 160 },
	{ givesWay: 2, least: 40 },
	{ givesWay: 2, least: 40 },
	{ isSpare: true },
];
const natural = [60, 400, 70, 110, 100];

test("everything whole while there is room; what reads cut is cut before anything goes", () => {
	expect(fitted(columns, natural, 740)).toEqual(natural);
	expect(fitted(columns, natural, 2000)).toEqual(natural);
	expect(fitted(columns, natural, 500)).toEqual([60, 160, 70, 110, 100]);
});

test("then the spare column goes, and its room is the names'", () => {
	expect(fitted(columns, natural, 499)).toEqual([60, 259, 70, 110, 0]);
	expect(fitted(columns, natural, 340)).toEqual([60, 100, 70, 110, 0]);
});

test("then each gives way in its turn, those of one turn alike and none under its least", () => {
	expect(fitted(columns, natural, 310)).toEqual([60, 100, 55, 95, 0]);
	expect(fitted(columns, natural, 260)).toEqual([60, 100, 40, 60, 0]);
	// no room at all: the least, scrolled
	expect(fitted(columns, natural, 100)).toEqual([60, 100, 40, 40, 0]);
});
