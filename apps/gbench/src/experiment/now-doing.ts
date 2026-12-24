// What goes on on an experiment at this moment (S40.2), one reading for whoever says it: the line at work, from the moment
// it is typed; else its judges, whom an ended line leaves at work; else its app being played. Told from what the bench holds
// in memory and its records, for the page alone: no command waits for it.
import type { NowDoing, OverviewExperiment } from "@graph-bench/contracts";
import { Compare } from "../compare";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { originalIn } from "./experiment-state";
import { Work } from "./work";

type Shown = Pick<OverviewExperiment, "versions" | "playing">;
type Unfinished = NonNullable<NowDoing["replays"]>[number];

/** How long after a judging agent last asked it is still there: it asks every half second, or is reading its next line. */
export const ASKED_LATELY_MS = 30_000;

const iso = (at: number): string => new Date(at).toISOString();

export function nowDoing(
	records: Records,
	experiment: ExperimentRecord,
	shown: Shown,
): NowDoing | undefined {
	if (experiment.ended) return undefined;
	/** A version by the name it is shown by. */
	const nameOf = (kept: string): string =>
		shown.versions[experiment.setup.versions.indexOf(kept)]?.name ?? kept;
	const began = Work.began(records);
	const line = began && {
		line: { typed: began.line, at: iso(began.at) },
	};
	const step = Work.step(records);
	const toJudge = Work.outNow(records).length
		? []
		: Compare.comparisonsToJudge(
				records,
				experiment.n,
				Work.judgedFor(records),
			);
	// every answer in, its line reads them still
	const judging =
		toJudge.length || step?.what !== "judging"
			? toJudge
			: (Work.judgedFor(records) ?? []).flatMap(
					(each) => records.comparisons.get(each) ?? [],
				);
	if (judging.length)
		return {
			...judgingNow(records, experiment, judging, nameOf),
			...line,
		};
	if (step && step.what !== "judging") {
		const at = shown.versions.findLast(
			({ progress }) => progress && progress.doing !== "judging",
		);
		const named = namedNow(records, experiment, nameOf);
		const on = step.what === "getting ready" ? named : (at?.name ?? named);
		return {
			what: step.what,
			...(on ? { on } : {}),
			since: iso(step.since),
			...(step.what !== "getting ready" && at?.progress
				? { done: at.progress.done, of: at.progress.of }
				: {}),
			...line,
			...(step.what === "getting ready"
				? {}
				: {
						replays: replaysOut(
							records,
							experiment,
							step.what === "replaying",
							nameOf,
						),
					}),
		};
	}
	const { since, until } = shown.playing ?? {};
	return since && !(until && Date.parse(until) <= Date.now())
		? { what: "playing", since, ...(until ? { until } : {}) }
		: undefined;
}

/** The versions its line names, the original beside another left out; none while it knows none. */
function namedNow(
	records: Records,
	experiment: ExperimentRecord,
	nameOf: (kept: string) => string,
): string {
	const original = originalIn(records, experiment);
	const named = Work.namedNow(records).filter((name) =>
		experiment.setup.versions.includes(name),
	);
	const others = named.filter((name) => name !== original);
	return (others.length ? others : named).map(nameOf).join(", ");
}

/** The replays judged of those these comparisons judge, and whether anybody asks for what is left. */
function judgingNow(
	records: Records,
	experiment: ExperimentRecord,
	asked: readonly ComparisonRecord[],
	nameOf: (kept: string) => string,
): NowDoing {
	const versions = asked.filter(({ setup }) => !setup.selfCheck);
	// beside one version the original's own judging is not counted; beside several it is, once, as their stage says
	const counted = versions.length === 1 ? versions : asked;
	const names = (versions.length ? versions : asked).map(({ setup }) =>
		nameOf(setup.b),
	);
	const replays = counted.flatMap((each) =>
		Compare.replaysJudged(records, each),
	);
	const left = new Set(
		replays.flatMap(({ sample, isJudged }) => (isJudged ? [] : [sample])),
	);
	return {
		...askedNow(records, asked),
		on: [...new Set(names)].join(", "),
		done: replays.filter(({ isJudged }) => isJudged).length,
		of: replays.length,
		replays: placesOf(records, experiment).flatMap(
			({ sampleId, version, caseName, replay }): Unfinished[] =>
				sampleId && left.has(sampleId)
					? [{ on: nameOf(version), case: caseName, replay, is: "to judge" }]
					: [],
		),
	};
}

/** Whether a judge reads a file now, or an agent asks for one; since when. */
function askedNow(
	records: Records,
	asked: readonly ComparisonRecord[],
): Pick<NowDoing, "what" | "since"> {
	const handed = Work.handed(records);
	const now = Date.now();
	const drawnAt = Math.max(...asked.map(({ at }) => Date.parse(at)));
	const waiting = asked.flatMap((each) => Compare.waitingFiles(records, each));
	const isAsked =
		!waiting.length ||
		Work.isJudgeInLoop(records, ASKED_LATELY_MS) ||
		waiting.some(({ path }) => Compare.isOut(path, handed, now));
	const lineAt = Work.began(records)?.at ?? 0;
	if (!isAsked)
		return {
			what: "waiting for a judge",
			since: iso(Math.max(drawnAt, Work.judgeAskedAt(records))),
		};
	// from the first file a judge was given, where that is later than the files were written, on this line
	const firstHanded = Math.min(
		...asked.flatMap((each) =>
			Compare.judgeFilesOf(records, each).flatMap(
				({ path }) => handed.get(path)?.at ?? [],
			),
		),
	);
	return {
		what: "judging",
		since: iso(
			Math.max(drawnAt, lineAt, Number.isFinite(firstHanded) ? firstHanded : 0),
		),
	};
}

/** Those out, and the one that goes next. */
function replaysOut(
	records: Records,
	experiment: ExperimentRecord,
	isNextSent: boolean,
	nameOf: (kept: string) => string,
): Unfinished[] {
	const out = Work.outNow(records).filter(({ n }) => n === experiment.n);
	const next = isNextSent ? Work.next(records) : undefined;
	const coming = [
		...out.map((each) => ({ ...each, is: "running" as const })),
		...(next?.n === experiment.n ? [{ ...next, is: "next" as const }] : []),
	];
	const isOf = new Map(
		coming.map(({ version, caseName, k, is }) => [
			placeKey({ version, caseName, k }),
			is,
		]),
	);
	return placesOf(records, experiment, coming).flatMap((each): Unfinished[] => {
		const is = isOf.get(placeKey(each));
		return is
			? [
					{
						on: nameOf(each.version),
						case: each.caseName,
						replay: each.replay,
						is,
					},
				]
			: [];
	});
}

interface Placed {
	version: string;
	caseName: string;
	k: number;
	sampleId?: string;
}

const placeKey = ({ version, caseName, k }: Placed): string =>
	[version, caseName, k].join("\n");

/** The experiment's replays and those `coming`, each with its place among its case's, as `v1/r3/2` names it. */
function placesOf(
	records: Records,
	{ n }: ExperimentRecord,
	coming: readonly Placed[] = [],
): (Placed & { replay: number })[] {
	const held: Placed[] = records.experiments.held(n);
	return [
		...Map.groupBy([...held, ...coming], ({ version, caseName }) =>
			[version, caseName].join("\n"),
		).values(),
	].flatMap((its) =>
		its
			.sort((one, other) => one.k - other.k)
			.map((each, at) => ({ ...each, replay: at + 1 })),
	);
}
