// Of every case of an experiment, those a version was tried on and those it wasn't, with what the original has on each: the
// page's list and `show` count and say the same (runs-cases-waves#D28).
import type {
	CaseStand,
	OverviewVersion,
	PerCase,
	UntriedCase,
} from "@graph-bench/contracts";
import { aloneRowsOf, pairRowsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { casesSoFar, casesThere } from "./cases-listed";
import { originalIn, referenceOf } from "./experiment-state";
import { itselfOf } from "./original-alone";
import { originalReplaysOf } from "./original-replays";
import { isJudged, judgedAnewIn, workedOnBy } from "./standing-comparison";
import type { VersionVerdict } from "./verdict";
import { casesAskedOf, confirmingOn, pickedOf, wantedOf } from "./waves";
import { nextVersionOn } from "./work-folder";

/** Those with a run, in the list's order, whatever the version; one asked of it is tried, its replays in or not. */
export function untriedOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): UntriedCase[] {
	const { n, setup } = experiment;
	const original = originalIn(records, experiment);
	const tried = new Set([
		...casesAskedOf(setup, version),
		...confirmingOn(setup, version).keys(),
	]);
	const untried = casesSoFar(records, experiment).filter(
		(each) => !tried.has(each.case),
	);
	if (!untried.length || version === original) return untried;
	const ofOriginal = Map.groupBy(
		originalReplaysOf(records, n, original).filter(({ a }) => a),
		(each) => each.case,
	);
	return untried.map((each): UntriedCase => {
		const its = ofOriginal.get(each.case);
		return its
			? {
					...each,
					original: its.some(
						({ judgedIn }) =>
							judgedIn && isJudged(records, judgedIn.comparison),
					)
						? "judged"
						: "replayed",
				}
			: each;
	});
}

/** The cases of a comparison with an answer on every criterion, those of a replay left alone too. */
const casesAnswered = (
	records: Records,
	comparison: ComparisonRecord,
): string[] =>
	[
		...Map.groupBy(
			[...pairRowsOf(records, comparison), ...aloneRowsOf(records, comparison)],
			(row) => row.case,
		),
	].flatMap(([name, its]) =>
		its.every(({ readings }) => readings.every((each) => !each.pending))
			? [name]
			: [],
	);

/** The cases a version has replays in of, with how many, and those of them it was judged on. What was judged stays counted: on
 * an earlier rubric, or before a wave brought the case more replays, it is judged (runs-cases-waves#D4). `judgedAnew`, while
 * they are judged again, those that are by now. */
const replayedAndJudged = (
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): {
	replayed: ReadonlyMap<string, number>;
	judged: Set<string>;
	judgedAnew?: Set<string>;
} =>
	records.keptUntilChanged(
		`cases judged of exp:${experiment.n}/${version}`,
		() => {
			const against = referenceOf(records, experiment, version);
			const answered = workedOnBy(
				records,
				experiment,
				against,
				version,
			).flatMap((comparison) => casesAnswered(records, comparison));
			const anew = judgedAnewIn(records, experiment, against, version);
			return {
				replayed: new Map(
					[
						...Map.groupBy(
							// their names alone: a whole replay is read with all its calls, and this one again at every write of a try
							records.samples.headsNamed(
								records.experiments
									.held(experiment.n)
									.filter((each) => each.version === version)
									.map(({ sampleId }) => sampleId),
							),
							({ caseName }) => caseName,
						),
					].map(([name, its]) => [name, its.length]),
				),
				judged: new Set(answered),
				...(anew ? { judgedAnew: new Set(casesAnswered(records, anew)) } : {}),
			};
		},
		"experiments",
	);

/** The cases answered in every comparison like this one: the same two, on those worked on or on those that confirm. */
const judgedOn = (
	records: Records,
	{ n }: ExperimentRecord,
	{
		a,
		b,
		isConfirming,
	}: Pick<ComparisonRecord["setup"], "a" | "b" | "isConfirming">,
): ReadonlySet<string> =>
	records.keptUntilChanged(
		`cases judged of exp:${n}/${b} against ${a}${isConfirming ? ", confirming" : ""}`,
		() =>
			new Set(
				records.comparisons
					.of(n)
					.filter(
						({ setup }) =>
							setup.a === a &&
							setup.b === b &&
							setup.isConfirming === isConfirming,
					)
					.flatMap((comparison) => casesAnswered(records, comparison)),
			),
		"experiments",
	);

/** The cases that confirm a version, or, of the original, any: those a comparison was drawn on. */
const confirmedOn = (
	records: Records,
	{ n }: ExperimentRecord,
	version?: string,
): ComparisonRecord[] =>
	records.comparisons
		.of(n)
		.filter(
			({ setup }) =>
				setup.isConfirming &&
				!setup.selfCheck &&
				(version === undefined || setup.b === version),
		);

