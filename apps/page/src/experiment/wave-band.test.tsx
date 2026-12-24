// A version's cases wave by wave: a band before each wave's own, one segment a wave in its bars, the graph's noise band.
import { expect, test } from "bun:test";
import type { PairRow, WaveCase } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { OriginalStages, StageSteps } from "./stage";
import { inWaves, listedIn, WaveBand } from "./wave-band";

const pairs: PairRow[] = ["c1", "c1", "c1", "c2", "c3"].map((name, at) => ({
	id: `p${at + 1}`,
	case: name,
	readings: [],
}));
const byCase = [...Map.groupBy(pairs, (each) => each.case)];
const asked = (name: string, from: number, to: number): WaveCase => ({
	case: name,
	from,
	to,
});
const shownIn = (waves: ReturnType<typeof inWaves>) =>
	waves.map(({ n, byCase: its }) => [
		n,
		...its.flatMap(([, rows]) => rows.map(({ id }) => id)),
	]);

test("a case asked for more replays later stands under both waves, the newest first, each with its own pairs, in the order the keys take", () => {
	const waves = inWaves(byCase, pairs, [
		[asked("c1", 0, 1), asked("c2", 0, 1)],
		[asked("c1", 1, 3), asked("c3", 0, 1)],
	]);
	expect(shownIn(waves)).toEqual([
		[2, "p2", "p3", "p5"],
		[1, "p1", "p4"],
	]);
	expect(listedIn(waves).map(({ id }) => id)).toEqual([
		"p2",
		"p3",
		"p5",
		"p1",
		"p4",
	]);
});

test("one wave, or cases no wave brought: one list, no band", () => {
	const all = [[undefined, "p1", "p2", "p3", "p4", "p5"]];
	expect(shownIn(inWaves(byCase, pairs, undefined))).toEqual(all);
	expect(
		shownIn(inWaves(byCase, pairs, [[asked("c8", 0, 1)], [asked("c9", 0, 1)]])),
	).toEqual(all);
});

test("the original's: two replays judged together are of the wave that brought the last of them", () => {
	const own: PairRow[] = [
		{ id: "p1", case: "c1", replays: [1, 2], readings: [] },
		{ id: "p3", case: "c1", replays: [3], readings: [] },
		{ id: "p4", case: "c1", replays: [4], readings: [] },
	];
	const waves = inWaves([["c1", own]], own, [
		[asked("c1", 0, 3)],
		[asked("c1", 3, 4)],
	]);
	expect(shownIn(waves)).toEqual([
		[2, "p4"],
		[1, "p1", "p3"],
	]);
	const first = waves.at(-1);
	expect(
		renderToStaticMarkup(<WaveBand n={1} byCase={first?.byCase ?? []} />),
	).toContain('title="1 case, 3 replays"');
});

test("the band says its wave and nothing else; its counts on hover", () => {
	const html = renderToStaticMarkup(<WaveBand n={2} byCase={byCase} />);
	expect(html).toContain('title="3 cases, 5 pairs"');
	expect(html.replace(/<[^>]+>/g, "")).toBe("Wave 2");
});

test("a stage with several waves has a segment for each, filled by its own count; with one, one bar", () => {
	const stage = (waves?: { done: number; of: number }[]) =>
		renderToStaticMarkup(
			<StageSteps
				version="v1"
				stage={{
					at: 2,
					done: 17,
					of: 24,
					unit: "replays",
					words: "replaying v1 · 17 of 24 replays",
					times: [
						{
							at: 2,
							name: "v1 replays",
							done: 17,
							of: 24,
							startedAt: "2026-12-18T10:43:00.000Z",
							...(waves ? { waves } : {}),
						},
					],
				}}
			/>,
		);
	const html = stage([
		{ done: 15, of: 15 },
		{ done: 2, of: 9 },
	]);
	expect(html).toContain('aria-label="Wave 1 · 15 of 15 replays"');
	expect(html).toContain('aria-label="Wave 2 · 2 of 9 replays"');
	expect(html).toContain("<dt>wave 2</dt><dd>2 of 9</dd>");
	expect(stage()).not.toContain("WaveSegments");
});

test("a wave the original isn't judged on says so, never 0 of 0", () => {
	const html = renderToStaticMarkup(
		<OriginalStages
			isAtRest
			app={null}
			conversations={null}
			toCome={{ replays: "", judging: "" }}
			stage={{
				at: 5,
				words: "original judged",
				times: [
					{
						at: 3,
						name: "judging",
						done: 20,
						of: 20,
						waves: [
							{ done: 20, of: 20 },
							{ done: 0, of: 0 },
						],
					},
				],
			}}
		/>,
	);
	expect(html).toContain('aria-label="Wave 1 · 20 of 20 judgments"');
	expect(html).toContain('aria-label="Wave 2 · not judged"');
	expect(html).toContain("<dt>wave 2</dt><dd>not judged</dd>");
	expect(html).not.toContain("0 of 0");
});
