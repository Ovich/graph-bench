// NEW-12: the state write first, a goto when no edge reaches the node, refused naming both when neither does.
import { expect, test } from "bun:test";
import type { CaseRecord } from "../records";
import { ReplayRefused } from "./replay-refused";
import { replayStartOf } from "./replay-start";

const routed: CaseRecord = {
	name: "t-r1-s2",
	tag: "t",
	graph: "routed_js",
	node: "reply",
	namespace: "",
	sourceRun: "r1",
	taskId: "task",
	step: 2,
	input: { topic: "x", question: "What is x?" },
	asNode: "route",
	configurable: {},
	startedAt: "2026-12-18T10:00:00.000Z",
	calls: 1,
	set: "tuning",
	added: "2026-12-18T10:00:00.000Z",
};

const nested: CaseRecord = {
	...routed,
	node: "think",
	namespace: "research:abc",
	asNode: "__start__",
	parent: { node: "research", values: { topic: "x" }, asNode: "plan" },
};

test("the edges reach the node: the run starts with no input on the written state", () => {
	expect(replayStartOf(routed, ["reply"], "v2")).toEqual({ input: null });
	expect(replayStartOf(nested, ["research"], "v2")).toEqual({ input: null });
});

test("nothing runs next (the node is routed by Command): a goto to it on the same written state", () => {
	expect(replayStartOf(routed, [], "v2")).toEqual({
		command: { goto: "reply" },
	});
});

test("neither path reaches the node: refused before any spend, both named", () => {
	const refusalOf = (found: CaseRecord, next: string[]) => {
		try {
			replayStartOf(found, next, "v2");
		} catch (error) {
			if (error instanceof ReplayRefused) return error;
		}
		throw new Error("not refused");
	};
	const other = refusalOf(routed, ["check"]);
	expect(other.message).toBe(
		"not replayable: written as route, routed_js on v2 runs next check, not reply; a goto to reply would run check with it",
	);
	expect(other.next).toEqual(["gbench show case t-r1-s2"]);
	expect(refusalOf(nested, []).message).toBe(
		"not replayable: written as plan, routed_js on v2 runs next nothing, not research; a goto reaches no node inside the subgraph research",
	);
});
