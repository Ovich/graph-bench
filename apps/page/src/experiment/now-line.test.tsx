// The line that says what goes on in an experiment: played while recording is on, replayed, judged, new cases at rest.
import { expect, test } from "bun:test";
import type {
	ExperimentStage,
	OverviewExperiment,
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
	).toBe("Replaying the original: 4 of 9 for 1:15");
	expect(
		textOf(
			atWork({ at: 2, ...count, times: times(2) }, "waiting on the rate limit"),
		),
	).toBe("Replaying v3: 4 of 9 waiting on the rate limit · for 1:15");
	expect(textOf(atWork({ at: 3, ...count, times: times(3) }, "judging"))).toBe(
		"Judging: 4 of 9 for 1:15",
	);
});

test("a version judged, at rest: the last round's count, never the cases still to replay", () => {
	const partly = { judged: 8, of: 16, untried: 8, unjudged: 0 };
	const judgedOnSome = {
		...withNew,
		recorded: 16,
		cases: 8,
		versions: [
			versionNamed("original"),
			versionNamed("v2", { result: 2 }),
			versionNamed("v3", { result: 3, partly }),
		],
		comparisons: experiment.comparisons.map((each) =>
			each.n === 3 ? { ...each, judgedAt: agoIso(5) } : each,
		),
	};
	expect(textOf(judgedOnSome)).toBe("Done: v3 on 8 of 16 cases");
	expect(
		renderToStaticMarkup(<NowLine experiment={judgedOnSome} />),
	).not.toContain("pulse");
	// an older version judged since is the round that ended last
	expect(
		textOf({
			...judgedOnSome,
			comparisons: judgedOnSome.comparisons.map((each) =>
				each.n === 2 ? { ...each, judgedAt: agoIso(1) } : each,
			),
		}),
	).toBe("Done: v2 on 16 of 16 cases");
	// what goes on comes first; stopped short, or tried and not judged, no round is done
	expect(
		textOf({ ...judgedOnSome, playing: { since: agoIso(60) } }),
	).toStartWith("Recording more cases");
	expect(textOf({ ...judgedOnSome, comparisons: [] })).toBe("");
	expect(textOf({ ...judgedOnSome, phase: "ended" })).toBe("");
});

test("D40: a version started while something is read is offered on the line, beside what goes on, or alone", () => {
	const offered = (its: OverviewExperiment) =>
		renderToStaticMarkup(
			<NowLine experiment={its} offered="v4" onOffered={() => {}} />,
		)
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ")
			.trim();
	expect(
		offered(atWork({ at: 2, done: 0, of: 18, unit: "replays" }, "replaying")),
	).toBe("Replaying v3: 0 of 18 v4 has started go to v4");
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
	).toBe("Replaying v4: 1 of 6 go to v4");
	expect(offered({ ...experiment, phase: "ended" })).toBe(
		"v4 has started go to v4",
	);
});
