// What more could be done with a version tried on part of the cases (runs-cases-waves#D37).
import { expect, test } from "bun:test";
import type {
	CaseStand,
	InstanceState,
	OverviewVersion,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment, versionNamed } from "./experiment.fixture";
import { ExperimentsInstance } from "./instance-context";
import { MoreCases, moreCasesOf } from "./more-cases";

const on = (
	counts: Partial<Record<CaseStand, number>>,
	more: Partial<OverviewVersion> = {},
) =>
	versionNamed("v1", {
		stands: Object.entries(counts).flatMap(([stand, count]) =>
			Array<CaseStand>(count).fill(stand as CaseStand),
		),
		...more,
	});
const running = { ...experiment, phase: "running" as const };
const offerOf = (version: OverviewVersion) => moreCasesOf(running, version);

test("under six judged: six more, what they take told from its own replays; without a price, the time alone; unknown, neither", () => {
	const two = { judged: 2, "not tried": 10 };
	const perCase = { ms: 9_000, dollars: 0.002 };
	expect(offerOf(on(two, { perCase }))).toEqual({
		head: "Run v1 on more cases",
		why: "v1 has run on 2 of your 12 cases. Six more take about a minute and $0.01 to replay.",
		sentence: "Run v1 on six more cases and judge them",
	});
	expect(
		offerOf(on(two, { perCase: { ms: 9_000, dollars: 0.001 } }))?.why,
	).toEndWith("about a minute and less than $0.01 to replay.");
	expect(offerOf(on(two, { perCase: { ms: 60_000 } }))?.why).toEndWith(
		"Six more take about 6 minutes to replay.",
	);
	expect(offerOf(on(two))?.why).toBe("v1 has run on 2 of your 12 cases.");
});

test("from six, or with no more than six left: the others", () => {
	expect(
		offerOf(
			on({ judged: 8, "not tried": 4 }, { perCase: { ms: 2_000, dollars: 1 } }),
		),
	).toEqual({
		head: "Run v1 on the other 4 cases",
		why: "v1 has run on 8 of your 12 cases. The other 4 take under a minute and $4.00 to replay.",
		sentence: "Run v1 on the other 4 cases and judge them",
	});
	expect(offerOf(on({ judged: 2, "not tried": 1 }))).toEqual({
		head: "Run v1 on the other case",
		why: "v1 has run on 2 of your 3 cases.",
		sentence: "Run v1 on the other case and judge it",
	});
});

test("begun and not judged, with no other left: judging it; gone while a wave of any version runs, once all are judged, before any is, and on an ended one", () => {
	expect(offerOf(on({ judged: 8, "not judged": 1 }))?.sentence).toBe(
		"Judge v1 on 1 more case",
	);
	const some = { judged: 8, "not tried": 4 };
	for (const version of [
		on({ judged: 12 }),
		on({ "not judged": 2, "not tried": 10 }),
		versionNamed("v1"),
	])
		expect(offerOf(version)).toBeUndefined();
	expect(moreCasesOf({ ...running, phase: "ended" }, on(some))).toBeUndefined();
	const progress = { doing: "replaying" as const, done: 1, of: 12 };
	for (const name of ["v1", "v3"])
		expect(
			moreCasesOf(
				{ ...running, now: { what: "replaying", on: name, since: "" } },
				on(some),
			),
		).toBeUndefined();
});

test("the box shows the sentence, and copies it with where the version is", () => {
	const html = renderToStaticMarkup(
		<ExperimentsInstance.Provider
			value={{ project: { name: "shop" } } as InstanceState}
		>
			<MoreCases
				experiment={running}
				version={on({ judged: 8, "not tried": 4 })}
			/>
		</ExperimentsInstance.Provider>,
	);
	expect(html).toContain("<q>Run v1 on the other 4 cases and judge them.</q>");
	expect(html).toContain(
		'title="Run v1 on the other 4 cases and judge them: gbench://shop/exp:1/v1"',
	);
});
