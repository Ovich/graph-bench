// Business-case labels (sequential-testing #D17, §4.1 item 6): a case's the tags program's description, else the one
// kept, else its domain tag, turn and input; a conversation's its first case's description, else its tag and turns,
// else its key.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type CaseRecord, Records } from "../records";
import { caseLabellingOf } from "./case-labels";

const opened: Records[] = [];
afterEach(() => {
	for (const records of opened.splice(0)) records.close();
});

function emptyRecords(): Records {
	const folder = mkdtempSync(join(tmpdir(), "gbench-labels-"));
	const records = Records.open(folder, {
		home: mkdtempSync(join(tmpdir(), "gbench-labels-home-")),
		clock: () => new Date("2026-12-20T10:00:00.000Z"),
	});
	opened.push(records);
	return records;
}

const ASKED = "I run the front desk of a 40-room hotel and want to manage it";

const caseOf = (name: string, more: Partial<CaseRecord> = {}): CaseRecord => ({
	name,
	graph: "coach",
	node: "coach",
	namespace: "",
	sourceRun: `run-${name}`,
	taskId: `entry-${name}`,
	step: 0,
	input: { messages: [{ role: "user", content: ASKED }] },
	asNode: "__start__",
	// each its own question: cases of one recorded input are joined into one conversation
	configurable: { asked: name },
	startedAt: "2026-12-20T09:00:00.000Z",
	calls: 1,
	added: "",
	...more,
});

/** An entry the tags program tagged: its tags, and its description when it gave one. */
function taggedEntry(
	records: Records,
	entry: string,
	tags: string[],
	description?: string,
): void {
	records.entries.add({
		type: "invoke",
		t: Date.parse("2026-12-20T09:00:00.000Z"),
		pid: 5,
		entry,
		root_run_id: entry,
		graph: "coach",
		input: {},
		configurable: {},
	});
	records.entries.setTags(
		entry,
		{ tags, ...(description ? { description } : {}) },
		`hash-${entry}`,
		{ program: "p", rule: 2 },
	);
}

test("a case's label: the tags program's description first, else the one kept, else its domain tag, turn and input", () => {
	const records = emptyRecords();
	taggedEntry(
		records,
		"entry-a",
		["domain:hotel"],
		"Hotel receptionist to manager",
	);
	records.caseDescriptions.keep("case", "entry-a", "kept before", "tags");
	taggedEntry(records, "entry-b", ["domain:nurse"]);
	records.caseDescriptions.keep(
		"case",
		"entry-b",
		"Nurse moving to a clinic lead",
		"tags",
	);
	taggedEntry(records, "entry-c", ["domain:hotel"]);
	const cases = [
		caseOf("a", { thread: "t1" }),
		caseOf("b", { thread: "t2" }),
		caseOf("c", { thread: "t3" }),
		caseOf("d", { thread: "t4" }),
	];
	const labelling = caseLabellingOf(records, cases, { balance: "domain" });
	expect(cases.map(({ name }) => labelling.labelOf(name))).toEqual([
		"Hotel receptionist to manager",
		"Nurse moving to a clinic lead",
		'hotel · turn 1 · "I run the front desk of a 40-room hotel…"',
		'turn 1 · "I run the front desk of a 40-room hotel…"',
	]);
});

test("a description is kept once, never replaced: a later one changes nothing", () => {
	const records = emptyRecords();
	records.caseDescriptions.keep("case", "entry-a", "first words", "tags");
	records.caseDescriptions.keep(
		"case",
		"entry-a",
		"second words",
		"judging agent",
	);
	expect(records.caseDescriptions.get("case", "entry-a")).toBe("first words");
	expect(records.caseDescriptions.get("conversation", "entry-a")).toBe(
		undefined,
	);
});

test("turn N is the case's 1-based place in its conversation; the conversation's label its first case's description, else its tag and turns, else its key", () => {
	const records = emptyRecords();
	taggedEntry(records, "entry-h2", ["domain:hotel"]);
	taggedEntry(records, "entry-h1", ["domain:hotel"]);
	taggedEntry(
		records,
		"entry-n1",
		["domain:nurse"],
		"Nurse moving to a clinic lead",
	);
	taggedEntry(records, "entry-n2", ["domain:nurse"]);
	const cases = [
		caseOf("h2", { thread: "hotel", startedAt: "2026-12-20T09:05:00.000Z" }),
		caseOf("h1", { thread: "hotel", startedAt: "2026-12-20T09:00:00.000Z" }),
		caseOf("n2", { thread: "nurse", startedAt: "2026-12-20T09:05:00.000Z" }),
		caseOf("n1", { thread: "nurse", startedAt: "2026-12-20T09:00:00.000Z" }),
		caseOf("x1", { thread: "untagged" }),
	];
	const labelling = caseLabellingOf(records, cases, { balance: "domain" });
	expect(labelling.labelOf("h2")).toBe(
		'hotel · turn 2 · "I run the front desk of a 40-room hotel…"',
	);
	expect(labelling.labelOf("n2")).toBe(
		'nurse · turn 2 · "I run the front desk of a 40-room hotel…"',
	);
	expect(labelling.conversationHeads).toEqual([
		{
			key: "hotel",
			label: "hotel · 2 turns",
			turns: 2,
			recordedAt: "2026-12-20T09:00:00.000Z",
			cases: ["h1", "h2"],
		},
		{
			key: "nurse",
			label: "Nurse moving to a clinic lead",
			turns: 2,
			recordedAt: "2026-12-20T09:00:00.000Z",
			cases: ["n1", "n2"],
		},
		{
			key: "untagged",
			label: "untagged",
			turns: 1,
			recordedAt: "2026-12-20T09:00:00.000Z",
			cases: ["x1"],
		},
	]);
});

test("with no balance key a case has no domain tag: turn and input alone", () => {
	const records = emptyRecords();
	taggedEntry(records, "entry-a", ["domain:hotel"]);
	const labelling = caseLabellingOf(
		records,
		[caseOf("a", { thread: "t1" })],
		{},
	);
	expect(labelling.labelOf("a")).toBe(
		'turn 1 · "I run the front desk of a 40-room hotel…"',
	);
	expect(labelling.conversationHeads[0]?.label).toBe("t1");
});
