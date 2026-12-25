// The Client's lists as rows, and the one filter over them (one-design#D3, #D14).
import { expect, test } from "bun:test";
import { type ClientReading, eventCountOf } from "@graph-bench/contracts";
import { at, rangeRun } from "../runs/range.fixture";
import {
	changeTargetOf,
	eventsOfRun,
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
			atSeconds: 1.25,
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
	expect(offsetOf(4.09)).toBe("+4.09s");
	expect(offsetOf(undefined)).toBe("—");
	expect(offsetOf(24.09)).not.toBe(offsetOf(4.09));
});

test("a mismatch says what it looked for, or the old words when it names no channel", () => {
	expect(mismatchWordsOf({ mismatch: "no state write", looked: "phase" })).toBe(
		"no write of phase in this run",
	);
	expect(mismatchWordsOf({ mismatch: "no state write" })).toBe(
		"no state write",
	);
});

test("a run's rows with those of the run it called: each at its time on the outer run's clock, the input first, the output last", () => {
	const run = rangeRun(1);
	const event = (n: number, atSeconds?: number) => ({
		n,
		...(atSeconds !== undefined && { atSeconds }),
		node: "write",
		step: 1,
		namespace: "",
		kind: "status",
		summary: "",
		payload: {},
		match: null,
	});
	const rows = eventsOfRun(run, [
		{
			in: [{ kind: "input", value: {} }],
			// the second has no time of its own: it stays after the first
			out: [event(1, 1), event(2), event(3, 6)],
			output: { answer: "" },
			startedAt: run.startedAt,
		},
		{
			in: [{ kind: "input", value: {} }],
			out: [event(1, 0.5)],
			output: { found: "" },
			nestedRun: "profile/r9",
			startedAt: at(1, 2),
			endedAt: at(1, 4),
		},
	]);
	expect(rows.map(({ id, atSeconds }) => [id, atSeconds])).toEqual([
		["intake/r1/client/in/1", undefined],
		["intake/r1/client/out/1", 1],
		["intake/r1/client/out/2", undefined],
		["profile/r9/client/in/1", undefined],
		["profile/r9/client/out/1", 2.5],
		["profile/r9/client/output", undefined],
		["intake/r1/client/out/3", 6],
		["intake/r1/client/output", undefined],
	]);
	expect(rows[4]?.calledGraph).toBe("profile");
});
