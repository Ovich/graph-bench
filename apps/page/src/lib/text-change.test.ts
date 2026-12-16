import { expect, test } from "bun:test";
import { wordDiff } from "./text-change";

const joined = (how: string, pieces: ReturnType<typeof wordDiff>) =>
	pieces
		.filter((piece) => piece.how === "same" || piece.how === how)
		.map((piece) => piece.text)
		.join("");

test("the words gone and come are told apart from what both texts share, and either text reads back", () => {
	const old = "two posts, the last one in Lyon, and a degree";
	const now = "two posts, the last one in Rome, then a degree";
	const pieces = wordDiff(old, now);
	expect(pieces.map((piece) => [piece.how, piece.text])).toEqual([
		["same", "two posts, the last one in "],
		["gone", "Lyon, and "],
		["came", "Rome, then "],
		["same", "a degree"],
	]);
	expect(joined("gone", pieces)).toBe(old);
	expect(joined("came", pieces)).toBe(now);
});

test("two texts too long to compare word by word still share their ends", () => {
	const middle = (word: string) =>
		Array.from({ length: 600 }, (_, n) => `${word}${n} `).join("");
	const pieces = wordDiff(
		`same start ${middle("a")}same end`,
		`same start ${middle("b")}same end`,
	);
	expect(pieces.map((piece) => piece.how)).toEqual([
		"same",
		"gone",
		"came",
		"same",
	]);
	expect(pieces[0]?.text).toBe("same start ");
});

test("a text only added to at its end has nothing gone", () => {
	expect(
		wordDiff("a plan ", "a plan for Rome").map((each) => each.how),
	).toEqual(["same", "came"]);
});
