// A version's waves in its stages' bars, one segment each; which of them brought a pair.
import { expect, test } from "bun:test";
import type { PairRow, WaveCase } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { StageSteps } from "./stage";
import { waveOf } from "./wave-segments";

const pairs: PairRow[] = ["c1", "c1", "c1", "c2", "c3"].map((name, at) => ({
	id: `p${at + 1}`,
	case: name,
	readings: [],
}));
const asked = (name: string, from: number, to: number): WaveCase => ({
	case: name,
	from,
	to,
});
const wavesOf = (
	rows: readonly PairRow[],
	waves?: readonly (readonly WaveCase[])[],
) => rows.map((row) => waveOf(row, rows, waves));

test("a pair is of the wave that asked for its replay; of the original's two judged together, for the last of them; 0 where no wave is known to", () => {
	const waves = [
		[asked("c1", 0, 1), asked("c2", 0, 1)],
		[asked("c1", 1, 3), asked("c3", 0, 1)],
	];
	expect(wavesOf(pairs, waves)).toEqual([1, 2, 2, 1, 2]);
	expect(wavesOf(pairs)).toEqual([0, 0, 0, 0, 0]);
	const own: PairRow[] = [
		{ id: "p1", case: "c1", replays: [1, 2], readings: [] },
		{ id: "p3", case: "c1", replays: [3], readings: [] },
		{ id: "p4", case: "c1", replays: [4], readings: [] },
	];
	expect(wavesOf(own, [[asked("c1", 0, 3)], [asked("c1", 3, 4)]])).toEqual([
		1, 1, 2,
	]);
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
		<StageSteps
			version="original"
			isOriginal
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
	expect(html).toContain('aria-label="Wave 1 · 20 of 20 replays judged"');
	expect(html).toContain('aria-label="Wave 2 · not judged"');
	expect(html).toContain("<dt>wave 2</dt><dd>not judged</dd>");
	expect(html).not.toContain("0 of 0");
});
