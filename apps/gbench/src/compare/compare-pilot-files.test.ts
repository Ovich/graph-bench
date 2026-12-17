// A pilot over the letters one file holds keeps every file: no case drawn is dropped (exp:20's compare:20 judged 5 of 10).
import { expect, test } from "bun:test";
import { filesOf, LETTERS_MOST } from "./compare-pairs";

const side = (id: number) => ({ variant: `v${id}`, n: id }) as never;

test("pairs over the letter cap split into files, and every pair of every case stays in them", () => {
	const pairs = Array.from({ length: 10 }, (_, at) => ({
		n: at + 1,
		case: `case-${at}`,
		a: side(at * 2),
		b: side(at * 2 + 1),
	}));
	// each pair a fifth of a file: ten of them need two files at least
	const files = filesOf(pairs, () => LETTERS_MOST / 5);
	expect(files.length).toBeGreaterThan(1);
	const kept = files.flat().map((pair) => pair.case);
	expect(new Set(kept)).toEqual(new Set(pairs.map((pair) => pair.case)));
	expect(kept).toHaveLength(10);
});
