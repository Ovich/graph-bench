// The line that says what goes on in an experiment: its cases' runs to come, replayed, judged, new cases at rest.
import { expect, test } from "bun:test";
import type {
	CaseStand,
	ExperimentStage,
	NowDoing,
	OverviewExperiment,
	OverviewVersion,
	ThreadsUnnamed,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment, versionNamed } from "./experiment.fixture";
import { listedWordsOf } from "./listed-cases";
import { goingOnIn, NowLine } from "./now-line";

const agoIso = (seconds: number) =>
	new Date(Date.now() - seconds * 1000).toISOString();
const textOf = (its: OverviewExperiment) =>
	renderToStaticMarkup(<NowLine experiment={its} />)
		.replace(/<[^>]+>/g, " ")
		.replace(/\s+/g, " ")
		.trim();
const withNew: OverviewExperiment = { ...experiment, cases: 7, recorded: 10 };
const noneTried = { versions: [versionNamed("original")] };

/** With the line at work on a version, as the instance reads it, and where that version stands. */
const atWork = (
	what: NowDoing["what"],
	{ stage, ...now }: Partial<NowDoing> & { stage?: Partial<ExperimentStage> },
): OverviewExperiment => ({
	...withNew,
	now: { what, on: "v3", since: agoIso(75), ...now },
	versions: experiment.versions.map((each) =>
		each.name === (now.on ?? "v3") && stage
			? versionNamed(each.name, { stage: { at: 2, words: "", ...stage } })
			: each,
	),
});

const listed = (withRun: number, of: number): OverviewExperiment => ({
	...withNew,
	...noneTried,
	comparisons: [],
	cases: 0,
	recorded: withRun,
	everyCase: Array.from({ length: of }, (_, at) => ({
		case: `case-${at + 1}`,
		shows: "what it is for",
		...(at < withRun ? { run: `agent/r${at + 1}` } : {}),
	})),
});

test("cases of the list with no run yet: that comes next, how many have one and which not, with no clock", () => {
	expect(textOf(listed(0, 3))).toBe(
		"Next: a run for each case 3 cases in the list, no run yet.",
	);
	expect(goingOnIn(listed(0, 3)).row).toBe("3 cases, no run yet");
	expect(textOf(listed(2, 3))).toBe(
		"Next: a run for each case 2 of 3 cases have one. No run yet: case-3.",
	);
	expect(goingOnIn(listed(2, 3)).row).toBe("2 of 3 cases have a run");
	expect(textOf(listed(1, 7))).toEndWith(
		"No run yet: case-2, case-3 and 4 more.",
	);
	expect(
		renderToStaticMarkup(<NowLine experiment={listed(2, 3)} />),
	).not.toContain("pulse");
	// every one filled, or its replays asked for: its replays are said
	expect(textOf(listed(3, 3))).toBe(
		`Next: the original&#x27;s replays 3 cases not replayed yet: each is run again through your app as it was when this started.`,
	);
	expect(textOf({ ...listed(2, 3), cases: 2 })).toBe(
		`Next: the original&#x27;s replays 2 cases not replayed yet: each is run again through your app as it was when this started.`,
	);
});

/** Threads that came in since it opened, the last of them with a run going. */
const cameIn = (count: number, running = 0): ThreadsUnnamed => ({
	count,
	running,
	latest: Array.from({ length: Math.min(count, 12) }, (_, at) => ({
		thread: `t${count - Math.min(count, 12) + at + 1}`,
		said: `question ${at + 1}`,
		runs: 1,
		...(at >= Math.min(count, 12) - running
			? { is: "running" as const }
			: { endedAt: agoIso(5) }),
	})),
});

test("threads that come in while cases wait: how many, how many run, that the agent names them, on the line, in the row and in the list's words alike; never a bare `no run yet`", () => {
	const saidOf = (experiment: OverviewExperiment) => {
		const { what, far, row } = goingOnIn(experiment);
		return { what, far, row, listed: listedWordsOf(experiment) };
	};
	expect(saidOf({ ...listed(0, 3), unnamed: cameIn(8, 1) })).toEqual({
		what: "Recording: a run for each case",
		far: "3 cases in the list. 8 threads recorded since it opened, one running now, none named yet: your agent names them.",
		row: "3 cases, 8 threads not named yet",
		listed: "3 cases, 8 threads not named yet",
	});
	expect(saidOf({ ...listed(2, 3), unnamed: cameIn(1) })).toEqual({
		what: "Next: a run for each case",
		far: "2 of 3 cases have one. 1 more thread recorded since it opened, not named yet: your agent names them.",
		row: "2 of 3 cases have a run, 1 thread not named yet",
		listed: "2 of 3 cases, 1 thread not named yet",
	});
});

