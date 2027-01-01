// A run's state as a range's lines show it: of each changed channel the first place that changed, both sides short, and how
// many; a list and an object to count, what they hold left out.
import { expect, test } from "bun:test";
import type { RankedChange } from "@graph-bench/contracts";
import type { RunStateAlone } from "../../state/reading";
import { lightStateOf } from "./range-state";

const lightOfChange = (
	shape: RankedChange["shape"],
	old: unknown,
	now: unknown,
) => {
	const change = { channel: "c", old, new: now };
	const state = lightStateOf({
		changes: [change],
		ranked: [{ ...change, shape }],
		steps: [],
		rankedSubgraphs: [],
		end: [{ channel: "c", value: now }],
	} as unknown as RunStateAlone);
	return { ranked: state.ranked[0], end: state.end[0]?.value, state };
};

test("a changed object: its first place on both sides, how many places, and its keys to count", () => {
	const old = { a: 1, prefs: { theme: "dark", size: 2 }, tags: ["x"] };
	const now = { a: 1, prefs: { theme: "light", size: 3 }, tags: ["x", "y"] };
	const keys = ["prefs", "tags"].map((key) => ({
		key,
		how: "changed" as const,
		old: "long",
		new: "long",
	}));
	const { ranked, end } = lightOfChange({ shape: "keys", keys }, old, now);
	expect(ranked).toMatchObject({
		first: { path: "prefs.theme", old: "dark", new: "light" },
		paths: 3,
	});
	expect(JSON.stringify(ranked?.shape)).toBe(
		'{"shape":"keys","keys":[{"key":"prefs","how":"changed"},{"key":"tags","how":"changed"}]}',
	);
	expect(end).toEqual({ a: 1, prefs: {}, tags: [] });
});

test("two long texts are cut to where they differ; a channel that held nothing has no first place", () => {
	const same = "word ".repeat(100);
	const scalar = { shape: "scalar", old: "", new: "" } as const;
	const { ranked } = lightOfChange(scalar, `${same}old end`, `${same}new end`);
	expect(ranked?.first).toEqual({
		path: "",
		old: "… word word word old end",
		new: "… word word word new end",
	});
	expect(lightOfChange(scalar, "ab", "abc").ranked?.first).toEqual({
		path: "",
		old: "ab",
		new: "abc",
	});
	const unheld = lightOfChange(scalar, null, "text").ranked;
	expect([unheld?.first, unheld?.paths]).toEqual([undefined, 0]);
});

test("an item taken out of a keyed list is one place, those after it unmoved", () => {
	const items = ["r1", "r2", "r3"].map((id) => ({ id, state: "open" }));
	const { ranked } = lightOfChange(
		{
			shape: "keyed",
			keyedBy: "id",
			rows: [{ key: "[id=r1]", how: "removed", old: items[0], new: undefined }],
		},
		items,
		items.slice(1),
	);
	expect(ranked).toMatchObject({
		first: { path: "[id=r1]", old: { id: "r1", state: "open" } },
		paths: 1,
	});
	expect(ranked?.first && "new" in ranked.first).toBe(false);
});
