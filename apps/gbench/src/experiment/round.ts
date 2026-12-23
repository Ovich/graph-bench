// A version's round, from its records: the waves of cases it is replayed then judged on, then the replays that confirm it.
// A round in waves (sequential-testing §2.4) counts the wave under way alone, as its RoundView names it; once none is,
// what the round sent and judged; a version without one counts the whole set worked on as one wave. Pure: what a line
// under way adds, the comparisons it drew, is given. Where a version stands, its stage's times and a line's replay count
// all read it, so they never disagree.
import type { RoundView, StageCount } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { finalStepOf } from "./final-step";
import { replaysInOf } from "./held-replays";
import { roundViewIn, type WaveUnderway, waveUnderwayOf } from "./round-view";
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
	/** A line is under way on the version now: in a round in waves, the next wave is under way once one is judged. */
	isUnderway?: boolean;
}

/** A version's replays on a set of cases: how many count in of those asked, as a line counts them, and when. */
function replaysCountOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	cases: readonly string[],
	isFresh = false,
	replays = experiment.setup.replays,
): RoundCount {
	const through = finalStepOf(experiment.setup.file.read);
	const { done, of, held } = replaysInOf(records, {
		n: experiment.n,
		cases,
		versions: [version],
		replays,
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

/** What confirms a version: its replays on the cases held back, else fresh ones on those worked on. */
const confirmingOf = (
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): RoundCount => {
	const { tuning, test } = experiment.setup.cases;
	return test
		? replaysCountOf(records, experiment, version, test)
		: replaysCountOf(records, experiment, version, tuning, true);
};

/** A version's round: its wave under way in a round in waves, else the whole set worked on; judged, what confirms it. */
export function roundOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	judged: Judged = { comparisons: [], drawnBefore: 0 },
): Round {
	const waved = wavedRoundOf(records, experiment, version, judged);
	if (waved) return waved;
	const { tuning } = experiment.setup.cases;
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
		confirming: confirmingOf(records, experiment, version),
	};
}

/** The first wave still to come of a round left open, no line on it yet: its replays the count it stands at. */
function waveWaitingOf(
	view: RoundView,
): Pick<WaveUnderway, "k" | "unit" | "done" | "count"> | undefined {
	const at = view.waves.find(({ state }) => state === "waiting");
	return (
		at && {
			k: at.wave,
			unit: "replays",
			done: at.replays.done,
			count: at.replays.of,
		}
	);
}

/**
 * A round in waves: the wave under way, its own replays then its own judgments, as its RoundView counts them (SQ6's
 * words); none under way, what the round sent, all in, and the judgments of its whole read (else of the wave it stopped
 * after) and of the comparison with the version it was built on. None for a version with no round in waves.
 */
function wavedRoundOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	judged: Judged,
): Round | undefined {
	const view = roundViewIn(
		records,
		experiment,
		version,
		judged.isUnderway ?? false,
	);
	if (!view) return undefined;
	const { tuning } = experiment.setup.cases;
	const confirming = confirmingOf(records, experiment, version);
	const wave = waveUnderwayOf(view) ?? waveWaitingOf(view);
	const at = wave && view.waves.find((each) => each.wave === wave.k);
	if (wave && at) {
		const replays = replaysCountOf(
			records,
			experiment,
			version,
			at.cases,
			false,
			wave.k === 0 ? 1 : experiment.setup.replays,
		);
		const replaysOfWave = {
			done: at.replays.done,
			of: at.replays.of,
			timed: replays.timed,
		};
		if (wave.unit === "replays")
			return { waves: [{ cases: at.cases, replays: replaysOfWave }] };
		const comparison = records.comparisons
			.of(experiment.n)
			.findLast(
				({ setup }) =>
					setup.b === version &&
					setup.a !== version &&
					setup.wave?.k === wave.k,
			);
		return {
			waves: [
				{
					cases: at.cases,
					replays: replaysOfWave,
					judgments: {
						done: wave.done,
						of: wave.count,
						timed: judgingTimedOf(records, comparison ? [comparison] : []),
					},
				},
			],
			confirming,
		};
	}
	// none under way: what the round sent is all it asks; its judgments the waves' with the original, then the one with
	// the version it was built on, drawn once the round is complete
	const sent = replaysCountOf(records, experiment, version, tuning);
	const replays = { ...sent, of: sent.done };
	// a line drawing again after the round (start re-asking a changed question): its own judgments alone, one count
	const isDrawingAgain =
		judged.drawnBefore > 0 &&
		judged.comparisons.some(({ n }) => n > judged.drawnBefore);
	if (isDrawingAgain)
		return {
			waves: [
				{
					cases: tuning,
					replays,
					judgments: judgmentsCountOf(records, judged),
				},
			],
			confirming,
		};
	if (!view.judgments.done) return { waves: [{ cases: tuning, replays }] };
	const beside = judged.comparisons.filter(({ setup }) => !setup.wave);
	const besideCount = judgmentsCountOf(records, {
		...judged,
		comparisons: beside,
		drawnBefore: 0,
	});
	return {
		waves: [
			{
				cases: tuning,
				replays,
				// its waves all judged: what they asked is what came in, whatever a later --replays plans
				judgments: {
					done: view.judgments.done + besideCount.done,
					of: view.judgments.done + besideCount.of,
					timed: judgingTimedOf(records, judged.comparisons),
				},
			},
		],
		confirming,
	};
}
