// Changes' display logic (graph-bench-large-state#D1, #D2, US2): the fold of "other", badges, nested namespaces.
import { expect, test } from "bun:test";
import type {
	RankedChange,
	StateViewRun,
	StateViewStep,
} from "@graph-bench/contracts";
import {
	badgeOf,
	rankedRowsOf,
	shapeWordsOf,
	shortNamespaceOf,
	stepRowsOf,
} from "./changes-ranking";

const ranked = (channel: string, tier: RankedChange["tier"]): RankedChange => ({
	channel,
	summary: "",
	writers: [],
	tier,
	size: 1,
	shape: { shape: "scalar", old: 1, new: 2 },
});

test("read and input channels are shown in the server's order; other ones fold", () => {
	const run = {
		ranked: [
			ranked("answer", "read"),
			ranked("question", "input"),
			ranked("scratch", "other"),
			ranked("big", "other"),
		],
	} as StateViewRun;
	const rows = rankedRowsOf(run);
	expect(rows.shown.map((each) => each.channel)).toEqual([
		"answer",
		"question",
	]);
	expect(rows.other.map((each) => each.channel)).toEqual(["scratch", "big"]);
});

test("badges and words come from the shape", () => {
	expect(
		badgeOf({
			shape: "appended",
			items: [{ type: "ai", content: "hi" }],
		}),
	).toBe("+1 message");
	expect(badgeOf({ shape: "appended", items: [1, 2] })).toBe("+2 items");
	expect(
		badgeOf({
			shape: "keyed",
			keyedBy: "id",
			rows: [
				{ key: "[id=a]", how: "changed", old: 1, new: 2 },
				{ key: null, how: "added", old: undefined, new: 3 },
			],
		}),
	).toBe("1 changed · 1 added");
	expect(
		badgeOf({
			shape: "text",
			segments: [
				{ how: "same", text: "a" },
				{ how: "added", text: "b" },
			],
		}),
	).toBe("text · 1 passage changed");
	expect(badgeOf({ shape: "scalar", old: "x", new: "y" })).toBe('"x" → "y"');
	expect(shapeWordsOf({ shape: "keyed", keyedBy: null, rows: [] })).toBe(
		"items by value",
	);
});

const step = (stepNumber: number, namespace = ""): StateViewStep => ({
	address: `g/r1/state@${stepNumber}`,
	step: stepNumber,
	rootStep: stepNumber,
	namespace,
	source: "loop",
	nodes: [],
	next: [],
	checkpointId: `${namespace}#${stepNumber}`,
	tasks: [],
	changes: [],
});

test("subgraph steps nest under the root step they ran in, by namespace, ids short", () => {
	const rows = stepRowsOf([
		step(1),
		step(2),
		step(0, "judge:1f1f18aa-bb"),
		step(1, "judge:1f1f18aa-bb"),
		step(0, "judge:2e2e29cc"),
		step(3),
	]);
	expect(rows.map((row) => row.step.step)).toEqual([1, 2, 3]);
	expect(rows[1]?.namespaces.map((each) => each.steps.length)).toEqual([2, 1]);
	expect(shortNamespaceOf("judge:1f1f18aa-bb")).toBe("judge:1f1f18aa");
	expect(shortNamespaceOf("outer:abc|inner:0123456789")).toBe("inner:01234567");
});
