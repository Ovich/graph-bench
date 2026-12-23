// A version's round, from its records: the waves of cases it is replayed then judged on (today one, the whole set worked
// on), then the replays that confirm it. Pure: what a line under way adds, the comparisons it drew, is given. Where a version
// stands, its stage's times and a line's replay count all read it, so they never disagree.
import type { StageCount } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { finalStepOf } from "./final-step";
import { replaysInOf } from "./held-replays";
import { judgingTimedOf, replaysTimedOf, type StageTimed } from "./stage-times";

/** A count of the round, with when each of it came in. */
export interface RoundCount extends StageCount {
	timed: StageTimed;
}

/** Cases replayed together, then judged together; no judgments while none of its judges was asked. */
interface RoundWave {
	cases: readonly string[];
	replays: RoundCount;
	judgments?: RoundCount;
}

export interface Round {
	waves: RoundWave[];
	/** The replays that confirm it, on the cases held back (else fresh ones on those worked on), once it is judged. */
	confirming?: RoundCount;
}

/** The comparisons a version is judged in, and the newest drawn before the line under way (0: none under way). */
export interface Judged {
	comparisons: readonly ComparisonRecord[];
	drawnBefore: number;
}

/** A version's replays on a set of cases: how many count in of those asked, as a line counts them, and when. */
function replaysCountOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	cases: readonly string[],
	isFresh = false,
): RoundCount {
	const through = finalStepOf(experiment.setup.file.read);
	const { done, of, held } = replaysInOf(records, {
		n: experiment.n,
		cases,
		versions: [version],
		replays: experiment.setup.replays,
		...(through ? { through } : {}),
		isFresh,
	});
	return { done, of, timed: replaysTimedOf(records, experiment, held) };
}

/** The judgments of comparisons drawn after `drawnBefore` (the line's own), or still left: one count. */
export function judgmentsCountOf(
	records: Records,
	{ comparisons, drawnBefore }: Judged,
): RoundCount {
	const counted = comparisons
		.map((comparison) => {
			const files = Compare.stateOf(records, comparison.n)?.files ?? [];
			return {
				done: files.reduce((sum, file) => sum + file.answered, 0),
				of: files.reduce((sum, file) => sum + file.items, 0),
				isNew: comparison.n > drawnBefore,
				comparison,
			};
		})
		.filter((each) => each.isNew || each.done < each.of);
	return {
		done: counted.reduce((sum, { done }) => sum + done, 0),
		of: counted.reduce((sum, { of }) => sum + of, 0),
		timed: judgingTimedOf(
			records,
			counted.map(({ comparison }) => comparison),
		),
	};
}

/** A version's round: one wave today, the whole set worked on; judged, what confirms it. */
export function roundOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	judged: Judged = { comparisons: [], drawnBefore: 0 },
): Round {
	const { tuning, test } = experiment.setup.cases;
	const replays = replaysCountOf(records, experiment, version, tuning);
	if (!judged.comparisons.length)
		return { waves: [{ cases: tuning, replays }] };
	return {
		waves: [
			{
				cases: tuning,
				replays,
				judgments: judgmentsCountOf(records, judged),
			},
		],
		confirming: test
			? replaysCountOf(records, experiment, version, test)
			: replaysCountOf(records, experiment, version, tuning, true),
	};
}
