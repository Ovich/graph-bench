// Attention's table (see-graph#D4, #D28): acts move the page, events only mark, the strongest mark wins.
import { expect, test } from "bun:test";
import type { ActivityRow } from "@graph-bench/contracts";
import { Attention, isExperimentsMarked, type PageState } from ".";

const row = (fields: Partial<ActivityRow>): ActivityRow => ({
	seq: 1,
	at: "2026-12-04T00:00:00Z",
	kind: "verb",
	act: false,
	text: "",
	...fields,
});
const following: PageState = {
	shown: { graphId: "agent_js" },
	marks: {},
	newSeen: {},
};

test.each([
	[
		"an act on a following page goes to its run and marks",
		row({ act: true, graphId: "review_js", run: "r1", mark: "running" }),
		following,
		{
			goTo: { graphId: "review_js", run: "r1" },
			mark: { graphId: "review_js", mark: "running" },
		},
	],
	[
		"a second attach's first graph, an act, moves a following page and marks it new (v2-F1)",
		row({ kind: "event", act: true, graphId: "agent_py", mark: "new" }),
		following,
		{
			goTo: { graphId: "agent_py", run: undefined },
			mark: { graphId: "agent_py", mark: "new" },
		},
	],
	[
		"an event only marks",
		row({ kind: "event", graphId: "review_py", run: "r2", mark: "running" }),
		following,
		{ mark: { graphId: "review_py", mark: "running" } },
	],
	[
		"a row's mark is the graph's mark as its writer kept it (v4-F14)",
		row({ kind: "event", graphId: "agent_js", mark: "running" }),
		{ ...following, marks: { agent_js: "interrupted" } },
		{ mark: { graphId: "agent_js", mark: "running" } },
	],
	[
		"a new mark the person already saw is no mark (v4-F4)",
		row({ kind: "event", graphId: "agent_js", mark: "new" }),
		{ ...following, newSeen: { agent_js: true } },
		{ mark: { graphId: "agent_js", mark: null } },
	],
	[
		"a stronger mark replaces",
		row({ kind: "event", graphId: "agent_js", mark: "down" }),
		{ ...following, marks: { agent_js: "interrupted" } },
		{ mark: { graphId: "agent_js", mark: "down" } },
	],
	[
		"a clear clears",
		row({ kind: "event", graphId: "agent_js", mark: null }),
		{ ...following, marks: { agent_js: "down" } },
		{ mark: { graphId: "agent_js", mark: null } },
	],
	["a row with no graph does nothing", row({ act: true }), following, {}],
] as const)("%s", (_, event, page, outcome) => {
	expect(Attention.on(event, page)).toEqual(outcome);
});

test("a graph shown loses its new mark", () => {
	const page = Attention.apply(
		{ ...following, marks: { review_js: "new" } },
		{ goTo: { graphId: "review_js" } },
	);
	expect(page.marks).toEqual({});
});

test("a fresh page catching up lands on the newest act, marks kept, an old new mark seen stays cleared (v2-F15, F16)", () => {
	const page = Attention.catchUp({ marks: {}, newSeen: { agent_js: true } }, [
		row({
			seq: 1,
			kind: "event",
			act: true,
			graphId: "agent_js",
			mark: "new",
		}),
		row({
			seq: 2,
			act: true,
			graphId: "review_js",
			run: "r5",
			mark: "running",
		}),
		row({
			seq: 3,
			act: true,
			graphId: "review_js",
			run: "r6",
			mark: "interrupted",
		}),
		row({ seq: 4, kind: "event", graphId: "review_py", mark: "down" }),
	]);
	expect(page.shown).toEqual({ graphId: "review_js", run: "r6" });
	expect(page.marks).toEqual({ review_js: "interrupted", review_py: "down" });
});

test("a page opened at an address (a reload) keeps it through the catch-up; only a new act moves it", () => {
	const opened: PageState = {
		shown: { graphId: "agent_js", run: "r1" },
		marks: {},
		newSeen: {},
	};
	const caught = Attention.catchUp(opened, [
		row({ seq: 1, act: true, graphId: "review_js", run: "r5" }),
	]);
	expect(caught.shown).toEqual({ graphId: "agent_js", run: "r1" });
	const live = Attention.read(
		caught,
		row({ seq: 2, act: true, graphId: "review_js", run: "r6" }),
	);
	expect(live.shown).toEqual({ graphId: "review_js", run: "r6" });
});

test("a stale row (read again, or older than the newest read) never moves the page back", () => {
	const first = row({ seq: 5, act: true, graphId: "agent_js", run: "r1" });
	const second = row({ seq: 6, act: true, graphId: "agent_js", run: "r2" });
	let page = [first, second].reduce(Attention.read, following);
	expect(page.shown).toEqual({ graphId: "agent_js", run: "r2" });
	// the same rows delivered again, as a re-read or a late answer does
	page = [first, second, first].reduce(Attention.read, page);
	expect(page.shown).toEqual({ graphId: "agent_js", run: "r2" });
});

test("following moves with each new run: three runs in a row end on the third", () => {
	const shown: unknown[] = [];
	let page = following;
	for (const [seq, run] of [
		[1, "r1"],
		[2, "r2"],
		[3, "r3"],
	] as const) {
		page = Attention.read(
			page,
			row({ seq, act: true, graphId: "agent_js", run }),
		);
		shown.push(page.shown);
	}
	expect(shown).toEqual([
		{ graphId: "agent_js", run: "r1" },
		{ graphId: "agent_js", run: "r2" },
		{ graphId: "agent_js", run: "r3" },
	]);
});

