// Where a version stands in its round, from its records: its replays, then its judges, then the same on what confirms it;
// each count with its times and the stages it went through (T149). The overview words and times them.

import { isDeepStrictEqual } from "node:util";
import type {
	OverviewVersion,
	SumLine,
	VersionProgress,
} from "@graph-bench/contracts";
import { CompareReading } from "../../compare/reading";
import type {
	ComparisonRecord,
	ExperimentRecord,
	RecordsReader,
} from "../../records/reader";
import { originalIn } from "./experiment-state";
import { heldReplays } from "./held-replays";

import { judgingTimedOf, replaysTimedOf, type StageTimed } from "./stage-times";
import { addedByWave, confirmingOn, wantedOf } from "./waves";
import { WorkNow } from "./work-now";

/**
 * How far a version is, in a stage: its replays, then its judges, then the same on what confirms it; with its times, and
 * the stages it went through to get there (T149).
 */
export type Standing = VersionProgress & {
	/** Of its judging: how the replays judged lead to the judgments in. */
	sum?: SumLine[];
	/** Of its judging: the answers it asked for itself. */
	judgments?: { done: number; of: number };
	at: 1 | 2 | 3 | 4;
	timed: StageTimed;
	track: Standing[];
};

export const isLeft = ({ done, of }: Pick<VersionProgress, "done" | "of">) =>
	done < of;

/** Those of the same two that asked judges what this one counts, itself among them: a wave each, on a question it asks
 * still; what confirms a version is one alone. */
const askedByWave = (
	records: RecordsReader,
	{ n, setup }: ComparisonRecord,
): ComparisonRecord[] => {
	const asked = records.comparisons
		.of(setup.experiment)
		.filter(
			(each) =>
				each.n <= n &&
				each.setup.a === setup.a &&
				each.setup.b === setup.b &&
				each.setup.isConfirming === setup.isConfirming &&
				each.setup.files.some(({ reused }) => !reused) &&
				each.setup.criteria.some((one) =>
					setup.criteria.some((other) => isDeepStrictEqual(one, other)),
				),
		);
	return setup.isConfirming ? asked.slice(-1) : asked;
};

/** The judging of these waves, from the first one's judge files; the pace of what is left, from the last one's. */
const wavesTimedOf = (
	records: RecordsReader,
	asked: readonly ComparisonRecord[],
): StageTimed => {
	const timed = judgingTimedOf(records, asked);
	const last = judgingTimedOf(records, asked.slice(-1));
	return asked.length > 1 &&
		timed.startedAt !== undefined &&
		last.startedAt !== undefined
		? { ...timed, stageFrom: timed.startedAt, startedAt: last.startedAt }
		: timed;
};

const keptTimedOf = (
	comparisons: readonly ComparisonRecord[],
	reused: number,
): Standing["timed"] => {
	const drawnAt = comparisons.map(({ at }) => Date.parse(at));
	return { startedAt: Math.min(...drawnAt), doneAt: drawnAt, reused };
};

/** The replays judged in these comparisons, one count: a version's newest holds what every wave before it was judged on. */
export function judgingIn(
	records: RecordsReader,
	comparisons: readonly ComparisonRecord[],
): Standing {
	const replays = comparisons.flatMap((each) =>
		CompareReading.replaysJudged(records, each),
	);
	const answers = comparisons.map((each) =>
		CompareReading.judgmentsIn(records, each),
	);
	const asked = answers.reduce((sum, { of }) => sum + of, 0);
	const sum = comparisons.flatMap(
		(each) => CompareReading.judgingSumOf(records, each) ?? [],
	);
	const timedBy = comparisons.flatMap((each) => askedByWave(records, each));
	return {
		at: 3,
		doing: "judging",
		done: replays.filter(({ isJudged }) => isJudged).length,
		of: replays.length,
		timed: {
			...(timedBy.length || !asked
				? wavesTimedOf(records, timedBy)
				: // V1-20: with nothing asked of a judge, those kept from before are its judging, in as it was drawn
					keptTimedOf(comparisons, replays.length)),
			answersToGo: asked - answers.reduce((all, { done }) => all + done, 0),
		},
		...(sum.length ? { sum } : {}),
		judgments: {
			done: answers.reduce((all, { asked: its }) => all + its.done, 0),
			of: answers.reduce((all, { asked: its }) => all + its.of, 0),
		},
		track: [],
	};
}

/** A version's replays on a set of cases, each with how many are asked: how many are in, and when. */
export function replaysStandingOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
	wanted: ReadonlyMap<string, number>,
	at: Standing["at"],
	doing: VersionProgress["doing"] = "replaying",
): Standing {
	// no more a case than are asked: a look at one may have left others
	const held = [
		...Map.groupBy(
			heldReplays(records, experiment).filter(
				(each) => each.version === version && wanted.has(each.caseName),
			),
			({ caseName }) => caseName,
		),
	].flatMap(([name, its]) => its.slice(0, wanted.get(name)));
	return {
		at,
		doing,
		done: held.length,
		of: [...wanted.values()].reduce((sum, replays) => sum + replays, 0),
		timed: replaysTimedOf(records, experiment, held),
		track: [],
	};
}

/** By stage, how much of each wave is in, once a version has several: the original on its cases, its own, its judges.
 * The original's own replays are the first stage; judged two by two, a pair is of the wave its second replay came in. */
