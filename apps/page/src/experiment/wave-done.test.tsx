// Once a version's wave is judged and nothing goes on: what the head's line says of it, for every way it can have gone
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
import { waveDone } from "./wave-done";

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
	const { what, rest } = waveDone(its) ?? {};
	return what && [what, rest].filter(Boolean).join(" ");
};

test("a case of the list with no run yet is in no count: said apart, whatever the version came to", () => {
	const its = judgedOn(standsOf(2, 3), ["no clear difference"]);
	const everyCase = ["a", "b", "c", "d", "e"].map((name, at) => ({
		case: name,
		...(at < 2 ? { run: `agent/${name}` } : {}),
	}));
	expect(saidOf({ ...its, everyCase })).toBe(
		"Done: v3 on all 2 cases, can't tell. What can come next: another version, more cases or the final check. 3 cases with no run yet.",
	);
});

test("on two cases as on any: its result, and how many are not tried", () => {
	expect(saidOf(judgedOn(standsOf(2, 10), ["no clear difference"]))).toBe(
		"Done: v3 on 2 of 12 cases, can't tell. 10 cases not tried yet.",
	);
	expect(saidOf(judgedOn(standsOf(2, 1), ["no clear difference"]))).toBe(
		"Done: v3 on 2 of 3 cases, can't tell. 1 case not tried yet.",
	);
});

test("from six cases: better, can't tell, worse, or both; what is next follows from it", () => {
	const on8 = standsOf(8, 8);
	expect(saidOf(judgedOn(on8, ["better", "no clear difference"]))).toBe(
		"Done: v3 is better, on 8 of 16 cases. 8 cases not tried yet.",
	);
	expect(saidOf(judgedOn(on8, ["no clear difference", "tied"]))).toBe(
		"Done: v3 on 8 of 16 cases, the same on 1 criterion, can't tell on 1. Go to the next version, or run v3 on the other 8 cases.",
	);
	expect(saidOf(judgedOn(on8, ["worse"]))).toBe(
		"Done: v3 is worse, on 8 of 16 cases. Go to the next version, or run v3 on the other 8 cases.",
	);
	expect(saidOf(judgedOn(on8, ["better", "worse", "worse"]))).toBe(
		"Done: v3 is better on 1 criterion and worse on 2, on 8 of 16 cases. Go to the next version, or run v3 on the other 8 cases.",
	);
});

test("judged against another version, it says which in every way it can have gone", () => {
	const whatOf = (stands: CaseStand[], standings: CriterionStanding[]) =>
		waveDone(judgedOn(stands, standings, { against: "v2" }))?.what;
	const on8 = standsOf(8, 8);
	expect(whatOf(on8, ["worse"])).toBe(
		"Done: v3 is worse than v2, on 8 of 16 cases.",
	);
	expect(whatOf(on8, ["better"])).toBe(
		"Done: v3 is better than v2, on 8 of 16 cases.",
	);
	expect(whatOf(on8, ["better", "worse"])).toBe(
		"Done: v3 is better than v2 on 1 criterion and worse on 1, on 8 of 16 cases.",
	);
	expect(whatOf(on8, ["tied"])).toBe(
		"Done: v3 against v2 on 8 of 16 cases, the same.",
	);
	expect(whatOf(standsOf(3, 9), ["no clear difference"])).toBe(
		"Done: v3 against v2 on 3 of 12 cases, can't tell.",
	);
});

test("on all of them: what came out, then what is open to do, the same whatever came out; a final check done is no choice any more; cases replayed and not judged have a count of their own", () => {
	const next =
		"What can come next: another version, more cases or the final check.";
	for (const [standing, said] of [
		["better", "v3 is better, on all 16 cases"],
		["worse", "v3 is worse, on all 16 cases"],
		["no clear difference", "v3 on all 16 cases, can't tell"],
	] as const)
		expect(saidOf(judgedOn(standsOf(16, 0), [standing]))).toBe(
			`Done: ${said}. ${next}`,
		);
	expect(
		saidOf(
			judgedOn(standsOf(16, 0), ["better"], {
				decided: { kind: "not confirmed", reason: "" },
			}),
		),
	).toEndWith("What can come next: another version or more cases.");
	expect(saidOf(judgedOn(standsOf(8, 5, 3), ["better"]))).toBe(
		"Done: v3 is better, on 8 of 16 cases. 3 cases not judged yet. 5 cases not tried yet.",
	);
});

test("the version judged last, whichever it is; none judged, nothing", () => {
	const its = judgedOn(standsOf(8, 8), ["better"]);
	const later = its.comparisons.map((each) =>
		each.n === 2 ? { ...each, judgedAt: "2026-12-24T19:00:00.000Z" } : each,
	);
	expect(waveDone({ ...its, comparisons: later })?.version).toBe("v2");
	expect(waveDone({ ...its, comparisons: [] })).toBeUndefined();
	expect(
		waveDone({ ...judgedOn(standsOf(0, 16, 0), ["not judged yet"]) }),
	).toBeUndefined();
});

test("the head's line says it with what to tell the agent; what goes on comes first, and one stopped or ended says so, nothing to tell the agent", () => {
	const its = {
		...judgedOn(standsOf(2, 10), ["no clear difference"]),
		cases: 2,
		recorded: 12,
	};
	const htmlOf = (more: Partial<OverviewExperiment>) =>
		renderToStaticMarkup(<NowLine experiment={{ ...its, ...more }} />);
	const html = htmlOf({});
	expect(html).toContain('class="now-line rest"');
	expect(html).toContain("copy for your agent");
	expect(html).toContain('title="Run v3 on six more cases and judge them."');
	expect(html).not.toContain("not replayed yet");
	const ended = htmlOf({ phase: "ended" });
	expect(ended).toContain(
		"<b>Ended: v3 on 2 of 12 cases, can&#x27;t tell.</b>",
	);
	expect(ended).not.toContain("copy for your agent");
	const haltedBy = (cause: string, next: string, who: "agent" | "person") =>
		htmlOf({ stage: { at: 2, words: "", halt: { cause, next, who } } })
			.replace(/<[^>]+>/g, " ")
			.replace(/\s+/g, " ");
	expect(
		haltedBy(
			"over the project's budget: 6 replays",
			"gbench budget 2.40",
			"person",
		),
	).toContain(
		"Your turn Tell your agent how much more it may spend. The next replays need a budget of $2.40.",
	);
	expect(
		haltedBy("v3 stopped, its server left", "gbench try v3", "agent"),
	).toBe(" Stopped its server left ");
});

test("judged cases taken out of the list since: the result is on those left, in every way it can have gone", () => {
	const judgedTakenOut = ["third-late-parcel", "gift-wrap"];
	const whatOf = (stands: CaseStand[], standing: CriterionStanding) =>
		waveDone(judgedOn(stands, [standing], { judgedTakenOut }))?.what;
	expect(whatOf(standsOf(6, 0), "better")).toBe(
		"Done: v3 is better, on all 6 cases left in the list.",
	);
	expect(whatOf(standsOf(2, 4), "no clear difference")).toContain(
		"on 2 of 6 cases left in the list, ",
	);
	expect(waveDone(judgedOn(standsOf(6, 0), ["better"]))?.what).toBe(
		"Done: v3 is better, on all 6 cases.",
	);
});
