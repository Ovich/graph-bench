import { expect, test } from "bun:test";
import { changeRowsOf } from "./rubric-button";

const asks = (name: string, words = `${name}?`) => ({ name, asks: words });

test("a rubric beside the one before: what stays, what is asked otherwise, what came and what went, a script's check too", () => {
	const at = "2026-12-14T11:00:00.000Z";
	const before = {
		at,
		criteria: [asks("dates"), asks("followed"), asks("friend")],
	};
	const now = {
		at,
		criteria: [asks("dates"), asks("followed", "alone?"), asks("shut")],
		changes: {
			added: ["shut", "length"],
			dropped: ["friend"],
			reworded: ["followed"],
		},
	};
	expect(changeRowsOf(now, before)).toEqual([
		{ name: "dates", what: "the same", before: "dates?", now: "dates?" },
		{
			name: "followed",
			what: "reworded",
			before: "followed?",
			now: "alone?",
		},
		{ name: "shut", what: "added", now: "shut?" },
		{ name: "length", what: "added", now: "checked by a script" },
		{ name: "friend", what: "dropped", before: "friend?" },
	]);
});