test("an interrupted mark clears when its thread is resumed by anyone, and the next run shows running (v4-F14)", () => {
	const rows = [
		row({
			seq: 1,
			act: true,
			graphId: "review_py",
			run: "r1",
			mark: "interrupted",
		}),
		row({
			seq: 2,
			kind: "event",
			graphId: "review_py",
			run: "r1",
			mark: null,
			text: "review_py/thread:t1 resumed",
		}),
		row({
			seq: 3,
			kind: "event",
			graphId: "review_py",
			run: "r2",
			mark: "running",
		}),
	];
	const afterResume = rows.slice(0, 2).reduce(Attention.read, following);
	expect(afterResume.marks).toEqual({});
	expect(rows.reduce(Attention.read, following).marks).toEqual({
		review_py: "running",
	});
});

test("a lab's act goes to the lab (call-labs D35 (5))", () => {
	const act = row({ act: true, lab: "probe" });
	expect(Attention.read(following, act).shown).toEqual({ lab: "probe" });
});

test("an experiment's act takes the page to the experiment; a stop with you marks the Experiments entry even unacted (experiments#D21)", () => {
	const round = row({
		act: true,
		lab: "probe",
		experiment: { id: "exp:1", act: "round", withYou: false },
	});
	expect(Attention.read(following, round).shown).toEqual({
		lab: "",
		experiment: "exp:1",
	});
	// already on it, the page stays on the idea the person opened; another experiment's act still moves it
	const reading = Attention.apply(following, {
		goTo: {
			lab: "",
			experiment: "exp:1",
			round: { variant: "probe-2", round: 1 },
		},
	});
	expect(Attention.read(reading, round).shown).toEqual(reading.shown);
	const other = row({
		act: true,
		experiment: { id: "exp:2", act: "round", withYou: false },
	});
	expect(Attention.read(reading, other).shown).toEqual({
		lab: "",
		experiment: "exp:2",
	});
	const stop = row({
		kind: "event",
		act: false,
		experiment: { id: "exp:1", act: "stop", withYou: true },
	});
	expect(isExperimentsMarked(Attention.read(following, stop))).toBe(true);
});

test("an experiment with the person marks the Experiments entry while it is shown and after, until a later row lifts it (experiments#D21, v2-F2)", () => {
	let seq = 0;
	const experimentRow = (
		act: "round" | "stop" | "continue",
		withYou: boolean,
	) =>
		row({
			seq: ++seq,
			act: act === "round",
			kind: act === "round" ? "verb" : "event",
			experiment: { id: "exp:1", act, withYou },
		});
	const due = [experimentRow("round", true)].reduce(Attention.read, following);
	expect(due.shown).toEqual({ lab: "", experiment: "exp:1" });
	expect(isExperimentsMarked(due)).toBe(true);
	const away = Attention.apply(due, { goTo: { graphId: "agent_js" } });
	expect(isExperimentsMarked(away)).toBe(true);
	const budget = Attention.read(following, experimentRow("stop", true));
	expect(isExperimentsMarked(budget)).toBe(true);
	const lifted = Attention.read(away, experimentRow("continue", false));
	expect(isExperimentsMarked(lifted)).toBe(false);
});

test("an act on the run already shown keeps what the person opened; an act on another run moves the page there (D24)", () => {
	const opened: PageState = {
		shown: { graphId: "agent_js", run: "r1", call: "0002" },
		marks: {},
		newSeen: {},
	};
	const same = row({
		act: true,
		graphId: "agent_js",
		run: "r1",
		mark: "running",
	});
	const after = Attention.read(opened, same);
	expect(after.shown).toEqual(opened.shown);
	expect(after.marks).toEqual({ agent_js: "running" });
	const other = row({ seq: 2, act: true, graphId: "agent_js", run: "r2" });
	expect(Attention.read(opened, other).shown).toEqual({
		graphId: "agent_js",
		run: "r2",
	});
});

test("while an experiment is open, a lab made for it never takes the page: it stays on an experiment, or goes to the open one", () => {
	const made = (seq: number, openExperiment?: string) =>
		row({ seq, act: true, lab: `judge-${seq}`, openExperiment });
	const opened: PageState = {
		...following,
		shown: {
			lab: "",
			experiment: "exp:19",
			round: { variant: "warm-2", round: 1 },
		},
	};
	const batch = [1, 2, 3].map((seq) => made(seq, "exp:19"));
	// the idea the person opened is theirs still
	expect(batch.reduce(Attention.read, opened).shown).toEqual(opened.shown);
	// another experiment shown, an ended one say: the person's, kept
	const other = { ...following, shown: { lab: "", experiment: "exp:4" } };
	expect(batch.reduce(Attention.read, other).shown).toEqual(other.shown);
	for (const shown of [following.shown, { lab: "cold" }])
		expect(batch.reduce(Attention.read, { ...following, shown }).shown).toEqual(
			{ lab: "", experiment: "exp:19" },
		);
	// a page opened during the batch lands on the experiment, not on the newest lab
	expect(Attention.catchUp({ marks: {}, newSeen: {} }, batch).shown).toEqual({
		lab: "",
		experiment: "exp:19",
	});
	// with none open, the page goes to the lab, as ever
	expect(Attention.read(opened, made(4)).shown).toEqual({ lab: "judge-4" });
	// an act of another experiment moves the page
	expect(
		Attention.read(
			opened,
			row({
				seq: 5,
				act: true,
				lab: "judge-5",
				experiment: { id: "exp:20", act: "round", withYou: false },
			}),
		).shown,
	).toEqual({ lab: "", experiment: "exp:20" });
});
