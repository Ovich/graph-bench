// Attention's rules (see-graph#D4, #D28; the human, 2026-12-14): a row marks, the strongest mark wins; no row moves the
// page, which lands once where the agent last worked.
import { expect, test } from "bun:test";
import type { ActivityRow } from "@graph-bench/contracts";
import { Attention, newestActOf, type PageState, placeOf } from ".";

const row = (fields: Partial<ActivityRow>): ActivityRow => ({
	seq: 1,
	at: "2026-12-04T00:00:00Z",
	kind: "verb",
	act: false,
	text: "",
	...fields,
});
const reading: PageState = {
	shown: { graphId: "agent_js" },
	marks: {},
	markCauses: {},
	newSeen: {},
};
const empty: PageState = { marks: {}, markCauses: {}, newSeen: {} };

test.each([
	[
		"a row marks its graph",
		row({ act: true, graphId: "review_js", run: "r1", mark: "running" }),
		reading,
		{ review_js: "running" },
	],
	[
		"a row's mark is the graph's mark as its writer kept it (v4-F14)",
		row({ kind: "event", graphId: "agent_js", mark: "running" }),
		{ ...reading, marks: { agent_js: "interrupted" } },
		{ agent_js: "running" },
	],
	[
		"a new mark the human already saw is no mark (v4-F4)",
		row({ kind: "event", graphId: "review_js", mark: "new" }),
		{ ...reading, newSeen: { review_js: true } },
		{},
	],
	[
		"the graph shown is seen: its new mark is none",
		row({ kind: "event", graphId: "agent_js", mark: "new" }),
		reading,
		{},
	],
	[
		"a stronger mark replaces",
		row({ kind: "event", graphId: "agent_js", mark: "down" }),
		{ ...reading, marks: { agent_js: "interrupted" } },
		{ agent_js: "down" },
	],
	[
		"a clear clears",
		row({ kind: "event", graphId: "agent_js", mark: null }),
		{ ...reading, marks: { agent_js: "down" } },
		{},
	],
	["a row with no graph marks nothing", row({ act: true }), reading, {}],
] as const)("%s", (_, event, page, marks) => {
	expect(Attention.read(page, event).marks).toEqual(marks);
});

/** What an agent does in a batch, each naming another place. */
const acts = (from: number) => [
	row({ seq: from, act: true, graphId: "review_js", run: "r1" }),
	row({ seq: from + 1, act: true, lab: "probe" }),
	row({ seq: from + 2, act: true, lab: "judge-1" }),
	row({ seq: from + 3, act: true, lab: "judge-1" }),
	row({ seq: from + 4, act: true, graphId: "agent_js", run: "r9" }),
];

test("no act moves the page, whatever it shows and whatever the act names", () => {
	for (const shown of [
		{ graphId: "agent_js" },
		{ graphId: "agent_js", run: "r1", call: "0002" },
		{ lab: "cold" },
		{ lab: "" },
	]) {
		const page = { ...reading, shown };
		expect(acts(1).reduce(Attention.read, page).shown).toBe(shown);
		// nor do the acts from before a page opened at an address
		expect(Attention.catchUp(page, acts(1)).shown).toBe(shown);
	}
});

test("a page opened with no place lands once, on the newest act", () => {
	const [run, lab, made] = acts(1);
	const landed = Attention.catchUp(empty, [run, lab, made] as ActivityRow[]);
	expect(landed.shown).toEqual({ lab: "judge-1" });
	expect(acts(10).reduce(Attention.read, landed).shown).toBe(landed.shown);
	expect(Attention.catchUp(empty, [run, lab] as ActivityRow[]).shown).toEqual({
		lab: "probe",
	});
});

test("a page still empty lands on the first act, then stays", () => {
	const waiting = Attention.read(
		Attention.catchUp(empty, []),
		row({ seq: 1, kind: "event", graphId: "agent_js", mark: "new" }),
	);
	expect(waiting.shown).toBeUndefined();
	expect(acts(2).reduce(Attention.read, waiting).shown).toEqual({
		graphId: "review_js",
		run: "r1",
	});
});

test("a fresh page's marks are the rows' last, an old new mark seen stays cleared (v2-F15, F16)", () => {
	const page = Attention.catchUp(
		{ marks: {}, markCauses: {}, newSeen: { agent_js: true } },
		[
			row({
				seq: 1,
				kind: "event",
				act: true,
				graphId: "agent_js",
				mark: "new",
			}),
			row({ seq: 2, act: true, graphId: "review_js", mark: "running" }),
			row({ seq: 3, act: true, graphId: "review_js", mark: "interrupted" }),
			row({ seq: 4, kind: "event", graphId: "review_py", mark: "down" }),
		],
	);
	expect(page.marks).toEqual({ review_js: "interrupted", review_py: "down" });
});

test("the human goes to a graph: its new mark is seen", () => {
	const page = Attention.show(
		{ ...reading, marks: { review_js: "new" } },
		{ graphId: "review_js" },
	);
	expect(page).toMatchObject({
		shown: { graphId: "review_js" },
		marks: {},
		newSeen: { review_js: true },
	});
});

test("a stale row, read again or late, changes nothing", () => {
	const page = Attention.read(
		reading,
		row({ seq: 5, graphId: "review_js", mark: "down" }),
	);
	const again = row({ seq: 4, graphId: "review_js", mark: "running" });
	expect(Attention.read(page, again)).toBe(page);
});

test("an interrupted mark clears when its thread is resumed by anyone, and the next run shows running (v4-F14)", () => {
	const mark = (seq: number, run: string, held: ActivityRow["mark"]) =>
		row({ seq, kind: "event", graphId: "review_py", run, mark: held });
	const rows = [
		mark(1, "r1", "interrupted"),
		mark(2, "r1", null),
		mark(3, "r2", "running"),
	];
	expect(rows.slice(0, 2).reduce(Attention.read, reading).marks).toEqual({});
	expect(rows.reduce(Attention.read, reading).marks).toEqual({
		review_py: "running",
	});
});

test("where the agent is: the newest act that names a place, an event never", () => {
	const rows = [
		...acts(1),
		row({ seq: 6, act: true }),
		row({ seq: 7, kind: "event", graphId: "review_py", mark: "down" }),
	];
	const newest = newestActOf(rows);
	expect(newest?.seq).toBe(5);
	expect(newest && placeOf(newest)).toEqual({ graphId: "agent_js", run: "r9" });
	expect(newestActOf([])).toBeUndefined();
});

test("V3-13: a down mark keeps its cause: its server's silence until a later mark of the graph says otherwise", () => {
	const silent = Attention.read(
		empty,
		row({
			seq: 1,
			kind: "event",
			graphId: "agent_js",
			mark: "down",
			markCause: "server-silent",
		}),
	);
	expect(silent.marks).toEqual({ agent_js: "down" });
	expect(silent.markCauses).toEqual({ agent_js: "server-silent" });
	// a failed run's down mark (D28) carries no cause: the silence is no longer the mark's
	const failed = Attention.read(
		silent,
		row({ seq: 2, kind: "event", graphId: "agent_js", mark: "down" }),
	);
	expect(failed.markCauses).toEqual({});
	// the server back: the mark cleared, its cause with it
	const back = Attention.read(
		silent,
		row({ seq: 2, kind: "event", graphId: "agent_js", mark: null }),
	);
	expect(back.markCauses).toEqual({});
	// a row that leaves the mark leaves its cause
	const left = Attention.read(
		silent,
		row({ seq: 2, kind: "event", graphId: "agent_js" }),
	);
	expect(left.markCauses).toEqual({ agent_js: "server-silent" });
});
