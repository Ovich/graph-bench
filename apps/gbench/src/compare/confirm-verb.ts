// `gbench confirm <v> [--n <k>] [--dry]` (node-replay §3 experiment/: a keep stands only once confirmed): fresh samples of
// the kept version and the original on the experiment's test cases, through the experiment's rounds (gated by its
// mandate, priced, `--dry` sends nothing), compared blind on the whole rubric. Run again while the judges
// answer; once they are in, what it found is recorded: confirmed, or not, with why. Labs never reach here (node-replay#D8).
import {
	type ConfirmationFound,
	type CriterionVerdict,
	casesText,
	EXIT,
	keepsOf,
	tooFewText,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import type { ComparisonRecord, Records } from "../records";
import { judgesOf } from "./calibration";
import {
	askedOf,
	comparisonFor,
	type ExperimentReads,
	type JudgedExperiment,
	moreCasesLine,
} from "./compare-verb";
import {
	comparisonLines,
	comparisonState,
	lookText,
	percentText,
	standingText,
} from "./comparison-state";
import {
	againstOf,
	isAgainst,
	isJudgedWhole,
	notJudged,
	originalOf,
	sameSamples,
	shortOf,
} from "./decide-verb";
import { rubricInForce, rubricOf, verdictBarOf } from "./verdict-bar";

/** Samples a case and version are confirmed on, unless `--n` says otherwise. */
const CONFIRM_SAMPLES = 3;

type Context = VerbContext<Records>;

/** The experiment's rounds, as experiment/ sends them (`resend --tag <t> --versions … --n <k> --missing`). */
export type RoundSend = (
	context: Context,
	request: VerbRequest,
) => Promise<VerbAnswer>;

const refusedConfirm = (context: Context, why: string, next: string[]) =>
	refused(context, "confirm", why, next);

/**
 * What the test samples found of the keep, on the criteria it rested on (those better in its comparison; all, when none
 * was): confirmed when one of them is better again, none worse or on too few cases, and every guardrail read, none
 * breached. Another criterion that got worse is said beside it.
 */
export function confirmationOf(
	kept: readonly CriterionVerdict[],
	fresh: readonly CriterionVerdict[],
	on = "the test set",
): { found: ConfirmationFound; why: string } {
	const better = kept.filter((each) => each.standing === "better");
	const restedOn = (better.length ? better : kept).map((each) => each.reading);
	const onFresh = fresh.filter((each) => restedOn.includes(each.reading));
	const breached = fresh.filter((each) => each.guardrail === "breached");
	const worse = onFresh.filter((each) => each.standing === "worse");
	const again = onFresh.filter((each) => each.standing === "better");
	const tooFew = onFresh.filter((each) => each.standing === "too few cases");
	const unchecked = fresh.filter((each) => each.guardrail === "not checked");
	const elsewhere = fresh.filter(
		(each) => each.standing === "worse" && !onFresh.includes(each),
	);
	const named = (verdicts: readonly CriterionVerdict[]) =>
		[...new Set(verdicts.map((each) => each.reading))].join(", ");
	if (breached.length)
		return {
			found: "not confirmed",
			why: `guardrail breached: ${named(breached)}`,
		};
	if (unchecked.length)
		return {
			found: "not confirmed",
			why: `guardrail not checked on ${on}: ${named(unchecked)}`,
		};
	if (worse.length)
		return {
			found: "not confirmed",
			why: `worse on ${on}: ${named(worse)}`,
		};
	if (tooFew.length)
		return {
			found: "not confirmed",
			why: `${on}: ${tooFew.map((each) => `${each.reading} ${standingText(each)}`).join(", ")}`,
		};
	return again.length
		? {
				found: "confirmed",
				why: `better again on ${on}: ${named(again)}${elsewhere.length ? `; worse: ${named(elsewhere)}` : ""}`,
			}
		: {
				found: "not confirmed",
				why: `no clear difference on ${on} on ${restedOn.join(", ")}`,
			};
}

const verdictsOf = (records: Records, comparison: ComparisonRecord) =>
	comparisonState(records, comparison).verdicts;

/** The node the keep's samples were replayed through, so the test samples are the same shape. */
const throughOf = (records: Records, comparison: ComparisonRecord) => {
	const [pair] = comparison.setup.pairs;
	return pair ? records.samples.get(pair.a)?.through : undefined;
};

const WORDS_OF_SET = {
	test: "the test set",
	fresh: "fresh samples of the tuning cases",
} as const;

/** How sure this confirmation must be, and how many cases that takes: `tooFew` when there are not as many. */
function neededFor(
	{ records }: Context,
	experiment: JudgedExperiment,
	{ setup }: ComparisonRecord,
	set: "test" | "fresh",
	tag: string,
): { text: string; tooFew?: string } {
	const tagged = Cases.tagged(records, tag);
	const bar = verdictBarOf(
		records,
		{
			...setup,
			experiment,
			set,
			samples: { a: [], b: [] },
			cases: tagged.map((each) => each.name),
		},
		0,
	);
	const { confidence, least } = bar;
	const { count, threads } = Cases.countedOf(tagged);
	const tooFew = tooFewText(count, threads, least ?? 0);
	return {
		text: `${lookText(bar) ?? "fresh samples of the tuning cases"}, ${percentText(confidence)} intervals: ${tag} has ${tooFew ?? `${casesText(count, threads)}, a verdict needs ${least}`}`,
		...(tooFew ? { tooFew } : {}),
	};
}

const keptDecision = (
	{ records }: Context,
	{ n }: JudgedExperiment,
	version: string,
) =>
	records.decisions
		.of(n)
		.findLast((each) => each.version === version && each.kind === "keep");

function keptComparison(
	context: Context,
	experiment: JudgedExperiment,
	version: string,
): ComparisonRecord | undefined {
	const keep = keptDecision(context, experiment, version);
	return keep?.comparison === undefined
		? undefined
		: context.records.comparisons.get(keep.comparison);
}

export function confirmVerbOf(
	experiments: ExperimentReads,
	sendRound: RoundSend,
): VerbHandler<Records> {
	return async (context, request) => {
		const [version] = request.args;
		const experiment = experiments.judged(context.records);
		if (!experiment || !version)
			return refusedConfirm(
				context,
				experiment
					? "confirm takes the kept version"
					: "no experiment is running",
				["gbench confirm v2 --dry"],
			);
		const keep = keepsOf(context.records.decisions.of(experiment.n)).find(
			(each) => each.version === version,
		);
		const kept = keptComparison(context, experiment, version);
		const original = originalOf(experiment);
		if (keep?.state !== "to confirm" || !kept || !original)
			return refusedConfirm(
				context,
				keep
					? `${version}'s keep is ${keep.state} already`
					: `${version} is not kept: confirm bears out a keep`,
				["gbench decide --help"],
			);
		const left = notJudged(experiment, kept.setup);
		if (left.length)
			return refusedConfirm(
				context,
				`${version}'s keep rests on compare:${kept.n}, which did not judge ${left.join(", ")}: judge the whole rubric, then keep it again`,
				[gbenchLine("compare", original, version, "--again")],
			);
		const now = rubricInForce(experiment);
		if (rubricOf(kept.setup) !== now)
			return refusedConfirm(
				context,
				`${version}'s keep rests on compare:${kept.n}, under rubric ${rubricOf(kept.setup)}: judge it under rubric ${now}, then keep it again`,
				[gbenchLine("compare", original, version, "--again")],
			);
		const keptAt = keptDecision(context, experiment, version);
		const since = sameSamples(context.records, kept).filter(
			(each) => !keptAt?.words || each.at > keptAt.at,
		);
		const against = againstOf(context.records, since);
		if (against.length)
			return refusedConfirm(
				context,
				`${version}: ${against.join(", ")}: the keep needs the person's own words first`,
				[
					gbenchLine(
						"decide",
						version,
						"keep",
						keptAt?.reason ?? "",
						"--ok",
						"<their words>",
					),
				],
			);
		// with no test cases, samples of the tuning ones that no comparison has read: they bear out less
		const set = experiment.cases?.test ? "test" : "fresh";
		const tag = (experiment.cases?.test ?? experiment.cases?.tuning)?.tag ?? "";
		const on = WORDS_OF_SET[set];
		// asked again it reads the one drawn, as on test cases; another is --again
		const held = context.records.comparisons
			.of(experiment.n)
			.findLast(
				({ setup }) =>
					setup.set === set && setup.b === version && rubricOf(setup) === now,
			);
		const drawn =
			set === "fresh" || (held && held.at > (keptAt?.at ?? ""))
				? held
				: undefined;
		// the person's words accept what could not be replayed: what is there is read, nothing more is sent
		const ok =
			typeof request.flags.ok === "string" ? request.flags.ok.trim() : "";
		// on --missing they set its failed samples aside, which are then sent again
		const isResent = request.flags.missing === true && ok !== "";
		const words = isResent ? "" : ok;
		if (
			(set === "fresh" || words) &&
			drawn &&
			!request.flags.again &&
			!isResent
		)
			return confirmationAnswer(
				context,
				experiment,
				version,
				kept,
				drawn,
				words,
			);
		const needed = neededFor(context, experiment, kept, set, tag);
		// the one drawn before is read as it was; another look takes as many as it needs
		if (needed.tooFew && (!held || request.flags.again === true))
			return refusedConfirm(
				context,
				`${version} cannot be confirmed on ${on}, ${needed.text}; nothing is sent`,
				[moreCasesLine(context.records, tag)],
			);
		const through = throughOf(context.records, kept);
		const round = await sendRound(context, {
			...request,
			verb: "resend",
			args: [],
			flags: {
				tag,
				versions: `${original},${version}`,
				n: String(request.flags.n ?? CONFIRM_SAMPLES),
				missing: true,
				...(isResent ? { ok } : {}),
				...(through ? { through } : {}),
				...(request.flags.dry === true ? { dry: true } : {}),
				...(request.flags.for !== undefined ? { for: request.flags.for } : {}),
				...(request.flags["unpriced-ok"] !== undefined
					? { "unpriced-ok": request.flags["unpriced-ok"] }
					: {}),
			},
		});
		const isShort = [EXIT.failed, EXIT.stillRunning].some(
			(exit) => exit === round.exit,
		);
		if (
			request.flags.dry === true ||
			(round.exit !== EXIT.done && !(isShort && words))
		)
			return {
				...round,
				kind: "confirm",
				text: `confirm ${version} on ${on} (${tag}), against ${original}:\n${round.text}\n${needed.text}`,
				next:
					request.flags.dry === true && round.exit === EXIT.done
						? [gbenchLine("confirm", version)]
						: [
								...round.next,
								...(isShort
									? [gbenchLine("confirm", version, "--ok", "<their words>")]
									: []),
							],
			};
		const asked = askedOf(
			context,
			{
				...request,
				verb: "compare",
				args: [original, version],
				flags: {},
			},
			experiments,
			set,
		);
		if ("exit" in asked) return asked;
		const found = comparisonFor(
			context,
			// what there is was accepted in the person's words: it is judged
			{ ...asked, isJudgedAnyway: true },
			set === "fresh" || request.flags.again === true || isResent,
		);
		if ("exit" in found) return found;
		return confirmationAnswer(
			context,
			experiment,
			version,
			kept,
			found.record,
			words,
			[`round on ${tag}: ${round.text.split("\n")[0]}`, ...found.said],
		);
	};
}

function confirmationAnswer(
	context: Context,
	experiment: JudgedExperiment,
	version: string,
	kept: ComparisonRecord,
	fresh: ComparisonRecord,
	/** The person's, accepting what is missing. */
	words: string,
	said: string[] = [],
): VerbAnswer {
	const { records } = context;
	const isWhole = isJudgedWhole(records, fresh);
	const on = WORDS_OF_SET[fresh.setup.set ?? "test"];
	const lines = comparisonLines(
		comparisonState(records, fresh),
		judgesOf(records, fresh),
	);
	if (!isWhole)
		return answerOf(
			context,
			"confirm",
			[
				...said,
				`confirm ${version}: compare:${fresh.n} on ${on} waits for its judges`,
				...lines,
			].join("\n"),
			[
				gbenchLine(
					"confirm",
					version,
					...(words ? ["--ok", "<the same words>"] : []),
				),
			],
			EXIT.done,
			{ comparison: fresh.n },
		);
	// a bad reading of the same samples stands, whatever a later judging says
	const earlier = sameSamples(records, fresh)
		.filter((each) => each.n !== fresh.n)
		.flatMap((each) => verdictsOf(records, each).filter(isAgainst));
	const { found, why } = confirmationOf(
		verdictsOf(records, kept),
		[...verdictsOf(records, fresh), ...earlier],
		on,
	);
	const decisions = records.decisions.of(experiment.n);
	// said once a keep: one dropped and made again is borne out again, by what its samples already showed
	const recorded = decisions
		.slice(
			decisions.findLastIndex(
				(each) => each.version === version && each.kind === "keep",
			),
		)
		.some((each) => each.comparison === fresh.n && each.kind === found);
	if (!recorded)
		records.decisions.add(experiment.n, {
			version,
			kind: found,
			reason: [why, ...shortOf(fresh)].join("; "),
			...(words ? { words } : {}),
			comparison: fresh.n,
		});
	return answerOf(
		context,
		"confirm",
		[
			...said,
			`${version}'s keep ${found} on compare:${fresh.n}: ${[why, ...shortOf(fresh)].join("; ")}`,
			...lines,
		].join("\n"),
		[gbenchLine("show", `exp:${experiment.n}`)],
		EXIT.done,
		{ found, why, comparison: fresh.n },
	);
}
