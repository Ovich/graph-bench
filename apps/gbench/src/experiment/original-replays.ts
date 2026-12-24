// The original's replays as they are read, case by case: two judged against each other together, or with their judges;
// then those left over, one by one (runs-cases-waves#D8).
import type { ComparisonRecord, DrawnPair, Records } from "../records";
import { itselfOf } from "./original-alone";
import { type ReplayPair, replaysOf } from "./replay-pairs";
import { newestComparisonOf } from "./standing-comparison";

interface OriginalReplay extends ReplayPair {
	/** By their place in the case, from 1: two judged against each other, or one. */
	replays: number[];
	/** The comparison of the original against itself they are in, and which of its pairs they are. */
	judgedIn?: { comparison: ComparisonRecord; pair: DrawnPair };
}

/** By its first replay, each pair of the original against itself: the last judged, and what a later wave drew since. */
function pairsJudged(
	records: Records,
	n: number,
): Map<string, Required<OriginalReplay>["judgedIn"]> {
	const experiment = records.experiments.get(n);
	const judged = experiment && itselfOf(records, experiment);
	if (!judged) return new Map();
	const { a, b } = judged.setup;
	const newest = newestComparisonOf(records, experiment, a, b) ?? judged;
	return new Map(
		[newest, judged].flatMap((comparison) =>
			comparison.setup.pairs.map(
				(pair) => [pair.a, { comparison, pair }] as const,
			),
		),
	);
}

/** Two together keep the id of the first, `p1` of `p1` and `p2`: one open stays so once it is judged. */
export function originalReplaysOf(
	records: Records,
	n: number,
	original: string,
): OriginalReplay[] {
	const { pairs: replays = [] } = replaysOf(records, n, original) ?? {};
	const judged = pairsJudged(records, n);
	return [...Map.groupBy(replays, (each) => each.case).values()].flatMap(
		(its) => {
			const numberOf = new Map(its.map(({ a }, at) => [a, at + 1]));
			const seconds = new Set<number>();
			return its.flatMap((each, at): OriginalReplay[] => {
				if (seconds.has(at + 1)) return [];
				const judgedIn = judged.get(each.a ?? "");
				const second = judgedIn && numberOf.get(judgedIn.pair.b);
				if (!second) return [{ ...each, replays: [at + 1] }];
				seconds.add(second);
				return [
					{
						...each,
						b: judgedIn.pair.b,
						replays: [at + 1, second],
						judgedIn,
					},
				];
			});
		},
	);
}
