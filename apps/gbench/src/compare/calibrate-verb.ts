// `gbench calibrate` (criterion-verdicts#D4–D8): the agent's side of the person's calibration. It draws the pairs the
// person labels on the page, says how far they are, then per criterion how far its grader agrees; it reads the
// disagreements for the chat, verifies a fix on fresh pairs, and records a skip in the person's words.
import {
	type CalibrationSet,
	type CriterionAgreement,
	EXIT,
	type Rubric,
} from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import {
	agreementOf,
	carriedOf,
	disagreementRowsOf,
	draw,
	labelledCount,
	labelledUnder,
	needsRecalibration,
	skip,
	standingOf,
	verify,
} from "./calibration";
import { calibrateGolden } from "./golden-verb";

const KIND = "calibrate";
const SHOW_LINE = "gbench show '@exp'";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

const percent = (share: number) => `${Math.round(share * 100)} %`;
const kappaText = (kappa: number) => kappa.toFixed(2);

/**
 * One criterion's line, the same fields every time:
 * `clear  κ 0.38 (0.12–0.61) · 60 % · 71 % without ties · 30 pairs · not trusted`.
 */
export const agreementLine = (row: CriterionAgreement): string =>
	[
		row.kappaNa
			? `${row.criterion}  κ n/a: ${row.kappaNa}`
			: `${row.criterion}  κ ${kappaText(row.kappa)} (${kappaText(row.kappaCi[0])}–${kappaText(row.kappaCi[1])})`,
		percent(row.agreement),
		`${row.agreementNoTies === undefined ? "n/a" : percent(row.agreementNoTies)} without ties`,
		`${row.n} pairs`,
		row.trust,
	].join(" · ");

/** The ask the person reads in the chat: label the draw on the page. */
const askLine = (set: CalibrationSet) =>
	gbenchLine(
		"human",
		set.kind === "verify"
			? `Label ${set.pairs.length} pairs on ${set.criteria.join(", ")} on the Calibration page, about ${Math.ceil(set.pairs.length / 4)} minutes`
			: `Label ${set.pairs.length} pairs on the Calibration page, about ${Math.ceil(set.pairs.length / 3)} minutes`,
	);

/** The page's view of a criterion's disagreements, on a phone too; none outside an instance. */
export const disagreementsLinkOf = (
	pageUrl: string | undefined,
	experiment: number,
	criterion: string,
): string | undefined =>
	pageUrl &&
	`${pageUrl}#exp:${experiment}/calibration/disagreements/${encodeURIComponent(criterion)}`;

