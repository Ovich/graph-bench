// The Client's lists as rows, and the one filter over them (one-design#D3, #D14).
import { expect, test } from "bun:test";
import type { ClientReading } from "@graph-bench/contracts";
import {
	changeTargetOf,
	eventCountOf,
	isShown,
	kindCountsOf,
	listsOf,
	mismatchWordsOf,
	offsetOf,
} from "./client-list-model";

const RUN = { graphId: "application", name: "r1" };
const READING: ClientReading = {
	in: [{ kind: "input", value: { topic: "kafka" } }],
	out: [
		{
			n: 1,
			node: "chat",
			step: 2,
			namespace: "chat:1",
			at: "2026-01-01T00:00:01.250Z",
			kind: "text",
			summary: "Hello",
			fragments: 3,
			payload: { kind: "text", text: "Hello" },
			match: null,
		},
		{
			n: 2,
			node: "judge",
			step: 3,
			namespace: "judge:2",
			kind: "change",
			summary: "offerRead",
			payload: { offerRead: { sections: 4 } },
			match: { channel: "offerRead", step: 3 },
		},
		{
			n: 3,
			node: "judge",
			step: 3,
			namespace: "judge:2",
			kind: "change",
			summary: "phase",
			payload: { phase: "done" },
			match: null,
			mismatch: "no state write",
			looked: "phase",
		},
	],
	output: { answer: "x" },
};

test("rows are addressed as show addresses them", () => {
	const lists = listsOf(READING, RUN);
	expect(lists.in[0]?.address).toBe("application/r1/client/in/1");
	expect(lists.out.map((row) => row.address)).toEqual([
		"application/r1/client/out/1",
		"application/r1/client/out/2",
		"application/r1/client/out/3",
	]);
	expect(lists.output?.address).toBe("application/r1/client/output");
	expect(eventCountOf(lists.out)).toBe(5);
});

test("kinds, mismatches and the query (text and payload) narrow the rows", () => {
	const { out } = listsOf(READING, RUN);
	const open = { kinds: new Set<string>(), mismatchOnly: false, query: "" };
	expect(out.filter((row) => isShown(row, open))).toHaveLength(3);
	expect(
		out.filter((row) => isShown(row, { ...open, kinds: new Set(["change"]) })),
	).toHaveLength(2);
	expect(
		out.filter((row) => isShown(row, { ...open, mismatchOnly: true })),
	).toHaveLength(1);
	// "sections" is only in a payload, not in any row's summary
	expect(
		out.filter((row) => isShown(row, { ...open, query: "SECTIONS" })),
	).toHaveLength(1);
	expect(kindCountsOf(out)).toEqual([
		{ kind: "text", count: 1 },
		{ kind: "change", count: 2 },
	]);
});

test("a change names its channel field, else its first key; time is seconds from the run's start", () => {
	expect(changeTargetOf({ channel: "draft", other: 1 })).toBe("draft");
	expect(changeTargetOf({ phase: "x" })).toBe("phase");
	expect(offsetOf("2026-01-01T00:00:01.250Z", "2026-01-01T00:00:00.000Z")).toBe(
		"+1.250",
	);
	expect(offsetOf(undefined, "2026-01-01T00:00:00.000Z")).toBe("—");
});

test("a mismatch says what it looked for, or the old words when it names no channel", () => {
	expect(mismatchWordsOf({ mismatch: "no state write", looked: "phase" })).toBe(
		"no write of phase in this run",
	);
	expect(mismatchWordsOf({ mismatch: "no state write" })).toBe(
		"no state write",
	);
});
