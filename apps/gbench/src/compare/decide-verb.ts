// `gbench decide <v> continue|keep|drop '<reason>'` (node-replay §3 experiment/: decide/keep, `gbench verdict` its old
// name): a decision on a version of the running experiment, resting on its comparison with the original. A keep rests on
// one its judges answered whole, stands only once `confirm` bears it out on the test set, and while it waits no other
// version is kept.
import {
	type CriterionVerdict,
	type DecisionKind,
	EXIT,
	keepsOf,
	missingWords,
	tooFewText,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import type { ComparisonRecord, Records } from "../records";
import { judgesOf } from "./calibration";
import {
	type ExperimentReads,
	type JudgedExperiment,
	missingLines,
} from "./compare-verb";
import { comparisonState, filesWaiting, judgesRead } from "./comparison-state";
import { isByJudge } from "./judge-files";
import { rubricInForce, rubricOf } from "./verdict-bar";

export const isAgainst = (each: CriterionVerdict) =>
	each.standing === "worse" || each.guardrail === "breached";

/**
 * The comparisons that read the same samples of the version as `of`, by the same rubric, whole or in part: a bad reading
 * stands, judged again or not. One no judge has answered is none yet.
 */
export function sameSamples(
	records: Records,
	{ setup }: ComparisonRecord,
): ComparisonRecord[] {
	const read = new Set(setup.pairs.map((pair) => pair.b));
	return records.comparisons.of(setup.experiment).filter((each) => {
		const other = each.setup;
		if (
			other.a !== setup.a ||
			other.b !== setup.b ||
			other.set !== setup.set ||
			rubricOf(other) !== rubricOf(setup) ||
			!other.pairs.some((pair) => read.has(pair.b))
		)
			return false;
		judgesRead(records, each);
		return (
			!other.files.length ||
			records.comparisons.judgements(each.n).some(isByJudge)
		);
	});
}

/** What they hold against it: `worse on tone (compare:1)`, `guardrail breached on facts (compare:2)`. */
export function againstOf(
	records: Records,
	comparisons: readonly ComparisonRecord[],
): string[] {
	const held = comparisons.flatMap((comparison) =>
		comparisonState(records, comparison)
			.verdicts.filter(isAgainst)
			.flatMap((each) => [
				...(each.standing === "worse" ? [`worse on ${each.reading}`] : []),
				...(each.guardrail === "breached"
					? [`guardrail breached on ${each.reading}`]
					: []),
			])
			.map((what) => ({ what, in: `compare:${comparison.n}` })),
	);
	return [...Map.groupBy(held, (each) => each.what)].map(
		([what, all]) => `${what} (${all.map((each) => each.in).join(", ")})`,
	);
}

/** What its versions lack of the cases: to send, or for the person to accept. */
export const shortOf = ({ n, setup }: ComparisonRecord): string[] =>
	(setup.missing ?? []).map(
		({ version, ...each }) =>
			`${missingWords(each)}${version === setup.b ? "" : ` for ${version}`} (compare:${n})`,
	);

const KINDS: readonly DecisionKind[] = ["continue", "keep", "drop"];

type Context = VerbContext<Records>;

const refusedDecide = (context: Context, why: string, next: string[]) =>
	refused(context, "decide", why, next);

/** The version every other is measured from: the pinned original. */
export const originalOf = (experiment: JudgedExperiment): string | undefined =>
	experiment.versions?.find((each) => each.original)?.name;

/** The newest comparison of the original and `version` on the tuning cases: what a decision on it rests on. */
export const restingComparison = (
	records: Records,
	experiment: JudgedExperiment,
	version: string,
	isWhole = false,
): ComparisonRecord | undefined =>
	records.comparisons
		.of(experiment.n)
		.findLast(
			({ setup }) =>
				setup.a === originalOf(experiment) &&
				setup.b === version &&
				!setup.set &&
				rubricOf(setup) === rubricInForce(experiment) &&
				(!isWhole || !notJudged(experiment, setup).length),
		);

/** The criteria of the rubric a comparison left out (`--targets`, `--checks-only`): none when it can carry a keep. */
export const notJudged = (
	{ rubric }: JudgedExperiment,
	{ criteria }: ComparisonRecord["setup"],
): string[] =>
	(rubric?.criteria ?? [])
		.filter(({ name }) => !criteria.some((each) => each.name === name))
		.map(({ name, guardrail }) => (guardrail ? `${name} (a guardrail)` : name));

/** Whether every judge of the comparison answered whole. */
export function isJudgedWhole(
	records: Records,
	comparison: ComparisonRecord,
): boolean {
	judgesRead(records, comparison);
	return !filesWaiting(comparisonState(records, comparison)).length;
}

/**
 * NEW-18: why no decision may rest on the comparison: its judges not all in, or a reason citing another comparison.
 * Every decision rests on the newest comparison judged whole, on its own grounds; undefined when it may.
 */
function whyNotDecided(
	records: Records,
	version: string,
	comparison: ComparisonRecord,
	reason: string,
): { why: string; next: string[] } | undefined {
	const compareAgain = [gbenchLine("compare", comparison.setup.a, version)];
	if (!isJudgedWhole(records, comparison))
		return {
			why: `compare:${comparison.n} still waits for its judges: a decision rests on a comparison judged whole; finish it first`,
			next: compareAgain,
		};
	const cited = [...reason.matchAll(/\bcompare:(\d+)/g)]
		.map((match) => Number(match[1]))
		.find((n) => n !== comparison.n);
	return cited === undefined
		? undefined
		: {
				why: `the reason cites compare:${cited}, but this decision rests on compare:${comparison.n}, the newest of the original and ${version}: give that comparison's grounds`,
				next: [gbenchLine("show", `compare:${comparison.n}`)],
			};
}

/** Why a keep is refused, and what to run instead; undefined when it may be kept. */
function whyNotKept(
	context: Context,
	experiment: JudgedExperiment,
	version: string,
	comparison: ComparisonRecord,
): { why: string; next: string[] } | undefined {
	const { a: original } = comparison.setup;
	const compareAgain = [gbenchLine("compare", original, version)];
	const half = sameSamples(context.records, comparison).find(
		(each) => !isJudgedWhole(context.records, each),
	);
	if (half)
		return {
			why: `compare:${half.n}, on the same samples, has answers of some judges only: finish it first`,
			next: compareAgain,
		};
	const { verdicts } = comparisonState(context.records, comparison);
	const unchecked = verdicts.filter((each) => each.guardrail === "not checked");
	if (unchecked.length)
		return {
			why: `compare:${comparison.n} could not check the guardrail ${unchecked.map((each) => each.reading).join(", ")} on any case: a keep rests on every guardrail read`,
			next: [gbenchLine("show", `compare:${comparison.n}`)],
		};
	const tooFew = verdicts.filter((each) => each.standing === "too few cases");
	if (tooFew.length)
		return {
			why: `compare:${comparison.n} has too few cases on ${tooFew.map((each) => `${each.reading}, ${tooFewText(each.cases, each.n, each.needed, each.countedBy)}`).join("; ")}`,
			next: [
				`gbench lab --from-runs <graph_id> --node <node> --tag ${experiment.cases?.tuning?.tag ?? "<tuning tag>"}`,
				...compareAgain,
			],
		};
	const waiting = keepsOf(context.records.decisions.of(experiment.n)).find(
		(each) => each.version !== version && each.state === "to confirm",
	);
	return waiting
		? {
				why: `${waiting.version}'s keep waits for its confirmation: no other version is kept before it is confirmed or withdrawn`,
				next: compareAgain,
			}
		: undefined;
}

/** The judges a keep rests on that the person's labels do not bear out, or never read: a fact, refusing nothing. */
function judgeLine(records: Records, comparison: ComparisonRecord): string {
	const { verdicts } = comparisonState(records, comparison);
	const better = verdicts.filter((each) => each.standing === "better");
	const restsOn = new Set(
		(better.length ? better : verdicts).map((each) => each.criterion),
	);
	const doubted = Object.entries(judgesOf(records, comparison)).filter(
		([name, judge]) => restsOn.has(name) && judge.standing !== "agrees",
	);
	return doubted.length
		? `\n  it rests on a judge the person's labels do not bear out: ${doubted
				.map(
					([name, { standing, same, of }]) =>
						`${name} ${standing === "unchecked" ? "not checked yet" : `agreed on ${same} of ${of} pairs`}`,
				)
				.join(", ")} (gbench calibrate)`
		: "";
}

export function decideVerbOf(
	experiments: ExperimentReads,
): VerbHandler<Records> {
	return async (context, request): Promise<VerbAnswer> => {
		const [version, kind, typed] = request.args;
		const reason =
			typed ??
			(typeof request.flags.why === "string" ? request.flags.why : undefined);
		const usage = ["gbench decide v2 keep '<what the comparison showed>'"];
		if (!version || !KINDS.includes(kind as DecisionKind) || !reason?.trim())
			return refusedDecide(
				context,
				"decide takes a version, continue|keep|drop and a reason",
				usage,
			);
		const experiment = experiments.judged(context.records);
		if (!experiment)
			return refusedDecide(context, "no experiment is running", [
				"gbench experiment --help",
			]);
		const original = originalOf(experiment);
		const names = (experiment.versions ?? []).map((each) => each.name);
		if (!names.includes(version) || version === original)
			return refusedDecide(
				context,
				`${version}: decide on a version of exp:${experiment.n} other than its original (${names.filter((each) => each !== original).join(", ") || "none"})`,
				usage,
			);
		const isKeep = kind === "keep";
		const newest = restingComparison(context.records, experiment, version);
		const comparison = restingComparison(
			context.records,
			experiment,
			version,
			isKeep,
		);
		if (newest && !comparison)
			return refusedDecide(
				context,
				`compare:${newest.n} did not judge ${notJudged(experiment, newest.setup).join(", ")}: a keep rests on a comparison of the whole rubric, every guardrail read`,
				[gbenchLine("compare", newest.setup.a, version, "--again")],
			);
		if (!comparison || !original)
			return refusedDecide(
				context,
				`no comparison of ${original ?? "the original"} and ${version} under the rubric in force to rest on: a decision rests on the judges, never on its author alone`,
				[gbenchLine("compare", original ?? "original", version, "--again")],
			);
		const notDecided = whyNotDecided(
			context.records,
			version,
			comparison,
			reason,
		);
		if (notDecided)
			return refusedDecide(context, notDecided.why, notDecided.next);
		const notKept =
			isKeep && whyNotKept(context, experiment, version, comparison);
		if (notKept) return refusedDecide(context, notKept.why, notKept.next);
		const against = isKeep
			? [
					...againstOf(
						context.records,
						sameSamples(context.records, comparison),
					),
					...shortOf(comparison),
				]
			: [];
		const words =
			typeof request.flags.ok === "string" ? request.flags.ok.trim() : "";
		if (against.length && !words)
			return refusedDecide(
				context,
				`${version}: ${against.join(", ")}: only the person keeps it, in their own words`,
				[
					...missingLines(context.records, comparison),
					...(comparison.setup.missing
						? [gbenchLine("compare", original, version, "--again")]
						: []),
					gbenchLine(
						"decide",
						version,
						"keep",
						reason.trim(),
						"--ok",
						"<their words>",
					),
				],
			);
		context.records.decisions.add(experiment.n, {
			version,
			kind: kind as DecisionKind,
			reason: reason.trim(),
			...(isKeep && words ? { words } : {}),
			comparison: comparison.n,
		});
		return answerOf(
			context,
			"decide",
			`${version}: ${kind} on compare:${comparison.n} · ${reason.trim()}${isKeep ? `\n  kept once confirmed: fresh samples on the ${experiment.cases?.test ? "test" : "tuning"} cases, compared blind${judgeLine(context.records, comparison)}` : ""}`,
			isKeep
				? [gbenchLine("confirm", version, "--dry")]
				: [gbenchLine("show", `exp:${experiment.n}`)],
			EXIT.done,
			{ decisions: context.records.decisions.of(experiment.n) },
		);
	};
}