export const calibrateVerb: VerbHandler<Records> = async (context, request) => {
	const experiment = context.records.experiments.current();
	const named = request.args.find((each) => /^exp:\d+$/.test(each));
	if (named && named !== `exp:${experiment?.id}`)
		return refused(
			context,
			KIND,
			experiment
				? `calibration labels the running experiment's baseline: ${named} is not running, exp:${experiment.id} is`
				: `calibration labels the running experiment's baseline: ${named} is not running, and none is`,
			experiment
				? [gbenchLine("calibrate", `exp:${experiment.id}`)]
				: [SHOW_LINE],
		);
	const disagreeing = text(request.flags.disagreements);
	if (disagreeing !== undefined) {
		// a read of the labels: any experiment, ended too, as the person asks about it in the chat
		const read = named
			? context.records.experiments.get(Number(named.replace("exp:", "")))
			: experiment;
		const readRubric = read ? Experiment.rubrics(read).at(-1) : undefined;
		if (!read || !readRubric)
			return refused(
				context,
				KIND,
				`no experiment with a judged rubric to read: ${named ?? "none is running"}`,
				[SHOW_LINE],
			);
		const asked = text(request.flags.rubric);
		const under = asked === undefined ? undefined : Number(asked);
		const set =
			under === undefined
				? carriedOf(context, read, readRubric, disagreeing)
				: labelledUnder(context, read, disagreeing, under);
		if (!set) {
			const older = standingOf(context, read).byCriterion.get(disagreeing);
			return refused(
				context,
				KIND,
				under !== undefined
					? `${disagreeing} has no finished labels under rubric ${under}`
					: older
						? `${disagreeing} is due a new calibration under rubric ${readRubric.n}; its last labels were on rubric ${older.basis.rubric}`
						: `${disagreeing} has no finished labels under rubric ${readRubric.n}`,
				older && under === undefined
					? [
							gbenchLine(
								"calibrate",
								"--disagreements",
								disagreeing,
								"--rubric",
								String(older.basis.rubric),
							),
						]
					: [gbenchLine("calibrate", `exp:${read.id}`)],
			);
		}
		const pairs = disagreementRowsOf(context, set, disagreeing);
		const from =
			set.basis.rubric !== readRubric.n
				? ` (calibrated on rubric ${set.basis.rubric})`
				: "";
		const indented = (text: string) => text.replace(/\n/g, "\n     ");
		const lines = pairs.map(({ case: of, person, grader, replies, why }) =>
			[
				`${of} · person ${person} · grader ${grader}`,
				`  A: ${indented(replies[0].text)}`,
				`  B: ${indented(replies[1].text)}`,
				...(why ? [`  grader ${grader}: ${indented(why)}`] : []),
			].join("\n"),
		);
		const link = disagreementsLinkOf(context.pageUrl, read.id, disagreeing);
		return answerOf(
			context,
			KIND,
			[
				`${pairs.length} pairs labelled otherwise on ${disagreeing}${from}: ask the person why in the chat, then propose a rubric fix`,
				...(link ? [`the person sees them side by side: ${link}`] : []),
				...lines,
			].join("\n"),
			// a fix first: the criterion is due, and verified, only once its words change
			set.basis.rubric === readRubric.n &&
				carriedOf(context, read, readRubric, disagreeing)
				? [gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>")]
				: [
						gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
						gbenchLine("calibrate", "--verify", disagreeing),
					],
			EXIT.done,
			{ disagreements: pairs.length, ...(link ? { link } : {}) },
		);
	}
	const rubric: Rubric | undefined = experiment
		? Experiment.rubrics(experiment).at(-1)
		: undefined;
	if (experiment?.state !== "agreed" || !rubric)
		return refused(
			context,
			KIND,
			"no running experiment with a judged rubric to calibrate",
			[SHOW_LINE],
		);
	const { flags } = request;
	if (flags.golden !== undefined)
		return calibrateGolden(
			context,
			experiment,
			rubric,
			text(flags.golden) ??
				request.args.find((each) => !/^exp:\d+$/.test(each)),
			text(flags.misses),
		);
	const judgeModel = text(flags["judge-model"]);
	const skipWords = text(flags.skip);
	if (skipWords !== undefined) {
		const closing = standingOf(context, experiment).open;
		const skipped = skip(context, rubric, skipWords);
		if ("refused" in skipped)
			return refused(context, KIND, skipped.refused, [
				"gbench calibrate --skip '<their words>'",
			]);
		return answerOf(
			context,
			KIND,
			`rubric ${rubric.n}: not calibrated, skipped in their words: “${skipped.words}”${closing ? `; the draw being labelled (${labelledCount(closing)} of ${closing.pairs.length}) is closed` : ""}`,
			[SHOW_LINE],
			EXIT.done,
			{ skipped: { words: skipped.words, at: skipped.at } },
		);
	}
	const check = Experiment.selfCheck(context, experiment);
	if (!check?.passed)
		return refused(
			context,
			KIND,
			`the self-check of rubric ${rubric.n} has not held yet: calibration labels its baseline pairs`,
			[gbenchLine("compare", "baseline", "baseline")],
		);
	const standing = standingOf(context, experiment);
	const verifying = text(flags.verify);
	if (verifying !== undefined) {
		if (standing.open)
			return refused(context, KIND, "a draw is still being labelled", [
				gbenchLine("calibrate"),
			]);
		const set = verify(context, rubric, verifying);
		if ("refused" in set)
			return refused(
				context,
				KIND,
				set.refused,
				set.next ?? [gbenchLine("calibrate")],
			);
		return answerOf(
			context,
			KIND,
			`${set.pairs.length} fresh baseline pairs drawn to verify ${verifying}: none was labelled before; ask the person to label them on the page`,
			[askLine(set)],
			EXIT.waitingOnHuman,
			{ set: { n: set.n, pairs: set.pairs.length, criteria: set.criteria } },
		);
	}
	if (standing.open && judgeModel !== undefined)
		return refused(
			context,
			KIND,
			`a draw is being labelled (${labelledCount(standing.open)} of ${standing.open.pairs.length}): the judge model ${judgeModel} is taken at the next draw, once this one is labelled or skipped`,
			[gbenchLine("calibrate"), "gbench calibrate --skip '<their words>'"],
		);
	if (standing.open) {
		const count = labelledCount(standing.open);
		return answerOf(
			context,
			KIND,
			`${count} of ${standing.open.pairs.length} labelled on the Calibration page: tell them nothing of the judges meanwhile`,
			[askLine(standing.open)],
			EXIT.waitingOnHuman,
			{ labelled: { count, of: standing.open.pairs.length } },
		);
	}
	const due = needsRecalibration(context, rubric, judgeModel);
	if (standing.byCriterion.size === 0 || due) {
		const set = draw(context, rubric, judgeModel);
		if ("refused" in set)
			return refused(
				context,
				KIND,
				set.refused,
				set.next ?? [gbenchLine("compare", "baseline", "baseline")],
			);
		const split = set.pairs.filter(({ half }) => half === "split").length;
		return answerOf(
			context,
			KIND,
			`${due ? `calibration due again: ${due}. ` : ""}${set.pairs.length} baseline pairs drawn (${set.pairs.length - split} by lot, ${split} where the judges split), blind; ask the person to label them on the page, A / tie / B on ${set.criteria.length === rubric.criteria.length ? "each criterion" : `${set.criteria.join(", ")} (the others are calibrated already)`}`,
			[askLine(set)],
			EXIT.waitingOnHuman,
			{ set: { n: set.n, pairs: set.pairs.length, criteria: set.criteria } },
		);
	}
	const rows = rubric.criteria.flatMap(({ name }) => {
		const found = agreementOf(context, experiment, rubric, name);
		return found ? [found] : [];
	});
	const untrusted = rows.filter(({ trust }) => trust === "not trusted");
	return answerOf(
		context,
		KIND,
		[
			`rubric ${rubric.n} calibrated by the person: ${untrusted.length ? `${untrusted.length} not trusted (κ under 0.6)` : "every grader trusted"}`,
			...rows.map(agreementLine),
		].join("\n"),
		untrusted.length
			? untrusted.map(({ criterion }) =>
					gbenchLine("calibrate", "--disagreements", criterion),
				)
			: [SHOW_LINE],
		EXIT.done,
		{ agreement: rows },
	);
};
