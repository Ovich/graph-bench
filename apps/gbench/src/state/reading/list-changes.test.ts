// A list's change read once (redesign#D22): its count, its `items` and its diff agree. Items with an id are matched by
// it, the others by value; a list only reordered has no item changed.
import { describe, expect, test } from "bun:test";
import type { PathChangeItem } from "@graph-bench/contracts";
import { StateAnswers } from "./state-answers";
import { itemsChangedWords } from "./state-diff";
import { rankingSource } from "./state-fixtures.test-support";
import type { CheckpointState, StateSource } from "./state-source";

const context = { records: { project: { name: "demo" } } };
const run = { graphId: "g", name: "r1" };

const checkpointAt = (
	step: number,
	values: Record<string, unknown>,
): CheckpointState => ({
	checkpointId: `#${step}`,
	parentId: null,
	namespace: "",
	step,
	source: step < 0 ? "input" : "loop",
	next: [],
	values,
});

const lists: Record<string, [unknown[], unknown[]]> = {
	dropped: [
		["a", "b", "c"],
		["b", "c"],
	],
	edited: [
		["a", "b", "c"],
		["a", "B", "c"],
	],
	reordered: [
		["a", "b"],
		["b", "a"],
	],
	kept: [
		[{ id: "x", v: 1 }, { id: "y", v: 1 }, "p", "q"],
		[{ id: "x", v: 2 }, { id: "y", v: 1 }, "q"],
	],
};

const source: StateSource = {
	...rankingSource,
	checkpoints: () => [
		checkpointAt(
			-1,
			Object.fromEntries(Object.entries(lists).map(([k, [old]]) => [k, old])),
		),
		checkpointAt(
			1,
			Object.fromEntries(Object.entries(lists).map(([k, [, now]]) => [k, now])),
		),
	],
	tasks: () => [
		{
			taskId: "t1",
			namespace: "",
			node: "w",
			step: 1,
			input: {},
			result: {},
		},
	],
};

const changedAt = (path: string) => {
	const shown = StateAnswers.changed(context, source, run, path, {});
	const item = (shown.data as { items: PathChangeItem[] }).items.find(
		(each) => each.step === 1,
	);
	const line = shown.text
		.split("\n")
		.find((each) => each.includes(`state@1:${path}`));
	return { item, line: line ?? "" };
};

const rowsOf = (item: PathChangeItem | undefined) =>
	item?.shape.shape === "keyed"
		? item.shape.rows.map((row) => [row.how, row.key])
		: [];

describe("a list's change, counted, listed and diffed from one matching", () => {
	test("[a, b, c] to [b, c]: 1 item removed, in the text, `items` and the diff", () => {
		const { item, line } = changedAt("dropped");
		expect(itemsChangedWords(lists.dropped?.[0], lists.dropped?.[1])).toBe(
			"items changed: 1 item removed",
		);
		expect(line).toContain("keyed by value: 1 removed");
		expect(item?.items).toEqual([{ step: "[0]", how: "removed", value: "a" }]);
		expect(rowsOf(item)).toEqual([["removed", null]]);
	});

	test("[a, b, c] to [a, B, c]: 1 item added and 1 removed", () => {
		const { item, line } = changedAt("edited");
		expect(itemsChangedWords(lists.edited?.[0], lists.edited?.[1])).toBe(
			"items changed: 1 item added, 1 removed",
		);
		expect(line).toContain("keyed by value: 1 added, 1 removed");
		expect(item?.items).toEqual([
			{ step: "[1]", how: "added", value: "B" },
			{ step: "[1]", how: "removed", value: "b" },
		]);
		expect(rowsOf(item).length).toBe(2);
	});

	test("[a, b] to [b, a]: only reordered, `items changed` said once, no item listed", () => {
		const { item, line } = changedAt("reordered");
		expect(itemsChangedWords(lists.reordered?.[0], lists.reordered?.[1])).toBe(
			"items changed",
		);
		expect(line).toContain('["a","b"] → ["b","a"]');
		expect(item?.items ?? []).toEqual([]);
		expect(item?.shape.shape).toBe("scalar");
	});

	test("an item with an id is matched by it and keeps its step; the others by value, their step a place", () => {
		const { item } = changedAt("kept");
		expect(item?.items).toEqual([
			{ step: "[id=x]", how: "changed", value: { id: "x", v: 2 } },
			{ step: "[2]", how: "removed", value: "p" },
		]);
	});
});
