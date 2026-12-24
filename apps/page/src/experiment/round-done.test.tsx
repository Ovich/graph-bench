// Once a version's round is judged and nothing goes on: what the head's line says of it, for every way it can have gone
// (runs-cases-waves#D35).
import { expect, test } from "bun:test";
import type {
	CaseStand,
	CriterionStanding,
	OverviewExperiment,
	OverviewVersion,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment, versionNamed } from "./experiment.fixture";
import { NowLine } from "./now-line";
import { roundDone } from "./round-done";

const standsOf = (judged: number, open: number, left = 0): CaseStand[] => [
	...Array<CaseStand>(judged).fill("judged"),
	...Array<CaseStand>(left).fill("not judged"),
	...Array<CaseStand>(open).fill("not tried"),
];

/** v3 the last judged, on its questions these standings. */
const judgedOn = (
	stands: CaseStand[],
	standings: CriterionStanding[],
	more: Partial<OverviewVersion> = {},
): OverviewExperiment => ({
	...experiment,
	versions: [
		versionNamed("original"),
		versionNamed("v2", { result: 2, stands: standsOf(2, 14) }),
		versionNamed("v3", { result: 3, stands, ...more }),
	],
	comparisons: experiment.comparisons
		.filter(({ n }) => n === 3 || n === 2)
		.map((each) =>
			each.n === 3
				? {
						...each,
						judgedAt: "2026-12-24T18:00:00.000Z",
						verdicts: standings.map((standing, at) => ({
							reading: `question ${at + 1}`,
							grader: "pairwise" as const,
							standing,
						})),
					}
				: { ...each, judgedAt: "2026-12-24T17:00:00.000Z" },
		),
});
const saidOf = (its: OverviewExperiment) => {
	const { what, rest } = roundDone(its) ?? {};
	return what && [what, rest].filter(Boolean).join(" ");
};

test("a first look; six more would tell, or the others where they are no more than six", () => {
	expect(saidOf(judgedOn(standsOf(2, 10), ["too few cases"]))).toBe(
		"Done: v3 on 2 of 12 cases, a first look. 10 cases not tried. About six more would tell if it holds.",
	);
	expect(saidOf(judgedOn(standsOf(2, 1), ["too few cases"]))).toBe(
		"Done: v3 on 2 of 3 cases, a first look. 1 case not tried. It would tell if it holds.",
	);
});

test("from six cases: better, no clear gain, worse, or both; what is next follows from it", () => {
	const on8 = standsOf(8, 8);
	expect(saidOf(judgedOn(on8, ["better", "no clear difference"]))).toBe(
		"Done: v3 is better, on 8 of 16 cases. 8 cases not tried. They would tell how firm that is.",
	);
	expect(saidOf(judgedOn(on8, ["no clear difference", "tied"]))).toBe(
		"Done: v3 on 8 of 16 cases, no clear gain. Next: another version, or v3 on the other 8 cases.",
	);
	expect(saidOf(judgedOn(on8, ["worse"]))).toBe(
		"Done: v3 is worse, on 8 of 16 cases. Next: another version, or v3 on the other 8 cases.",
	);
	expect(saidOf(judgedOn(on8, ["better", "worse", "worse"]))).toBe(
		"Done: v3 is better on 1 question and worse on 2, on 8 of 16 cases. Next: another version, or v3 on the other 8 cases.",
	);
});

test("judged against another version, it says which in every way it can have gone", () => {
	const whatOf = (stands: CaseStand[], standings: CriterionStanding[]) =>
		roundDone(judgedOn(stands, standings, { against: "v2" }))?.what;
	const on8 = standsOf(8, 8);
	expect(whatOf(on8, ["worse"])).toBe(
		"Done: v3 is worse than v2, on 8 of 16 cases.",
	);
	expect(whatOf(on8, ["better"])).toBe(
		"Done: v3 is better than v2, on 8 of 16 cases.",
	);
	expect(whatOf(on8, ["better", "worse"])).toBe(
		"Done: v3 is better than v2 on 1 question and worse on 1, on 8 of 16 cases.",
	);
	expect(whatOf(on8, ["tied"])).toBe(
		"Done: v3 against v2 on 8 of 16 cases, no clear gain.",
	);
	expect(whatOf(standsOf(3, 9), ["too few cases"])).toBe(
		"Done: v3 against v2 on 3 of 12 cases, a first look.",
	);
});

test("on all of them what came out alone; cases replayed and not judged have a count of their own", () => {
	expect(saidOf(judgedOn(standsOf(16, 0), ["better"]))).toBe(
		"Done: v3 is better, on all 16 cases.",
	);
	expect(saidOf(judgedOn(standsOf(8, 5, 3), ["better"]))).toBe(
		"Done: v3 is better, on 8 of 16 cases. 3 cases not judged yet. 5 cases not tried. They would tell how firm that is.",
	);
});

test("the version judged last, whichever it is; none judged, nothing", () => {
	const its = judgedOn(standsOf(8, 8), ["better"]);
	const later = its.comparisons.map((each) =>
		each.n === 2 ? { ...each, judgedAt: "2026-12-24T19:00:00.000Z" } : each,
	);
	expect(roundDone({ ...its, comparisons: later })?.version).toBe("v2");
	expect(roundDone({ ...its, comparisons: [] })).toBeUndefined();
	expect(
		roundDone({ ...judgedOn(standsOf(0, 16, 0), ["not judged yet"]) }),
	).toBeUndefined();
});

test("the head's line says it with what to tell the agent; what goes on comes first, and one stopped or ended says nothing", () => {
	const its = {
		...judgedOn(standsOf(2, 10), ["too few cases"]),
		cases: 2,
		recorded: 12,
	};
	const htmlOf = (more: Partial<OverviewExperiment>) =>
		renderToStaticMarkup(<NowLine experiment={{ ...its, ...more }} />);
	const html = htmlOf({});
	expect(html).toContain('class="now-line done"');
	expect(html).toContain("copy for your agent");
	expect(html).toContain('title="Run v3 on six more cases and judge them."');
	expect(html).not.toContain("not replayed yet");
	expect(
		htmlOf({ playing: { since: new Date().toISOString() } }),
	).not.toContain("Done:");
	expect(htmlOf({ phase: "ended" })).toBe("");
	expect(
		htmlOf({
			stage: { at: 2, words: "", halt: { cause: "budget", who: "person" } },
		}),
	).toBe("");
});