/** The cases the original has one replay of, which nothing of its own is judged against: judged as a version's beside it is. */
const judgedBesideVersions = (
	records: Records,
	{ n, setup }: ExperimentRecord,
	original: string,
): ReadonlySet<string> =>
	records.keptUntilChanged(
		`cases of the original judged beside versions of exp:${n}`,
		() =>
			new Set(
				setup.versions
					.filter((version) => version !== original)
					.flatMap((version) =>
						workedOnBy(records, { n, setup }, original, version),
					)
					.flatMap((comparison) => {
						const pairsOf = Map.groupBy(
							comparison.setup.pairs,
							(pair) => pair.case,
						);
						return casesAnswered(records, comparison).filter(
							(name) =>
								new Set(pairsOf.get(name)?.map(({ a }) => a)).size === 1,
						);
					}),
			),
		"experiments",
	);

/** A version judged on some of the experiment's cases alone: what is missing, told apart as
 * who asks for more does another thing for each (runs-cases-waves#D28). */
interface PartlyJudged {
	judged: number;
	of: number;
	/** To replay and judge. */
	untried: number;
	/** To judge alone. */
	unjudged: number;
}

/** How far short of every case a version's judging is. The original is its own reference: only its cases can lack. */
export function partlyJudged(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): PartlyJudged | undefined {
	const { setup } = experiment;
	if (!setup.rubric.criteria.length) return undefined;
	const of = casesSoFar(records, experiment).length;
	const untried = untriedOf(records, experiment, version).length;
	if (version === originalIn(records, experiment))
		return untried && itselfOf(records, experiment)
			? { judged: of - untried, of, untried, unjudged: 0 }
			: undefined;
	const { replayed, judged } = replayedAndJudged(records, experiment, version);
	if (!replayed.size) return undefined;
	const lacking = casesAskedOf(setup, version).filter(
		(name) => !judged.has(name),
	);
	const unjudged = lacking.filter((name) => replayed.has(name)).length;
	return untried || unjudged
		? { judged: of - untried - lacking.length, of, untried, unjudged }
		: undefined;
}

/** The replays asked of a version on a case. */
const askedOn = (
	{ setup }: ExperimentRecord,
	version: string,
): ((name: string) => number) => {
	const wanted = wantedOf(setup, version);
	const confirming = confirmingOn(setup, version);
	return (name) => wanted.get(name) ?? confirming.get(name) ?? 1;
};

/** How many replays of a version are in on every case, by its place among them, of those asked. */
export function replaysInOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): NonNullable<OverviewVersion["replaysIn"]> {
	const { replayed } = replayedAndJudged(records, experiment, version);
	const askedOf = askedOn(experiment, version);
	return casesSoFar(records, experiment).map(({ case: name }) => {
		const of = askedOf(name);
		return { in: Math.min(replayed.get(name) ?? 0, of), of };
	});
}

/** What is at work on a version: its line, and the cases it runs; `isConfirming`, on those that confirm it. */
type AtWork = Pick<OverviewVersion, "inRound" | "progress"> & {
	isConfirming?: boolean;
};

/** Where a case asked of a version stands, by what of it is in. */
const standWhileAsked = (
	replayed: ReadonlyMap<string, number>,
	askedOf: (name: string) => number,
	{ inRound = [], progress }: AtWork,
) => {
	/** Of a case the line at work runs: some of its replays are to come. */
	const isRunning = (name: string) => {
		const count = replayed.get(name) ?? 0;
		return !count || (progress?.doing !== "judging" && count < askedOf(name));
	};
	return (name: string): CaseStand => {
		if ((inRound.includes(name) || progress) && isRunning(name))
			return "in this wave";
		return replayed.has(name) ? "replayed" : "not judged";
	};
};

/** Where a version stands on every case in one comparison of it, by its place among them: each against has cases of its own,
 * and those of another one are none of its list. Those of the newest on the cases worked on are the version's own. */
export function caseStandsIn(
	records: Records,
	experiment: ExperimentRecord,
	{ setup }: ComparisonRecord,
	atWork: AtWork,
): CaseStand[] {
	const { b: version, isConfirming } = setup;
	const judged = judgedOn(records, experiment, setup);
	const { replayed } = replayedAndJudged(records, experiment, version);
	const isOn =
		Boolean(isConfirming) === Boolean(atWork.isConfirming) &&
		(isConfirming || setup.a === referenceOf(records, experiment, version));
	const standOf = standWhileAsked(
		replayed,
		askedOn(experiment, version),
		isOn ? atWork : {},
	);
	const its = new Set(
		isConfirming
			? confirmingOn(experiment.setup, version).keys()
			: setup.a === referenceOf(records, experiment, version)
				? casesAskedOf(experiment.setup, version)
				: setup.pairs.map((pair) => pair.case),
	);
	const untried = new Set(
		untriedOf(records, experiment, version).map((each) => each.case),
	);
	return casesSoFar(records, experiment).map(({ case: name }) => {
		if (judged.has(name)) return "judged";
		if (its.has(name)) return standOf(name);
		return untried.has(name) ? "not tried" : "in another comparison";
	});
}