test("a budget asked for while cases have no run: those come first, its price so far after them; one spent, or replays asked for already, is the turn still", () => {
	const yourTurn = { kind: "budget" as const, cases: 1, dollars: 0.004 };
	const one = { ...listed(1, 4), yourTurn };
	expect(textOf(one)).toBe(
		"Rehearsal Next: a run for each case 1 of 4 cases has one. No run yet: case-2, case-3, case-4. Then a budget: less than $0.01 for this case so far.",
	);
	expect(goingOnIn(one).isYourTurn).toBeUndefined();
	expect(goingOnIn(one).row).toBe("1 of 4 cases has a run");
	expect(goingOnIn({ ...listed(4, 4), yourTurn }).isYourTurn).toBe(true);
	expect(
		goingOnIn({ ...one, yourTurn: { ...yourTurn, isSpent: true } }).isYourTurn,
	).toBe(true);
	expect(goingOnIn({ ...one, cases: 1 }).isYourTurn).toBe(true);
});

test("ended, the experiment opened since is said, with the way to it", () => {
	const over = { ...listed(0, 3), phase: "ended" as const };
	const html = renderToStaticMarkup(
		<NowLine experiment={over} next={{ n: 8, onGo: () => {} }} />,
	);
	expect(html.replace(/<[^>]+>/g, "")).toContain(
		"No version was tried.exp:8 has opened go to exp:8",
	);
	expect(textOf(over)).not.toContain("has opened");
});

test("at rest the new cases wait, with no dot; none new, all of them; ended, that no version was tried", () => {
	const over = { ...withNew, ...noneTried };
	expect(textOf(over)).toBe(
		`Rehearsal Next: the original&#x27;s replays 3 new cases not replayed yet: each is run again through your app as it was when this started.`,
	);
	expect(renderToStaticMarkup(<NowLine experiment={over} />)).not.toContain(
		"pulse",
	);
	expect(textOf({ ...over, recorded: 8 })).toStartWith(
		"Rehearsal Next: the original&#x27;s replays 1 new case not replayed yet: it is run again",
	);
	expect(textOf({ ...over, recorded: 7 })).toBe(
		`Rehearsal Next: the original&#x27;s replays 7 cases not replayed yet: each is run again through your app as it was when this started.`,
	);
	expect(textOf({ ...over, phase: "ended" })).toBe(
		"Ended No version was tried.",
	);
});

test("until a first version is judged the line never leaves, nor the word in the original's row, wherever it was left", () => {
	const original = (stage: Partial<ExperimentStage>): OverviewExperiment => ({
		...withNew,
		comparisons: [],
		versions: [
			versionNamed("original", {
				stands: Array<CaseStand>(7).fill("in this wave"),
				stage: {
					at: 1,
					words: "",
					times: [{ at: 1, name: "original replays", done: 9, of: 9 }],
					...stage,
				},
			}),
		],
	});
	const stopped = original({ done: 4, of: 9 });
	const its = {
		"its replays left part way": stopped,
		"its judging left part way": original({ at: 3, done: 4, of: 9 }),
		"rubric written": original({ done: 9, of: 9 }),
		"no rubric": { ...original({ done: 9, of: 9 }), questions: [] },
		"a stop with a cause": {
			...stopped,
			stage: {
				at: 1 as const,
				words: "",
				halt: {
					cause: "original stopped, 3 replays in a row failed: r1",
					who: "agent" as const,
				},
			},
		},
		"another took its place": { ...stopped, phase: "ended" as const },
	};
	expect(
		Object.fromEntries(
			Object.entries(its).map(([at, each]) => [
				at,
				[textOf(each), goingOnIn(each)?.row],
			]),
		),
	).toEqual({
		"its replays left part way": [
			"Next: the original&#x27;s other 5 replays 4 of 9 are in, nothing runs now.",
			"4 of 9 replays in, the others come next",
		],
		"its judging left part way": [
			"Judging stopped 4 of 9 replays judged",
			"judging stopped: 4 of 9 replays judged",
		],
		"rubric written": [
			"Next: judging the original The rubric is written, the replays below are not judged yet.",
			"9 replays, not judged yet",
		],
		"no rubric": [
			"Next: the rubric Your agent writes the criteria from the outputs below. You can read them and change them.",
			"9 replays, no rubric yet",
		],
		"a stop with a cause": ["Stopped 3 replays in a row failed", "stopped"],
		"another took its place": [
			"Ended No version was tried.",
			"ended, no version tried",
		],
	});
});

