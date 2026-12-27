// The side a version is read against stays the person's (runs-cases-waves#D43): a later wave against another is there to be
// chosen, and moves nothing; the numbers say which side they are against.
import { expect, test } from "bun:test";
import type { OverviewExperiment } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { detail, experiment, versionNamed } from "./experiment.fixture";
import { openedFrom, placeFollowed } from "./experiment-page";
import type { ExperimentPlace } from "./experiment-places";
import { VersionPanel } from "./version-panel";

const [compared] = experiment.comparisons;
if (!compared) throw new Error("no comparison");

/** v7 as judged so far, its newest comparison last: `[4, "v5"]`, against v5. */
const v7Judged = (...against: [number, string][]): OverviewExperiment => ({
	...experiment,
	versions: ["original", "v5", "v7"].map((name) =>
		versionNamed(name, name === "v7" ? { result: against.at(-1)?.[0] } : {}),
	),
	comparisons: against
		.map(([n, a]) => ({ ...compared, n, a, b: "v7" }))
		.reverse(),
});
/** What the page reads as the experiment goes on under it, place after place. */
const readThrough = (...steps: [OverviewExperiment, ExperimentPlace][]) => {
	let soFar: Parameters<typeof placeFollowed>[2];
	return steps.map(([now, place]) => {
		const followed = placeFollowed(now, place, soFar);
		soFar = followed.soFar;
		return followed.read.comparison;
	});
};

const againstV5 = v7Judged([4, "v5"]);
const thenOriginal = v7Judged([4, "v5"], [6, "original"]);
const thenV5 = v7Judged([4, "v5"], [6, "original"], [8, "v5"]);
const byName = { experiment: 1, version: "v7" };
const at = (comparison: number) => ({ experiment: 1, comparison });

test("a version read against another stays there when a wave is judged against the original, however it was opened; judged again against the first, it goes on with that", () => {
	for (const place of [byName, at(4)])
		expect(
			readThrough([againstV5, place], [thenOriginal, place], [thenV5, place]),
		).toEqual([4, 4, 8]);
});

test("a pair open through a further wave, or an earlier wave's opened cold: the same pair, over every wave against that side, never the other's", () => {
	const twoWaves: OverviewExperiment = {
		...v7Judged([7, "v5"]),
		comparisons: [{ ...compared, n: 7, a: "v5", b: "v7", tookOn: [4, 5] }],
	};
	const p1 = (comparison: number) => ({ ...at(comparison), pair: "p1" });
	expect(readThrough([v7Judged([5, "v5"]), p1(5)], [twoWaves, p1(5)])).toEqual([
		5, 7,
	]);
	for (const earlier of [4, 5])
		expect(placeFollowed(twoWaves, p1(earlier), undefined).read).toEqual(p1(7));
	const besideOriginal: OverviewExperiment = {
		...twoWaves,
		comparisons: [
			{ ...compared, n: 6, a: "original", b: "v7" },
			...twoWaves.comparisons,
		],
	};
	expect(
		readThrough(
			[thenOriginal, p1(4)],
			[thenOriginal, p1(4)],
			[besideOriginal, p1(4)],
		),
	).toEqual([4, 4, 7]);
	const originalLast = v7Judged([4, "original"], [6, "v5"]);
	expect(readThrough([originalLast, p1(4)], [originalLast, p1(4)])).toEqual([
		4, 4,
	]);
});

test("the other side chosen is the one kept from then on; opened for the first time a version is on its newest", () => {
	expect(
		readThrough([againstV5, byName], [thenOriginal, at(6)], [thenV5, at(6)]),
	).toEqual([4, 6, 6]);
	expect(readThrough([thenOriginal, byName])).toEqual([6]);
});

test("a version opened again from the list, its steps or its name is on the side it was read against; its own sides open as chosen", () => {
	const read = placeFollowed(againstV5, at(4), undefined).soFar;
	const { soFar } = placeFollowed(againstV5, { experiment: 1 }, read);
	expect(openedFrom(thenOriginal, at(6), soFar, undefined)).toEqual(at(4));
	expect(openedFrom(thenOriginal, at(6), soFar, "v5")).toEqual(at(4));
	expect(openedFrom(thenOriginal, at(6), soFar, "v7")).toEqual(at(6));
	expect(openedFrom(thenOriginal, at(6), undefined, undefined)).toEqual(at(6));
	expect(placeFollowed(thenOriginal, byName, soFar).read).toEqual(at(4));
});

test("over its results a version says which side they are against, the other there to be chosen", () => {
	const html = renderToStaticMarkup(
		<VersionPanel
			experiment={thenOriginal}
			detail={{
				...detail,
				a: "v5",
				b: "v7",
				comparison: { ...detail.comparison, n: 4, a: "v5", b: "v7" },
			}}
			choice={{
				filter: { all: true },
				order: { by: { name: true }, lowestFirst: true },
				isUnderWay: false,
				listed: [],
				inAll: 0,
				onFilter: () => {},
				onOrder: () => {},
			}}
			onTurn={() => {}}
			onPair={() => {}}
			onClose={() => {}}
			onAddress={() => {}}
		/>,
	);
	expect(html).toMatch(/aria-pressed="false"[^>]*>original<\/button>/);
	expect(html).toMatch(/aria-pressed="true"[^>]*>v5<\/button>/);
});
