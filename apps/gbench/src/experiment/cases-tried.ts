// Of every case of an experiment, those a version was tried on and those it wasn't, with what the original has on each: the
// page's list and `show` count and say the same (runs-cases-waves#D28).
import type { CaseStand, PerCase, UntriedCase } from "@graph-bench/contracts";
import { CONVERSATIONS_LEAST, pairRowsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { casesThere } from "./cases-picked";
import { casesSoFar } from "./conversations-there";
import { originalIn, referenceOf, samplesOf } from "./experiment-state";
import { itselfOf } from "./original-alone";
import { originalReplaysOf } from "./original-replays";
import { rubricsOf } from "./rubric-history";
import { isJudged, newestComparisonOf } from "./standing-comparison";
import { nextOfVerdict, type VersionVerdict } from "./verdict";
import { casesAskedOf, confirmingOn, pickedOf } from "./waves";
import { nextVersionOn } from "./work-folder";

/** In the order they came, whatever the version; one asked of it is tried, its replays in or not. */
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

/** The cases asked of a version whose replays are in, and those of them every question in force is answered on. */
const replayedAndJudged = (
	records: Records,
	experiment: ExperimentRecord,
	version: string,
): { replayed: Set<string>; judged: Set<string> } =>
	records.keptUntilChanged(
		`cases judged of exp:${experiment.n}/${version}`,
		() => {
			const newest = newestComparisonOf(
				records,
				experiment,
				referenceOf(records, experiment, version),
				version,
			);
			const isInForce =
				newest?.setup.rubric === rubricsOf(experiment.setup).length;
			const rows = newest && isInForce ? pairRowsOf(records, newest) : [];
			const byCase = Map.groupBy(rows, (row) => row.case);
			return {
				replayed: new Set(
					samplesOf(records, experiment.n, version).map(
						({ caseName }) => caseName,
					),
				),
				judged: new Set(
					[...byCase].flatMap(([name, its]) =>
						its.every(({ readings }) => readings.every((each) => !each.pending))
							? [name]
							: [],
					),
				),
			};
		},
		"experiments",
	);

/** A version judged on some of the experiment's cases alone, by the questions in force: what is missing, told apart as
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

/** Where a version stands on every case, by its place among them; none while it has no replay and no line runs it. */
export function caseStandsOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	inRound: readonly string[] = [],
): CaseStand[] | undefined {
	const every = casesSoFar(records, experiment);
	const isOriginal = version === originalIn(records, experiment);
	const { replayed, judged } = replayedAndJudged(records, experiment, version);
	if (!every.length || !(replayed.size || inRound.length)) return undefined;
	const untried = new Set(
		untriedOf(records, experiment, version).map((each) => each.case),
	);
	const confirming = confirmingOn(experiment.setup, version);
	const isItselfJudged =
		isOriginal && itselfOf(records, experiment) !== undefined;
	return every.map((each): CaseStand => {
		if (inRound.includes(each.case)) return "in this wave";
		if (untried.has(each.case)) return "not tried";
		return judged.has(each.case) ||
			confirming.has(each.case) ||
			(isItselfJudged && replayed.has(each.case))
			? "judged"
			: "not judged";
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

/** A first look, never a result (runs-cases-waves#D29). */
const isTooFew = ({ judged }: PartlyJudged) => judged < CONVERSATIONS_LEAST;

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
 * `partial: 2 of 16 cases, both picked. Too few to tell. 14 more ready: the original is judged on them`, from six cases the
 * count alone; none once it is judged on all. Whoever reads a result on some cases must be told that others are there.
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
	const [ready = 0, replayed = 0, recorded = 0] = (
		["judged", "replayed", "none"] as const
	).map((has) => by.get(has)?.length);
	const lacks = [
		...(ready
			? [`${ready} more ready: the original is judged on ${itOrThem(ready)}`]
			: []),
		...(replayed ? [`${replayed} the original ran on, not judged`] : []),
		...(recorded ? [`${recorded} just recorded`] : []),
		...(partly.unjudged ? [`${partly.unjudged} replayed, not judged`] : []),
	].join("; ");
	return `partial: ${judgedOf(partly)}${pickedAmong(experiment, version)}. ${isTooFew(partly) ? "Too few to tell. " : ""}${lacks}`;
}

const itOrThem = (count: number) => (count === 1 ? "it" : "them");

/**
 * The line that tries a version on more: a first wave of six while it was asked fewer, then every one left; those a line named
 * by hand, by their names (runs-cases-waves#D29).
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
	const { order } = casesThere(context, experiment, version);
	const drawn = new Set(order);
	const { setup } = experiment;
	const isFirstWave =
		casesAskedOf(setup, version).length < CONVERSATIONS_LEAST &&
		order.length > CONVERSATIONS_LEAST;
	const against = setup.asked?.[version]?.against;
	return gbenchLine(
		"try",
		version,
		"--cases",
		untried.some((each) => drawn.has(each.case))
			? isFirstWave
				? String(CONVERSATIONS_LEAST)
				: "all"
			: untried.map((each) => each.case).join(","),
		...(against ? ["--against", against] : []),
	);
}

/**
 * What follows a verdict on some of the cases, in order. Too few to tell: more cases. Then what it lost, to look into before
 * another is written; the rest where it gained; else the next version, then the rest. An older version's rest comes last.
 */
export function nextOfPartial(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	verdict: VersionVerdict,
): { lines: string[]; how?: string } {
	const { version, questions, lost } = verdict;
	const { line, how } = nextOfVerdict(context, verdict);
	const rest = restLineOf(context, experiment, version);
	if (!rest) return { lines: [line], ...(how ? { how } : {}) };
	if (experiment.setup.versions.at(-1) !== version)
		return { lines: [line, rest] };
	const partly = partlyJudged(context.records, experiment, version);
	if (partly && isTooFew(partly)) return { lines: [rest, line] };
	if (lost.length) {
		const built = nextVersionOn(context, version);
		return { lines: [line, built.line, rest], how: built.how };
	}
	const isClearGain = questions.some(({ says }) => says === "better");
	return {
		lines: isClearGain ? [rest, line] : [line, rest],
		...(how ? { how } : {}),
	};
}