test("a line at work comes first, from the moment it is typed: getting ready, its replays, its judges, what it waits for", () => {
	const line = { typed: "gbench try v3", at: agoIso(80) };
	const count = { done: 4, of: 9 };
	const said = (what: NowDoing["what"], now: Partial<NowDoing> = {}) =>
		textOf(atWork(what, { line, ...now }));
	expect(said("getting ready")).toBe("Getting v3 ready for 1:15");
	const { on: _, ...unnamed } = atWork("getting ready", { line }).now ?? {
		what: "getting ready" as const,
		since: "",
	};
	expect(textOf({ ...withNew, now: unnamed })).toBe("Getting ready for 1:15");
	expect(said("replaying", { ...count, on: "original" })).toBe(
		"Replaying the original: 4 of 9 replays for 1:15",
	);
	expect(said("waiting on the rate limit", count)).toBe(
		"Replaying v3: 4 of 9 replays waiting on the rate limit · for 1:15",
	);
	expect(said("judging", { ...count, on: "v1, v3" })).toBe(
		"Judging v1, v3: 4 of 9 replays for 1:15",
	);
	expect(said("waiting for a judge", count)).toBe(
		"Waiting for a judge: 4 of 9 replays judged for 1:15",
	);
	expect(textOf(atWork("replaying", { ...count, stage: { at: 4 } }))).toBe(
		"Confirming v3: 4 of 9 replays for 1:15",
	);
});

test("the turn to give a budget is said the moment the replays stop", () => {
	const its = {
		...withNew,
		...noneTried,
		yourTurn: { kind: "budget" as const, cases: 2, dollars: 0.4 },
	};
	expect(textOf(its)).toStartWith(
		"Your turn Rehearsal Tell your agent how much it may spend a day.",
	);
});

test("its line ended with replays no judge took: said at rest, with no clock", () => {
	const left = atWork("waiting for a judge", { done: 4, of: 9 });
	expect(textOf(left)).toBe("Waiting for a judge 4 of 9 replays judged");
	expect(renderToStaticMarkup(<NowLine experiment={left} />)).not.toContain(
		"pulse",
	);
});

test("a version's replays say on which cases: how many of all, then how many more, with that round's own count (runs-cases-waves#D35)", () => {
	const on = (version: Partial<OverviewVersion>, times = {}) => {
		const its = atWork("replaying", {
			done: 7,
			of: 24,
			stage: { times: [{ at: 2, name: "", done: 7, of: 24, ...times }] },
		});
		return textOf({
			...its,
			versions: its.versions.map((each) =>
				each.name === "v3" ? { ...each, ...version } : each,
			),
		}).replace(" for 1:15", "");
	};
	const round = (
		of: number,
		judged = 0,
	): Pick<OverviewVersion, "stands" | "inRound"> => ({
		stands: [
			...Array<CaseStand>(judged).fill("judged"),
			...Array<CaseStand>(of).fill("in this wave"),
			...Array<CaseStand>(12 - of - judged).fill("not tried"),
		],
		inRound: Array.from({ length: of }, (_, at) => `r${at}`),
	});
	// one of the two judged already
	expect(on({ ...round(1, 1), inRound: ["r1", "r2"], waves: [] })).toStartWith(
		"Replaying v3 on 2 of 12 cases:",
	);
	expect(on(round(2))).toBe("Replaying v3 on 2 of 12 cases: 7 of 24 replays");
	// more replays of cases that stay judged
	expect(on({ ...round(0, 2), inRound: ["r1", "r2"] })).toBe(
		"Replaying v3 on 2 of 12 cases: 7 of 24 replays",
	);
	const added = (from: number) => [{ case: "r1", from, to: from + 3 }];
	const waves = [
		{ done: 6, of: 6 },
		{ done: 1, of: 18 },
	];
	expect(on({ ...round(6, 2), waves: [added(0), added(0)] }, { waves })).toBe(
		"Replaying v3 on six more cases: 1 of 18 new replays (6 kept)",
	);
	// more replays of cases it ran before are no more cases
	expect(on({ ...round(6), waves: [added(0), added(3)] })).toStartWith(
		"Replaying v3 on 6 of 12 cases:",
	);
});

test("D40: a version started while something is read is offered on the line, beside what goes on, or alone", () => {
	const offered = (its: OverviewExperiment) =>
		renderToStaticMarkup(
			<NowLine experiment={its} offered="v4" onVersion={() => {}} />,
		)
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ")
			.trim();
	expect(offered(atWork("replaying", { done: 0, of: 18 }))).toBe(
		"Replaying v3: 0 of 18 replays for 1:15 v4 has started go to v4",
	);
	// the one at work: said once
	expect(
		offered({
			...atWork("replaying", { on: "v4", done: 1, of: 6 }),
			versions: [...experiment.versions, versionNamed("v4")],
		}),
	).toBe("v4 has started: 1 of 6 replays for 1:15 go to v4");
	expect(offered({ ...experiment, phase: "ended" })).toBe(
		"Ended v4 has started go to v4",
	);
});