/** Where a version stands on every case, by its place among them, its result read on those worked on; none while it has no
 * replay and no line runs it. */
export function caseStandsOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	atWork: AtWork = {},
): CaseStand[] | undefined {
	const { inRound = [], isConfirming } = atWork;
	const every = casesSoFar(records, experiment);
	const { replayed, judged, judgedAnew } = replayedAndJudged(
		records,
		experiment,
		version,
	);
	if (!every.length || !(replayed.size || inRound.length)) return undefined;
	const isOriginal = version === originalIn(records, experiment);
	const casesJudged =
		judgedAnew ??
		(isOriginal
			? judged.union(judgedBesideVersions(records, experiment, version))
			: judged);
	const untried = new Set(
		untriedOf(records, experiment, version).map((each) => each.case),
	);
	const confirming = confirmingOn(experiment.setup, version);
	const confirmed = confirmedOn(
		records,
		experiment,
		isOriginal ? undefined : version,
	);
	const inConfirmation = new Set(
		confirmed.flatMap(({ setup }) => setup.pairs.map((pair) => pair.case)),
	);
	// of the original, whose cases are all in one list: judged beside the version they confirm
	const isConfirmedOn = (name: string) =>
		confirmed.some(({ setup }) =>
			judgedOn(records, experiment, setup).has(name),
		);
	const askedOf = askedOn(experiment, version);
	// the original's cases are asked by a version's line, whichever it works on
	const isLineOn = (isOnConfirming: boolean) =>
		isOriginal || isOnConfirming === Boolean(isConfirming);
	const standOf = standWhileAsked(
		replayed,
		askedOf,
		isLineOn(false) ? atWork : {},
	);
	const standConfirming = standWhileAsked(
		replayed,
		askedOf,
		isLineOn(true) ? atWork : {},
	);
	return every.map((each): CaseStand => {
		// before its wave: judged, it stays so while the others of the wave go on, and while more replays of it come
		if (casesJudged.has(each.case)) return "judged";
		if (untried.has(each.case) && !inRound.includes(each.case))
			return "not tried";
		if (!confirming.has(each.case)) return standOf(each.case);
		if (isOriginal)
			return isConfirmedOn(each.case) ? "judged" : standConfirming(each.case);
		// until its judges are asked there is no comparison to read them in
		return inConfirmation.has(each.case)
			? "in another comparison"
			: standConfirming(each.case);
	});
}

/** What a case of it took so far; none before a replay of its own is in. */
export const perCaseOf = (
	records: Records,
	{ n, opened }: ExperimentRecord,
	version: string,
): PerCase | undefined =>
	records.keptUntilChanged(
		`per case of exp:${n}/${version}`,
		() => {
			const its = records.samples
				.headsNamed(
					records.experiments
						.held(n)
						.filter((each) => each.version === version)
						.map(({ sampleId }) => sampleId),
				)
				// one kept from another experiment took none of this one's time
				.filter(({ at }) => at >= opened)
				.map((each) => ({ ...each, to: Date.parse(each.at) }))
				.sort((one, other) => one.to - one.ms - (other.to - other.ms));
			if (!its.length) return undefined;
			let ms = 0;
			let until = 0;
			for (const { to, ms: took } of its) {
				ms += Math.max(0, to - Math.max(until, to - took));
				until = Math.max(until, to);
			}
			const cases = new Set(its.map(({ caseName }) => caseName)).size;
			const dollars = its.reduce((sum, { cost }) => sum + cost, 0) / cases;
			return { ms: ms / cases, ...(dollars ? { dollars } : {}) };
		},
		"experiments",
	);

/** Whether `finish` confirmed it: decided, whatever it was tried on. */
const isConfirmed = (
	records: Records,
	{ n }: ExperimentRecord,
	version: string,
): boolean =>
	records.decisions.of(n).findLast((each) => each.version === version)?.kind ===
	"confirmed";

/** `2 of 16 cases`. */
const judgedOf = ({ judged, of }: PartlyJudged) =>
	`${judged} of ${plural(of, "case")}`;

/** `, both picked`, `, 2 of them picked`: how many of those it was tried on were given by name; none, nothing said. */
function pickedAmong({ setup }: ExperimentRecord, version: string): string {
	const tried = casesAskedOf(setup, version).length;
	const picked = pickedOf(setup, version).length;
	if (!picked) return "";
	if (picked < tried) return `, ${picked} of them picked`;
	return tried === 1
		? ", picked"
		: tried === 2
			? ", both picked"
			: ", all picked";
}

