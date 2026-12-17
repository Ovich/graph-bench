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
	agreement,
	disagreementsOf,
	draw,
	labelledCount,
	needsRecalibration,
	skip,
	standingOf,
	verify,
} from "./calibration";

const KIND = "calibrate";
const SHOW_LINE = "gbench show '@exp'";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

const percent = (share: number) => `${Math.round(share * 100)} %`;
const kappaText = (kappa: number) => kappa.toFixed(2);

/** Whether the grader picked a side at least once: with ties alone, κ tells nothing. */
const hasGraderPick = ({ confusion }: CriterionAgreement): boolean =>
	Object.values(confusion).some(({ A, B }) => A + B > 0);

/**
 * One criterion's line, the same fields every time:
 * `clear  κ 0.38 (0.12–0.61) · 60 % · 71 % without ties · 30 pairs · not trusted`.
 */
export const agreementLine = (row: CriterionAgreement): string =>
	[
		hasGraderPick(row)
			? `${row.criterion}  κ ${kappaText(row.kappa)} (${kappaText(row.kappaCi[0])}–${kappaText(row.kappaCi[1])})`
			: `${row.criterion}  κ n/a: the grader gave no non-tie pick`,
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
			return refused(context, KIND, set.refused, [gbenchLine("calibrate")]);
		return answerOf(
			context,
			KIND,
			`${set.pairs.length} fresh baseline pairs drawn to verify ${verifying}: none was labelled before; ask the person to label them on the page`,
			[askLine(set)],
			EXIT.waitingOnHuman,
			{ set: { n: set.n, pairs: set.pairs.length, criteria: set.criteria } },
		);
	}
	const disagreeing = text(flags.disagreements);
	if (disagreeing !== undefined) {
		const set = standing.byCriterion.get(disagreeing);
		if (!set)
			return refused(
				context,
				KIND,
				`${disagreeing} has no finished labels under rubric ${rubric.n}`,
				[gbenchLine("calibrate")],
			);
		const pairs = disagreementsOf(context, set, disagreeing);
		const lines = pairs.map(({ pair, person, grader }) => {
			const record = context.records.comparisons
				.pairsOf(pair.comparison)
				.find((each) => each.n === pair.n);
			const shown = (label: "A" | "B") =>
				record?.[label === "A" ? pair.first : pair.first === "a" ? "b" : "a"]
					.text ?? "";
			return [
				`${record?.case ?? "?"} · person ${person} · grader ${grader}`,
				`  A: ${shown("A").replace(/\n/g, "\n     ")}`,
				`  B: ${shown("B").replace(/\n/g, "\n     ")}`,
			].join("\n");
		});
		return answerOf(
			context,
			KIND,
			[
				`${pairs.length} pairs labelled otherwise on ${disagreeing}: ask the person why in the chat, then propose a rubric fix`,
				...lines,
			].join("\n"),
			[
				gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
				gbenchLine("calibrate", "--verify", disagreeing),
			],
			EXIT.done,
			{ disagreements: pairs.length },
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
			return refused(context, KIND, set.refused, [
				gbenchLine("compare", "baseline", "baseline"),
			]);
		const split = set.pairs.filter(({ half }) => half === "split").length;
		return answerOf(
			context,
			KIND,
			`${due ? `calibration due again: ${due}. ` : ""}${set.pairs.length} baseline pairs drawn (${set.pairs.length - split} by lot, ${split} where the judges split), blind; ask the person to label them on the page, A / tie / B per criterion`,
			[askLine(set)],
			EXIT.waitingOnHuman,
			{ set: { n: set.n, pairs: set.pairs.length, criteria: set.criteria } },
		);
	}
	const rows = rubric.criteria.flatMap(({ name }) => {
		const set = standing.byCriterion.get(name);
		return set ? agreement(context, { ...set, criteria: [name] }) : [];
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