test("D43: the line about another version than the one open ends in the way to it, however long that one has run; about the one open, not", () => {
	const on = (what: NowDoing["what"], shown?: string) =>
		renderToStaticMarkup(
			<NowLine
				experiment={atWork(what, { done: 1, of: 6 })}
				shown={shown}
				onVersion={() => {}}
			/>,
		)
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ")
			.trim();
	expect(on("replaying", "v1")).toBe(
		"v3 has started: 1 of 6 replays for 1:15 go to v3",
	);
	expect(on("judging", "v1")).toBe(
		"Judging v3: 1 of 6 replays for 1:15 go to v3",
	);
	for (const shown of ["v3", undefined])
		expect(on("replaying", shown)).toBe(
			"Replaying v3: 1 of 6 replays for 1:15",
		);
});

test("a look at a commit on one case is said by its commit, with no count of replays", () => {
	const look = (what: NowDoing["what"], on?: string): OverviewExperiment => ({
		...withNew,
		now: { what, since: agoIso(41), ...(on ? { on } : {}) },
	});
	expect(textOf(look("replaying", "abc1234"))).toStartWith(
		"Looking at abc1234 on one case",
	);
	expect(textOf(look("replaying"))).toStartWith("Replaying on one case");
	expect(textOf(look("replaying"))).not.toContain("undefined");
});

test("the original on a part of the cases, before any version: the line says it is a rehearsal, at work and at rest; on all of them it does not", () => {
	const rehearsed = (stands: CaseStand[], now?: NowDoing) => ({
		...listed(4, 4),
		cases: 2,
		nextToCome: "v1",
		versions: [
			versionNamed("original", {
				stands,
				stage: {
					at: now?.what === "replaying" ? 1 : 3,
					words: "",
					times: [{ at: 1, name: "original replays", done: 6, of: 6 }],
				},
			}),
		],
		...(now ? { now } : {}),
	});
	const part: CaseStand[] = ["judged", "judged", "not tried", "not tried"];
	const since = agoIso(75);
	expect(
		textOf(
			rehearsed(part, {
				what: "judging",
				on: "original",
				since,
				done: 2,
				of: 6,
			}),
		),
	).toBe(
		"Rehearsal Judging the original against itself: 2 of 6 replays for 1:15",
	);
	expect(
		textOf(
			rehearsed(part, {
				what: "replaying",
				on: "original",
				since,
				done: 2,
				of: 6,
			}),
		),
	).toStartWith("Rehearsal Replaying the original on 2 of 4 cases: 2 of 6");
	expect(textOf(rehearsed(part))).toStartWith(
		"Rehearsal The original is judged against itself on 2 of 4 cases.",
	);
	expect(
		textOf(rehearsed(["judged", "judged", "judged", "judged"])),
	).not.toContain("Rehearsal");
});

test("a rehearsal from the experiment's opening, a commit looked at meanwhile, until the original has run on every case; none for a short list, nor where programs alone decide", () => {
	const stood = (
		tried: number,
		of: number,
		more: Partial<OverviewExperiment> = {},
	): OverviewExperiment => ({
		...listed(of, of),
		versions: [
			versionNamed("original", {
				stands: Array.from({ length: of }, (_, at) =>
					at < tried ? ("in this wave" as const) : ("not tried" as const),
				),
			}),
		],
		...more,
	});
	const isSaid = (its: OverviewExperiment) => textOf(its).includes("Rehearsal");
	const look: Partial<OverviewExperiment> = {
		now: { what: "replaying", on: "5536b3f", since: agoIso(75) },
	};
	expect(isSaid(stood(0, 12))).toBe(true);
	// as the bench says it before the original's first replay: not where it stands
	expect(
		isSaid({ ...listed(12, 12), versions: [versionNamed("original")] }),
	).toBe(true);
	expect(textOf(stood(0, 12, look))).toStartWith(
		"Rehearsal Looking at 5536b3f on one case",
	);
	expect(
		renderToStaticMarkup(<NowLine experiment={stood(0, 12, look)} />),
	).toContain("amber");
	expect(isSaid(stood(0, 0, { recorded: 0 }))).toBe(true);
	expect(isSaid(stood(3, 12))).toBe(true);
	expect(isSaid(stood(12, 12))).toBe(false);
	expect(isSaid(stood(0, 3))).toBe(false);
	const checks = experiment.questions.map((each) => ({
		...each,
		grader: "programmatic" as const,
	}));
	expect(isSaid(stood(0, 12, { questions: checks }))).toBe(false);
	expect(isSaid(stood(0, 12, { phase: "ended" }))).toBe(false);
});