/** Beside a result, in one line of many: `partial · 2 of 16 cases`; none once it is judged on all, or confirmed. */
export function partialMarkOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const partly = isConfirmed(records, experiment, version)
		? undefined
		: partlyJudged(records, experiment, version);
	return (
		partly && `partial · ${judgedOf(partly)}${pickedAmong(experiment, version)}`
	);
}

/**
 * `partial: 2 of 16 cases, both picked. 14 more ready: the original is judged on them`; none once it is judged on all. Whoever reads a result on some cases must be told that others are there.
 */
export function partialText(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const partly = partlyJudged(records, experiment, version);
	if (!partly) return undefined;
	const by = Map.groupBy(
		untriedOf(records, experiment, version),
		({ original }) => original ?? "none",
	);
	const [ready = 0, replayed = 0, untried = 0] = (
		["judged", "replayed", "none"] as const
	).map((has) => by.get(has)?.length);
	const lacks = [
		...(ready
			? [`${ready} more ready: the original is judged on ${itOrThem(ready)}`]
			: []),
		...(replayed ? [`${replayed} the original ran on, not judged`] : []),
		...(untried ? [`${untried} it has not run on`] : []),
		...(partly.unjudged ? [`${partly.unjudged} replayed, not judged`] : []),
	].join("; ");
	return `partial: ${judgedOf(partly)}${pickedAmong(experiment, version)}. ${lacks}`;
}

/** How many more cases a version tried on few is offered at first. */
const MORE_AT_FIRST = 6;

const itOrThem = (count: number) => (count === 1 ? "it" : "them");

/**
 * The line that tries a version on more: `MORE_AT_FIRST` more while it was asked fewer than that, then every one left; those
 * a line named by hand, by their names (runs-cases-waves#D29).
 */
export function restLineOf(
	context: Pick<VerbContext<Records>, "records" | "folder">,
	experiment: ExperimentRecord,
	version: string,
): string | undefined {
	const { records } = context;
	const untried = untriedOf(records, experiment, version);
	if (
		experiment.state === "ended" ||
		!untried.length ||
		isConfirmed(records, experiment, version)
	)
		return undefined;
	const { order } = casesThere(records, experiment, version);
	const drawn = new Set(order);
	const { setup } = experiment;
	const asked = casesAskedOf(setup, version).length;
	const more = asked + MORE_AT_FIRST;
	const against = setup.asked?.[version]?.against;
	return gbenchLine(
		"try",
		version,
		"--cases",
		untried.some((each) => drawn.has(each.case))
			? asked < MORE_AT_FIRST && order.length > more
				? String(more)
				: "all"
			: untried.map((each) => each.case).join(","),
		...(against ? ["--against", against] : []),
	);
}

/**
 * What follows a verdict, in order: tried on few, more cases first (runs-cases-waves#D29); then what to read of it, the
 * reasons behind each no, then the case it lost most on, before another is written; the rest where it gained; else the next
 * version, then the rest. An older version's rest comes last. A second line to read takes the place of the next version's
 * where `how` says it, as `try` does; `show`, which doesn't, has room for it.
 */
export function nextOfPartial(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	{ version, questions, lost }: VersionVerdict,
	{ isShown = false } = {},
): { lines: string[]; how?: string } {
	const built = nextVersionOn(context, version);
	const rest = restLineOf(context, experiment, version);
	const [most] = lost;
	const hasNo = questions.some((each) => each.hasNo);
	const reads = [
		...(hasNo ? [gbenchLine("show", version, "--no")] : []),
		...(most ? [gbenchLine("show", `${version}/${most.case}`)] : []),
	];
	const isNewest = experiment.setup.versions.at(-1) === version;
	const partly = partlyJudged(context.records, experiment, version);
	const isFew =
		isNewest && partly !== undefined && partly.judged < MORE_AT_FIRST;
	const isHowSaid = rest ? isNewest && !isFew : !most;
	const atLeast = most ? 1 : 0;
	const isInItsPlace =
		!isShown &&
		isHowSaid &&
		built.how.includes(built.line) &&
		reads.length > atLeast;
	const own = [
		...reads.slice(0, atLeast + Number(isShown ? hasNo : isInItsPlace)),
		...((most && !isHowSaid) || isInItsPlace ? [] : [built.line]),
	];
	const isRestFirst =
		isFew ||
		(isNewest && !most && questions.some(({ says }) => says === "better"));
	return {
		lines: !rest ? own : isRestFirst ? [rest, ...own] : [...own, rest],
		...(isHowSaid ? { how: built.how } : {}),
	};
}
