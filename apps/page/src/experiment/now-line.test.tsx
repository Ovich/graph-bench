// The line that says what goes on in an experiment: played while recording is on, replayed, judged, new cases at rest.
import { expect, test } from "bun:test";
import type {
	CaseStand,
	ExperimentStage,
	NowDoing,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment, versionNamed } from "./experiment.fixture";
import { goingOnIn, NowLine } from "./now-line";

const NOW = Date.parse("2026-12-24T18:00:00.000Z");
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

test("played while recording is on: how many are new, its clock from the stretch's first run", () => {
	const played = { ...withNew, playing: { since: agoIso(130) } };
	expect(textOf(played)).toBe(
		"Recording more cases 3 new so far · playing for 2:10",
	);
	expect(renderToStaticMarkup(<NowLine experiment={played} />)).toContain(
		"pulse live",
	);
	expect(textOf({ ...played, recorded: 7 })).toContain(
		"none new yet · playing for",
	);
	// before any version, the conversations themselves
	expect(
		textOf({
			...played,
			...noneTried,
			recorded: 2,
			playing: { ...played.playing, now: [{ opens: "Hello" }] },
		}),
	).toBe("Recording your app 2 recorded, 1 running · for 2:10");
});

test("the stretch over: the new cases wait, with no dot; none new, all of them; ended, that no version was tried", () => {
	const over = {
		...withNew,
		...noneTried,
		playing: { since: agoIso(300), until: agoIso(1) },
	};
	expect(textOf(over)).toBe("3 new cases not replayed yet");
	expect(renderToStaticMarkup(<NowLine experiment={over} />)).not.toContain(
		"pulse",
	);
	expect(textOf({ ...over, recorded: 8 })).toStartWith("1 new case ");
	expect(textOf({ ...over, recorded: 7 })).toBe("7 cases not replayed yet");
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
				[textOf(each), goingOnIn(each, NOW)?.row],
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

test("it is over at its moment, without another read", () => {
	const its = {
		...withNew,
		...noneTried,
		playing: {
			since: new Date(NOW - 90_000).toISOString(),
			until: new Date(NOW).toISOString(),
		},
	};
	expect(goingOnIn(its, NOW - 1)?.what).toBe("Recording your app");
	expect(goingOnIn(its, NOW)?.what).toBe("3 new cases");
});

test("a line at work comes first, from the moment it is typed: getting ready, its replays, its judges, what it waits for", () => {
	const line = { typed: "gbench try v3", at: agoIso(80) };
	const count = { done: 4, of: 9 };
	const said = (what: NowDoing["what"], now: Partial<NowDoing> = {}) =>
		textOf({
			...atWork(what, { line, ...now }),
			playing: { since: agoIso(9) },
		});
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

test("the turn to give a budget is said the moment the replays stop, the runs still being recorded or not", () => {
	const its = {
		...withNew,
		...noneTried,
		playing: { since: agoIso(20) },
		yourTurn: { kind: "budget" as const, cases: 2, dollars: 0.4 },
	};
	expect(textOf(its)).toStartWith(
		"Your turn Tell your agent how much it may spend.",
	);
});

test("its line ended with replays no judge took: said at rest, with no clock; what is played comes before it", () => {
	const left = atWork("waiting for a judge", { done: 4, of: 9 });
	expect(textOf(left)).toBe("Waiting for a judge 4 of 9 replays judged");
	expect(renderToStaticMarkup(<NowLine experiment={left} />)).not.toContain(
		"pulse",
	);
	expect(textOf({ ...left, playing: { since: agoIso(130) } })).toStartWith(
		"Recording more cases",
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
		"Replaying v3 on six more cases: 1 of 18 replays",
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
