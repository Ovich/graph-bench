// A version's cases wave by wave: a band before each wave's own, one segment a wave in its bars, the graph's noise band.
import { expect, test } from "bun:test";
import type { PairRow, WaveCase } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { StageSteps } from "./stage";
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

test("a case asked for more replays later stands under both waves, each with its own pairs, in the order the keys take", () => {
	const waves = inWaves(byCase, pairs, [
		[asked("c1", 0, 1), asked("c2", 0, 1)],
		[asked("c1", 1, 3), asked("c3", 0, 1)],
	]);
	expect(shownIn(waves)).toEqual([
		[1, "p1", "p4"],
		[2, "p2", "p3", "p5"],
	]);
	expect(listedIn(waves).map(({ id }) => id)).toEqual([
		"p1",
		"p4",
		"p2",
		"p3",
		"p5",
	]);
});

test("one wave, or cases no wave brought: one list, no band", () => {
	const all = [[undefined, "p1", "p2", "p3", "p4", "p5"]];
	expect(shownIn(inWaves(byCase, pairs, undefined))).toEqual(all);
	expect(
		shownIn(inWaves(byCase, pairs, [[asked("c8", 0, 1)], [asked("c9", 0, 1)]])),
	).toEqual(all);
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
