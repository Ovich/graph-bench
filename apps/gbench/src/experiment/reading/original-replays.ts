// The original's replays as they are read, case by case: two and two, judged against each other or to be, then the one left
// over (runs-cases-waves#D8).
import type { OwnAnswers } from "@graph-bench/contracts";
import { CompareReading } from "../../compare/reading";
import type {
	ComparisonRecord,
	DrawnPair,
	RecordsReader,
} from "../../records/reader";
import { itselfReadOf } from "./original-alone";
import { type ReplayPair, replaysOf } from "./replay-pairs";
import { newestComparisonOf } from "./standing-comparison";

/** One of its pairs, or a replay it had left alone, by its own id: no other side. */
type PairJudged = Pick<DrawnPair, "id" | "a"> & { b?: string };

interface OriginalReplay extends ReplayPair {
	/** By their place in the case, from 1: two read against each other, or one. */
	replays: number[];
	/** The name each has by itself: an address of either opens the two. */
	names: string[];
	/** The comparison of the original against itself they are in, and which of its pairs they are. */
	judgedIn?: { comparison: ComparisonRecord; pair: PairJudged };
}

/** By its first replay, each pair of the original against itself: the last judged, and what a later wave drew since. */
function pairsJudged(
	records: RecordsReader,
	n: number,
): Map<string, Required<OriginalReplay>["judgedIn"]> {
	const experiment = records.experiments.get(n);
	const judged = experiment && itselfReadOf(records, experiment);
	if (!judged) return new Map();
	const { a, b } = judged.setup;
	const newest = newestComparisonOf(records, experiment, a, b) ?? judged;
	return new Map(
		[newest, judged].flatMap((comparison) =>
			[
				...comparison.setup.pairs,
				...(comparison.setup.alone ?? []).map(
					({ sample }): PairJudged => ({ id: sample, a: sample }),
				),
			].map((pair) => [pair.a, { comparison, pair }] as const),
		),
	);
}

/** What the original answered alone, by question, on every answer there is: those of a wave its judges are still at too. */
export function originalAnswersOf(
	records: RecordsReader,
	n: number,
): Record<string, OwnAnswers> {
	const experiment = records.experiments.get(n);
	const judged = experiment && itselfReadOf(records, experiment);
	if (!judged) return {};
	const { a, b, rubric } = judged.setup;
	const newest = newestComparisonOf(records, experiment, a, b);
	return CompareReading.ownAnswersOf(
		records,
		// answers to other questions never stand beside the verdicts shown
		newest?.setup.rubric === rubric ? newest : judged,
	);
}

/** Two together go by the name of the first, `p1` of `p1` and `p2`, from before they are in to after they are judged. */
export function originalReplaysOf(
	records: RecordsReader,
	n: number,
	original: string,
): OriginalReplay[] {
	const { pairs: replays = [] } = replaysOf(records, n, original) ?? {};
	const judged = pairsJudged(records, n);
	return [...Map.groupBy(replays, (each) => each.case).values()].flatMap(
		(its) => {
			const taken = new Set<number>();
			return its.flatMap((each, at): OriginalReplay[] => {
				if (taken.has(at)) return [];
				const found = judged.get(each.a ?? "");
				// one judged alone has another beside it since: the two are to be judged
				const judgedIn =
					found && (found.pair.b || !its[at + 1]) ? found : undefined;
				// the judges took the replays there were two by two: one that never came back moves the next ones up
				const second = judgedIn
					? its.findIndex(({ a }) => a && a === judgedIn.pair.b)
					: judged.get(its[at + 1]?.a ?? "")?.pair.b
						? -1
						: at + 1;
				const beside = its[second];
				if (!beside)
					return [
						{
							...each,
							replays: [at + 1],
							names: [each.id],
							...(judgedIn ? { judgedIn } : {}),
						},
					];
				taken.add(second);
				return [
					{
						...each,
						...(beside.a ? { b: beside.a } : {}),
						replays: [at + 1, second + 1],
						names: [each.id, beside.id],
						...(judgedIn ? { judgedIn } : {}),
					},
				];
			});
		},
	);
}
