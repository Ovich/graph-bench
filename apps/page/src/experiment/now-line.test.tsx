// The line that says what goes on in an experiment: played while recording is on, replayed, judged, new cases at rest.
import { expect, test } from "bun:test";
import type {
	CaseStand,
	ExperimentStage,
	OverviewExperiment,
	OverviewVersion,
	VersionProgress,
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

const atWork = (
	stage: Omit<ExperimentStage, "words">,
	doing: VersionProgress["doing"],
	name = "v3",
): OverviewExperiment => ({
	...withNew,
	doing: { doing, done: 0, of: 0, on: name },
	stage: { words: "", ...stage },
	versions: experiment.versions.map((each) =>
		each.name === name
			? versionNamed(name, { progress: { doing, done: 0, of: 0 } })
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
	expect(textOf({ ...played, cases: 0, recorded: 0 })).toBe(
		"Recording cases none yet · playing for 2:10",
	);
});

test("the stretch over: the new cases wait, with no dot; none new, nothing is said, nor once it ended", () => {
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
	expect(textOf({ ...over, recorded: 7 })).toBe("");
	expect(textOf({ ...over, phase: "ended" })).toBe("");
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
	expect(goingOnIn(its, NOW - 1)?.what).toBe("Recording more cases");
	expect(goingOnIn(its, NOW)?.what).toBe("3 new cases");
});

test("a line at work comes first: its start, the original's replays, a version's, its judges, the rate limit", () => {
	const since = agoIso(75);
	const times = (at: 1 | 2 | 3) => [
		{ at, name: "", done: 4, of: 9, startedAt: since },
	];
	const count = { done: 4, of: 9 };
	expect(
		textOf({
			...atWork({ at: 2, start: { startedAt: since } }, "replaying"),
			playing: { since },
		}),
	).toBe("Starting v3 for 1:15");
	expect(
		textOf(
			atWork({ at: 1, ...count, times: times(1) }, "replaying", "original"),
		),
	).toBe("Replaying the original: 4 of 9 replays for 1:15");
	expect(
		textOf(
			atWork({ at: 2, ...count, times: times(2) }, "waiting on the rate limit"),
		),
	).toBe("Replaying v3: 4 of 9 replays waiting on the rate limit · for 1:15");
	expect(textOf(atWork({ at: 3, ...count, times: times(3) }, "judging"))).toBe(
		"Judging: 4 of 9 replays judged for 1:15",
	);
});

test("a version's replays say on which cases: how many of all, then how many more, with that round's own count (runs-cases-waves#D35)", () => {
	const on = (version: Partial<OverviewVersion>, times = {}) => {
		const its = atWork(
			{
				at: 2,
				done: 7,
				of: 24,
				times: [{ at: 2, name: "", done: 7, of: 24, ...times }],
			},
			"replaying",
		);
		return textOf({
			...its,
			versions: its.versions.map((each) =>
				each.name === "v3" ? { ...each, ...version } : each,
			),
		});
	};
	const round = (of: number, judged = 0): CaseStand[] => [
		...Array<CaseStand>(judged).fill("judged"),
		...Array<CaseStand>(of).fill("in this wave"),
		...Array<CaseStand>(12 - of - judged).fill("not tried"),
	];
	const inRound = (of: number) =>
		Array.from({ length: of }, (_, at) => `r${at}`);
	expect(on({ stands: round(2), inRound: inRound(2) })).toBe(
		"Replaying v3 on 2 of 12 cases: 7 of 24 replays",
	);
	const added = (from: number) => [{ case: "r1", from, to: from + 3 }];
	const waves = [
		{ done: 6, of: 6 },
		{ done: 1, of: 18 },
	];
	expect(
		on(
			// one of the six judged already
			{ stands: round(5, 3), inRound: inRound(6), waves: [added(0), added(0)] },
			{ waves },
		),
	).toBe("Replaying v3 on six more cases: 1 of 18 replays");
	// more replays of cases it ran before are no more cases
	expect(
		on({ stands: round(6), inRound: inRound(6), waves: [added(0), added(3)] }),
	).toStartWith("Replaying v3 on 6 of 12 cases:");
});

test("D40: a version started while something is read is offered on the line, beside what goes on, or alone", () => {
	const offered = (its: OverviewExperiment) =>
		renderToStaticMarkup(
			<NowLine experiment={its} offered="v4" onVersion={() => {}} />,
		)
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ")
			.trim();
	expect(
		offered(atWork({ at: 2, done: 0, of: 18, unit: "replays" }, "replaying")),
	).toBe("Replaying v3: 0 of 18 replays v4 has started go to v4");
	// the one at work: said once
	expect(
		offered({
			...atWork({ at: 2, done: 1, of: 6, unit: "replays" }, "replaying"),
			versions: [
				...experiment.versions,
				versionNamed("v4", {
					progress: { doing: "replaying", done: 1, of: 6 },
				}),
			],
		}),
	).toBe("Replaying v4: 1 of 6 replays go to v4");
	expect(offered({ ...experiment, phase: "ended" })).toBe(
		"v4 has started go to v4",
	);
});

test("D43: the line about another version than the one open ends in the way to it, however long that one has run; about the one open, not", () => {
	const its = atWork({ at: 2, done: 1, of: 6, unit: "replays" }, "replaying");
	const on = (shown?: string) =>
		renderToStaticMarkup(
			<NowLine experiment={its} shown={shown} onVersion={() => {}} />,
		);
	expect(on("v1")).toEndWith("go to v3</button></span></p>");
	expect(on("v3")).not.toContain("go to");
	expect(on()).not.toContain("go to");
});