export function byWaveOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
	original: string | undefined,
	judgedIn: ComparisonRecord | undefined,
): Partial<Record<Standing["at"], { done: number; of: number }[]>> {
	const waves = addedByWave(experiment.setup, version);
	if (waves.length < 2) return {};
	const isOriginal = version === originalIn(records, experiment);
	const placeOf = new Map<string, number>(
		waves.flatMap((added, wave) =>
			added.flatMap(({ case: name, from, to }) =>
				Array.from(
					{ length: to - from },
					(_, at) => [`${name}\n${from + at}`, wave] as const,
				),
			),
		),
	);
	const counted = (places: readonly string[], of: readonly string[]) =>
		waves.map((_, wave) => ({
			done: places.filter((each) => placeOf.get(each) === wave).length,
			of: of.filter((each) => placeOf.get(each) === wave).length,
		}));
	const replaysIn = (side: string) =>
		counted(
			[
				...Map.groupBy(
					heldReplays(records, experiment).filter(
						(each) => each.version === side,
					),
					({ caseName }) => caseName,
				),
			].flatMap(([name, its]) => its.map((_, at) => `${name}\n${at}`)),
			[...placeOf.keys()],
		);
	const judged = () => {
		if (!judgedIn) return waves.map(() => ({ done: 0, of: 0 }));
		const { setup } = judgedIn;
		const seen = new Map<string, number>();
		const placeOfPair = new Map<string, string>();
		for (const { id, case: name } of setup.pairs) {
			const at = seen.get(name) ?? 0;
			seen.set(name, at + 1);
			placeOfPair.set(id, `${name}\n${isOriginal ? 2 * at + 1 : at}`);
		}
		for (const { case: name, sample } of setup.alone ?? [])
			placeOfPair.set(sample, `${name}\n${2 * (seen.get(name) ?? 0)}`);
		const replays = CompareReading.replaysJudged(records, judgedIn).map(
			({ pair, isJudged }) => ({
				place: placeOfPair.get(pair) ?? "",
				isJudged,
			}),
		);
		return counted(
			replays.filter(({ isJudged }) => isJudged).map(({ place }) => place),
			replays.map(({ place }) => place),
		);
	};
	if (isOriginal) return { 1: replaysIn(version), 3: judged() };
	return {
		...(original ? { 1: replaysIn(original) } : {}),
		2: replaysIn(version),
		3: judged(),
	};
}

/**
 * Where a version stands: how far the line under way is on it, else what its records hold (`isNamed` undefined: no line
 * under way; false: one under way on another, W-16: it stands as when none runs). Its replays, then its judges, then the
 * same on what confirms it.
 */
export function standingOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
	{
		name: version,
		original: isOriginal,
	}: Pick<OverviewVersion, "name" | "original">,
	{
		judgedIn,
		confirmedIn,
	}: {
		/** Its newest on the cases worked on, against what it is judged against; the original's, against itself. */
		judgedIn?: ComparisonRecord | undefined;
		/** Its newest on those that confirm it. */
		confirmedIn?: ComparisonRecord | undefined;
	},
	isNamed: boolean | undefined,
): Standing | undefined {
	const { setup } = experiment;
	const isWaiting = WorkNow.doing(records).includes(RATE_LIMIT_WAITING);
	const replaysIn = (
		wanted: ReadonlyMap<string, number>,
		at: Standing["at"],
	): Standing =>
		replaysStandingOf(
			records,
			experiment,
			version,
			wanted,
			at,
			isWaiting && isNamed ? "waiting on the rate limit" : "replaying",
		);
	const wanted = wantedOf(setup, version);
	if (!wanted.size) return undefined;
	const worked = replaysIn(wanted, isOriginal ? 1 : 2);
	// all in, they stand until its judges are asked
	if (isLeft(worked) || (!judgedIn && !confirmedIn)) return worked;
	const before = isNamed ? WorkNow.before(records) : 0;
	const judging = {
		...judgingIn(records, judgedIn ? [judgedIn] : []),
		track: [worked],
	};
	// W-5: until its judges are asked, it stands at its replays
	const isAsked = (judgedIn?.n ?? 0) > before || isLeft(judging);
	const isConfirmingNow = isNamed === true && WorkNow.isConfirming(records);
	if (isLeft(judging) || isOriginal || (isNamed && !isConfirmingNow))
		return isAsked ? judging : worked;
	// what confirms it is one stage (V1-19): its replays, then its judges, those before it as they stood
	const replayed = replaysIn(confirmingOn(setup, version), 4);
	if (!(isConfirmingNow ? replayed.of : replayed.done))
		return isAsked ? judging : worked;
	const track = [worked, { ...judging, track: [] }];
	const confirming = judgingIn(records, confirmedIn ? [confirmedIn] : []);
	return isLeft(replayed) || (confirmedIn?.n ?? 0) <= before
		? { ...replayed, track }
		: {
				...confirming,
				at: 4,
				timed: {
					...confirming.timed,
					...(replayed.timed.startedAt === undefined
						? {}
						: { stageFrom: replayed.timed.startedAt }),
				},
				track,
			};
}

/** What the line under way says while replays wait out a limit: `show`, `judge` and the page read it. */
export const RATE_LIMIT_WAITING = "waiting on the model's rate limit";
