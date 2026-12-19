// `gbench calibrate` (node-replay#D14, the tag's criterion-verdicts#D4–D8): the agent's side of the person's calibration.
// It draws the pairs the person labels on the page, says how far they are, then per criterion how far its grader agrees;
// `--disagreements` reads the pairs labelled otherwise for the chat, `--verify` draws 20 fresh pairs after a rubric fix,
// `--skip` keeps the person's words when they choose not to calibrate, `--judge-model` names the judges' model: a new one,
// or a new judge brief, makes every criterion due again.

import {
	CALIBRATION_PAIRS,
	CALIBRATION_TRUSTED_FROM,
	type CriterionAgreement,
	EXIT,
	VERIFY_PAIRS,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { addVersionLines, gbenchLine } from "../lib/command-lines";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import type { CalibrationSetRecord, Records } from "../records";
import {
	agreementsOf,
	type CalibratedExperiment,
	carriedOf,
	disagreementsOn,
	draw,
	dueCriteria,
	dueWhy,
	labelledCount,
	openDrawOf,
	outdatedDraw,
	skip,
	verify,
} from "./calibration";
import { goldenCheckOf } from "./golden";

/** What calibrate reads of experiment/: the open experiment, and any by its number. */
export interface CalibrationReads {
	judged: (records: Records) => CalibratedExperiment | undefined;
	numbered: (records: Records, n: number) => CalibratedExperiment | undefined;
}

type Context = VerbContext<Records>;

const KIND = "calibrate";
const SHOW_LINE = "gbench show '@exp'";

/** Once calibrated or skipped: the next version while the original is alone, else where the experiment stands. */
const afterLines = ({ versions, cases }: CalibratedExperiment): string[] =>
	versions?.length === 1 ? addVersionLines(cases?.tuning?.tag) : [SHOW_LINE];

const textFlag = (value: string | boolean | undefined) =>
	typeof value === "string" && value ? value : undefined;

const percent = (share: number) => `${Math.round(share * 100)} %`;
const kappaText = (kappa: number) => kappa.toFixed(2);

/** One criterion's line: `tone  κ 0.38 (0.12–0.61) · 60 % · 71 % without ties · 30 pairs · not trusted`. */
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

/** The page's labelling screen of an experiment; none outside an instance. */
export const calibrationLinkOf = (
	pageUrl: string | undefined,
	experiment: number,
	criterion?: string,
): string | undefined =>
	pageUrl &&
	`${pageUrl}#exp:${experiment}/calibration${criterion ? `/disagreements/${encodeURIComponent(criterion)}` : ""}`;

/** The ask the person reads in the chat: label the draw on the page. */
const askLine = (set: CalibrationSetRecord) =>
	gbenchLine(
		"human",
		`Label ${set.pairs.length} pairs on ${set.criteria.join(", ")}, one criterion per pass, on the Calibration screen, about ${Math.ceil((set.pairs.length * set.criteria.length) / 4)} minutes`,
	);

const drawnAnswer = (
	context: Context,
	set: CalibrationSetRecord,
	said: string,
): VerbAnswer => {
	const link = calibrationLinkOf(context.pageUrl, set.experiment);
	return answerOf(
		context,
		KIND,
		[said, ...(link ? [`the person labels them at ${link}`] : [])].join("\n"),
		[askLine(set)],
		EXIT.waitingOnHuman,
		{
			set: { n: set.n, pairs: set.pairs.length, criteria: set.criteria },
			...(link ? { link } : {}),
		},
	);
};

/** `--disagreements <criterion> [exp:<n>]`: any experiment, ended too, as the person asks about it in the chat. */
function disagreementsAnswer(
	context: Context,
	experiment: CalibratedExperiment,
	criterion: string,
): VerbAnswer {
	const set = carriedOf(context.records, experiment, criterion);
	if (!set)
		return refused(
			context,
			KIND,
			`${criterion} has no finished labels under its words now in exp:${experiment.n}`,
			[gbenchLine("calibrate")],
		);
	const pairs = disagreementsOn(set, criterion);
	const indented = (text: string) => text.replace(/\n/g, "\n     ");
	const link = calibrationLinkOf(context.pageUrl, experiment.n, criterion);
	return answerOf(
		context,
		KIND,
		[
			`${pairs.length} pairs labelled otherwise on ${criterion}: ask the person why in the chat, then propose a rubric fix`,
			...(link ? [`the person sees them side by side: ${link}`] : []),
			...pairs.map(({ case: of, person, grader, outputs, why }) =>
				[
					`${of} · person ${person} · grader ${grader}`,
					`  A: ${indented(outputs[0])}`,
					`  B: ${indented(outputs[1])}`,
					...(why ? [`  grader: ${indented(why)}`] : []),
				].join("\n"),
			),
		].join("\n"),
		[
			gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
			gbenchLine("calibrate", "--verify", criterion),
		],
		EXIT.done,
		{ disagreements: pairs, ...(link ? { link } : {}) },
	);
}

function standingAnswer(
	context: Context,
	experiment: CalibratedExperiment,
): VerbAnswer {
	const rows = agreementsOf(context.records, experiment);
	const untrusted = rows.filter(({ trust }) => trust === "not trusted");
	return answerOf(
		context,
		KIND,
		[
			`exp:${experiment.n} calibrated by the person: ${untrusted.length ? `${untrusted.length} not trusted (κ under ${CALIBRATION_TRUSTED_FROM})` : rows.some(({ trust }) => trust === "too few pairs") ? `too few pairs to trust a grader on, ${VERIFY_PAIRS} at least: calibrate again after the next comparison` : "every grader trusted"}`,
			...rows.map(agreementLine),
		].join("\n"),
		untrusted.length
			? untrusted.map(({ criterion }) =>
					gbenchLine("calibrate", "--disagreements", criterion),
				)
			: afterLines(experiment),
		EXIT.done,
		{ agreement: rows },
	);
}

export function calibrateVerbOf(reads: CalibrationReads): VerbHandler<Records> {
	return async (context, request: VerbRequest) => {
		// `--golden [<criterion>]`: the golden set graded blind (golden.ts, node-replay T7)
		if (request.flags.golden !== undefined)
			return goldenCheckOf(reads)(context, request);
		const named = request.args.find((each) => /^exp:\d+$/.test(each));
		const disagreeing = textFlag(request.flags.disagreements);
		if (disagreeing !== undefined) {
			const read = named
				? reads.numbered(context.records, Number(named.slice(4)))
				: reads.judged(context.records);
			if (!read?.rubric)
				return refused(
					context,
					KIND,
					`no experiment with a rubric to read: ${named ?? "none is running"}`,
					[SHOW_LINE],
				);
			return disagreementsAnswer(context, read, disagreeing);
		}
		const experiment = reads.judged(context.records);
		if (!experiment?.rubric)
			return refused(
				context,
				KIND,
				"no running experiment with a rubric to calibrate",
				[SHOW_LINE],
			);
		if (
			experiment.rubric.criteria.every((each) => each.grader === "programmatic")
		)
			return refused(
				context,
				KIND,
				`exp:${experiment.n}'s criteria are all programmatic: a script grades them, nothing to calibrate`,
				[SHOW_LINE],
			);
		if (named && named !== `exp:${experiment.n}`)
			return refused(
				context,
				KIND,
				`calibration labels the running experiment's pairs: ${named} is not running, exp:${experiment.n} is`,
				[gbenchLine("calibrate")],
			);
		const open = openDrawOf(context.records, experiment.n);
		const judgeModel = textFlag(request.flags["judge-model"]);
		const skipWords = textFlag(request.flags.skip);
		if (skipWords !== undefined || request.flags.skip === true) {
			const skipped = skip(
				context.records,
				experiment,
				skipWords ?? "",
				judgeModel,
			);
			if ("refused" in skipped)
				return refused(context, KIND, skipped.refused, [
					"gbench calibrate --skip '<their words>'",
				]);
			return answerOf(
				context,
				KIND,
				`exp:${experiment.n}: not calibrated, skipped in their words: “${skipped.words}”${open ? `; the draw being labelled (${labelledCount(open)} of ${open.pairs.length}) is closed` : ""}`,
				afterLines(experiment),
				EXIT.done,
				{ skipped: { words: skipped.words, at: skipped.at } },
			);
		}
		if (open && judgeModel !== undefined)
			return refused(
				context,
				KIND,
				`a draw is being labelled (${labelledCount(open)} of ${open.pairs.length}): the judge model ${judgeModel} is taken at the next draw, once this one is labelled or skipped`,
				[gbenchLine("calibrate"), "gbench calibrate --skip '<their words>'"],
			);
		const verifying = textFlag(request.flags.verify);
		if (verifying !== undefined) {
			if (open)
				return refused(context, KIND, "a draw is still being labelled", [
					gbenchLine("calibrate"),
				]);
			const set = verify(context.records, experiment, verifying);
			if ("refused" in set)
				return refused(
					context,
					KIND,
					set.refused,
					set.next ?? [gbenchLine("calibrate")],
				);
			return drawnAnswer(
				context,
				set,
				`${set.pairs.length} fresh pairs drawn to verify ${verifying}${fewerWords(set.pairs.length, VERIFY_PAIRS)}: none was labelled before; ask the person to label them on the page`,
			);
		}
		const isAgain = request.flags.again === true;
		if (isAgain && !open)
			return refused(
				context,
				KIND,
				"--again draws the pairs being labelled again: none are",
				[gbenchLine("calibrate")],
			);
		const outdated =
			open && !isAgain
				? outdatedDraw(context.records, experiment, open)
				: undefined;
		const held = openDrawOf(context.records, experiment.n);
		if (held && !isAgain && !outdated?.isDrawnAgain) {
			const count = labelledCount(held);
			const left = outdated
				? `pairs no one labelled left the draw: ${outdated.why}; --again draws others for them, the labels kept\n`
				: "";
			return answerOf(
				context,
				KIND,
				`${left}${count} of ${held.pairs.length} pairs labelled on the Calibration screen: tell them nothing of the judges meanwhile`,
				[
					askLine(held),
					...(outdated ? [gbenchLine("calibrate", "--again")] : []),
				],
				EXIT.waitingOnHuman,
				{ labelled: { count, of: held.pairs.length } },
			);
		}
		const due = held
			? undefined
			: dueWhy(context.records, experiment, judgeModel);
		if (!dueCriteria(context.records, experiment, judgeModel).length)
			return standingAnswer(context, experiment);
		const set = draw(context.records, experiment, judgeModel, held);
		if ("refused" in set)
			return refused(
				context,
				KIND,
				set.refused,
				set.next ?? [gbenchLine("calibrate")],
			);
		const split = set.pairs.filter(({ half }) => half === "split").length;
		const kept = set.pairs.filter(
			({ labels }) => Object.keys(labels).length,
		).length;
		const again =
			held && outdated
				? `the ${held.pairs.length} pairs waiting are drawn again: ${outdated.why}. `
				: kept
					? `${kept} kept with their labels. `
					: "";
		return drawnAnswer(
			context,
			set,
			`${due ? `calibration due again: ${due}. ` : ""}${again}${set.pairs.length} pairs drawn (${drawnWords(set.pairs.length, split)}${fewerWords(set.pairs.length, CALIBRATION_PAIRS)}), blind and shuffled; ask the person to label them on the page, A / tie / B on ${set.criteria.join(", ")}, one criterion per pass`,
		);
	};
}

/** Fewer than wanted: every distinct pair there is, and what so few can tell. */
const fewerWords = (pairs: number, wanted: number): string =>
	pairs >= wanted
		? ""
		: `; ${wanted} wanted, these are all the distinct ones${pairs < VERIFY_PAIRS ? `: under ${VERIFY_PAIRS} no grader reads trusted` : ""}`;

/** How the pairs were drawn (NEW-5): a split only where the judges' answers differ, "no split" when none did. */
export const drawnWords = (pairs: number, split: number): string =>
	split
		? `${pairs - split} by lot, ${split} where the judges split`
		: "by lot, no split";
