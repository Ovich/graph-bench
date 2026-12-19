// What compare gives an experiment's export (node-replay §3 experiment/ export, research rec 6): every judgement and every
// label of the person's, one row per sample it is about, so a notebook joins them to the samples, calls and notes by
// `sample_id`. A pairwise answer is about two samples: a row for each, its value that sample's share.

import type { ExportRow } from "../experiment";
import type { DrawnPair, JudgeFileRecord, Records } from "../records";
import { answersNameOf } from "./judge-files";
import { readingsOf } from "./readings";

/** What each judged item of a comparison stands for: a pair's two samples (pairwise), or the samples of one output (single). */
function itemsOf(
	files: readonly JudgeFileRecord[],
	pairs: Map<string, DrawnPair>,
) {
	const held = new Map<string, DrawnPair | string[]>();
	for (const file of files)
		for (const item of file.items) {
			const key = `${answersNameOf(file)}\n${item.id}`;
			if ("pair" in item) {
				const pair = pairs.get(item.pair);
				if (pair) held.set(key, pair);
			} else held.set(key, item.samples);
		}
	return held;
}

/** Every judgement of experiment `n`'s comparisons, one row per sample it is about. */
export function verdictRowsOf(records: Records, n: number): ExportRow[] {
	return records.comparisons.of(n).flatMap((comparison) => {
		const { setup } = comparison;
		const pairs = new Map(setup.pairs.map((pair) => [pair.id, pair]));
		const caseOf = new Map(
			setup.pairs.flatMap((pair) => [
				[pair.a, pair.case],
				[pair.b, pair.case],
			]),
		);
		const items = itemsOf(setup.files, pairs);
		const readings = new Map(
			readingsOf(setup.criteria).map((reading) => [reading.key, reading]),
		);
		return records.comparisons.judgements(comparison.n).flatMap((each) => {
			const reading = readings.get(each.reading);
			const common = {
				comparison: comparison.n,
				rubric: setup.rubric ?? 1,
				criterion: reading?.criterion.name ?? each.reading,
				reading: each.reading,
				grader: reading?.criterion.grader,
				from: each.from,
				...(each.why ? { why: each.why } : {}),
			};
			const about =
				each.from === "settled"
					? pairs.get(each.item)
					: each.from === "failed"
						? (pairs.get(each.item) ?? [each.item])
						: each.from === "checks"
							? [each.item]
							: items.get(`${each.from}\n${each.item}`);
			if (!about) return [];
			if (Array.isArray(about))
				return about.map((sample) => ({
					sample_id: sample,
					case: caseOf.get(sample),
					...common,
					value: each.value,
				}));
			return [
				{
					sample_id: about.a,
					other_sample_id: about.b,
					case: about.case,
					...common,
					value: each.value,
				},
				{
					sample_id: about.b,
					other_sample_id: about.a,
					case: about.case,
					...common,
					value: 1 - each.value,
				},
			];
		});
	});
}

const SAID_OF_SIDE = { A: "better", tie: "tie", B: "worse" } as const;
const flipped = { better: "worse", tie: "tie", worse: "better" } as const;

/** Every label the person gave on experiment `n`'s calibrations, one row per sample of the pair, beside the grader's. */
export function labelRowsOf(records: Records, n: number): ExportRow[] {
	return records.calibrations.of(n).flatMap((set) =>
		set.kind === "skip"
			? []
			: set.pairs.flatMap((pair) =>
					Object.entries(pair.labels).flatMap(([criterion, label]) => {
						// the label as said of the sample shown as A
						const shownA = pair.first === "a" ? pair.samples.a : pair.samples.b;
						const shownB = pair.first === "a" ? pair.samples.b : pair.samples.a;
						const person = SAID_OF_SIDE[label];
						const graderLabel = pair.grader[criterion]?.label;
						const grader = graderLabel ? SAID_OF_SIDE[graderLabel] : undefined;
						const common = {
							calibration: set.n,
							kind: set.kind,
							comparison: pair.comparison,
							pair: pair.pair,
							case: pair.case,
							criterion,
							...(set.confirmed ? { confirmed: set.confirmed } : {}),
						};
						return [
							{
								sample_id: shownA,
								other_sample_id: shownB,
								...common,
								person,
								...(grader ? { grader } : {}),
							},
							{
								sample_id: shownB,
								other_sample_id: shownA,
								...common,
								person: flipped[person],
								...(grader ? { grader: flipped[grader] } : {}),
							},
						];
					}),
				),
	);
}
