// experiment (experiments §3): a lab's rounds worked under one question the human agreed to. Hides the mandate's
// parse, the open experiment (`@exp`), the question's spend, the involve modes and their stops, the pause flag, the
// verdicts and their blindness, the events and their order. Imports neither lab/, runs/ nor discovery/: it reads the
// rounds the lab recorded.
import type { VerbAnswer } from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import type { VerbHandler } from "../lib/verb-handler";
import type { Records } from "../records";
import { HELP_LINE } from "./consts";
import {
	afterKeep,
	confirmationOf,
	dueLine,
	measuresKeep,
	shortOfConfirming,
	spentBy,
	startOf,
} from "./experiment-confirmation";
import { drawOf, drawsOf, firstDraw } from "./experiment-draws";
import {
	check,
	gate,
	gateAll,
	leftOf,
	midway,
	noPriceWords,
} from "./experiment-gate";
import {
	basisOf,
	besideKeep,
	countsOf,
	foundOf,
	judgmentsOf,
	recordedJudge,
	versionsCompared,
} from "./experiment-judged";
import { experimentOfVariant } from "./experiment-late";
import {
	briefOf,
	experimentDetail,
	experimentList,
	shownExperiment,
	variantsFound,
	verdictSectionOf,
} from "./experiment-reads";
import { keepsOn, referenceOf } from "./experiment-reference";
import {
	type ExperimentContext,
	ideaFactsOf,
	roundsOf,
} from "./experiment-rounds";
import {
	estimatedWords,
	namedReasons,
	shownStateOf,
	spendWords,
	stateWords,
} from "./experiment-state";
import {
	agreed,
	answered,
	asked,
	continued,
	type ExperimentVerbContext,
	ended,
	flagged,
	listed,
	opened,
	paused,
	pricedAs,
	said,
	setAgainst,
} from "./experiment-verbs";
import { filedVerdict, isDropped } from "./experiment-verdicts";
import {
	callsOf,
	criteriaOf,
	noVersionWords,
	requestOf,
	versionOfVariant,
	versionsOf,
	versionTyped,
} from "./experiment-versions";

export { apartOf, type HeldVersion, ORIGINAL } from "./experiment-versions";

import {
	rubricAgreed,
	rubricChecksOf,
	rubricGiven,
	rubricProposed,
	rubricsOf,
} from "./experiment-rubric";
import { waitBoundMs, waitedOnHuman } from "./experiment-wait";
import { humanWaitsOf } from "./experiment-waits";
import { peerNextLines } from "./peer-next-lines";
import { triesGradesOf } from "./round-grades";

export { ANSWERS_LEAST } from "./experiment-draws";
export type { GateAnswer, GatedSend } from "./experiment-gate";
export { basisWords, luckWords } from "./experiment-judged";
export type { ExperimentContext } from "./experiment-rounds";
export { MANDATE_EXAMPLE } from "./experiment-verbs";

const text = (value: string | boolean | undefined): string | undefined =>
	typeof value === "string" ? value : undefined;

/** `gbench experiment …`: one form per call, read by its flags. */
export const experimentVerb: VerbHandler<Records> = async (
	context,
	request,
) => {
	const { flags } = request;
	if (flags.list) return listed(context);
	if (flags.end) return ended(context);
	if (flags.continue) return continued(context, "agent");
	const against = text(flags.baseline) ?? text(flags.against);
	if (against !== undefined) return setAgainst(context, against);
	const flag = text(flags.flag);
	if (flag !== undefined) return flagged(context, flag, text(flags.why));
	const asked = text(flags.asked);
	const answer = text(flags.answer);
	if (asked === undefined && answer?.trim())
		return said(context, answer.trim());
	if (asked !== undefined || answer !== undefined)
		return asked && answer
			? answered(context, asked, answer)
			: refused(
					context,
					"experiment",
					"a question is asked with gbench human '<question>'",
					["gbench human --help"],
				);
	const price = text(flags.price);
	if (price !== undefined) return pricedAs(context, price);
	const question = request.args[0];
	const words = text(flags.agreed);
	const rubric = text(flags.rubric);
	if (rubric !== undefined)
		return rubricGiven(context, rubric, request.inputText, {
			words,
			why: text(flags.why),
		});
	// their yes is to the mandate, or to the rubric proposed since
	const open = context.records.experiments.current();
	const proposal = open?.state === "agreed" && open.mandate.proposed;
	if (question === undefined && words && proposal)
		return rubricAgreed(context, open, proposal, words);
	if (question === undefined)
		return words === undefined
			? refused(
					context,
					"experiment",
					"experiment needs a question, or one of its flags",
					[HELP_LINE],
				)
			: agreed(context, words);
	const proposed = opened(
		context,
		question,
		request.inputText,
		words !== undefined,
	);
	// D11's US3: a mandate agreed at once
	if (proposed.exit !== 0 || words === undefined) return proposed;
	const agreement = agreed(context, words);
	// fixes#D16: the act's first line says both, so its Activity row is not "proposed" once agreed
	const id = context.records.experiments.current()?.id;
	const [, ...mandate] =
		proposed.text.split("\naddress: ")[0]?.split("\n") ?? [];
	return {
		...agreement,
		text: [
			`exp:${id} proposed and agreed: ${question}`,
			...mandate,
			agreement.text,
		].join("\n"),
	};
};

/**
 * `gbench human '<question>'`, `gbench human --answer '<words>'`, or both at once: what the agent needs the human for, and
 * their words. The question is about the work as it stands: it is kept on the newest version sent, and stops every send.
 */
export const humanVerb: VerbHandler<Records> = async (context, request) => {
	const question = request.args[0]?.trim();
	const answer = text(request.flags.answer)?.trim();
	if (answer)
		return question
			? answered(context, question, answer)
			: said(context, answer);
	if (!question)
		return refused(
			context,
			"human",
			"human needs your question, or --answer with their words",
			["gbench human --help"],
		);
	const experiment = context.records.experiments.current();
	if (!experiment)
		return refused(
			context,
			"human",
			"no open experiment: ask them in the chat",
			["gbench experiment --help"],
		);
	// with a version, the question is on it; without, on the experiment: every send waits for their answer either way
	const typedVersion = request.args[1];
	if (typedVersion) {
		const version = versionTyped(context, experiment, typedVersion);
		return version
			? filedVerdict(context, version.newest.name, "ask", question, {})
			: refused(
					context,
					"human",
					noVersionWords(context, experiment, typedVersion),
					["gbench show '@exp'"],
				);
	}
	return asked(context, experiment, question);
};

/** `gbench decide v:<variant> go-on|keep|drop|ask '<reason>' [--on <what>] [--then '<next>'] [--by <peer>] [--agreed '<words>']`; `gbench verdict`, the same. */
export const decideVerb: VerbHandler<Records> = async (context, request) => {
	const peer = text(request.flags.by);
	const nextMove = text(request.flags.then)?.trim();
	const answer = filedVerdict(
		context,
		request.args[0],
		request.args[1],
		request.args[2],
		{
			...(peer ? { by: peer } : {}),
			...(nextMove ? { nextMove } : {}),
			// `person` is how it was typed before
			...(text(request.flags.on)
				? { on: text(request.flags.on)?.replace(/^person$/, "human") }
				: {}),
			...(text(request.flags.agreed) !== undefined
				? { agreed: text(request.flags.agreed) }
				: {}),
		},
	);
	// D18 (v3-F2): a peer's next: lines carry its --by, as its reads' do
	return peer
		? peerNextLines(context, answer, peer, { fileHint: false })
		: answer;
};

/** `gbench wait '@exp' [--for <s>]`. */
async function wait(
	context: ExperimentVerbContext,
	typedFor: string | boolean | undefined,
): Promise<VerbAnswer> {
	const bound = waitBoundMs(typedFor);
	if (typeof bound === "string")
		return refused(context, "wait", bound, ["gbench wait '@exp' --for 90"]);
	return waitedOnHuman(context, bound);
}

/** The bare `gbench` brief's line (D34): the open experiment, its state and spend; none when none is open. */
function briefLine(context: ExperimentContext): string | undefined {
	const experiment = context.records.experiments.current();
	if (!experiment) return undefined;
	const shown = shownStateOf(context, experiment);
	// what waits for the human, a calibration under way among it, is named here as on the page
	const waits = humanWaitsOf(context, experiment);
	return `experiment exp:${experiment.id}: ${experiment.question}  ${stateWords(namedReasons(context, experiment, shown))}  ${spendWords(shown.spent, experiment.mandate.budget)}${waits.length ? `\nhuman needed: ${waits.join("; ")}` : ""}`;
}

/** Whether the human is waited on now (D21's "waiting for the human" mark). */
function needsHuman(context: ExperimentContext): boolean {
	const experiment = context.records.experiments.current();
	if (!experiment) return false;
	const shown = shownStateOf(context, experiment).state;
	return shown === "waiting for the human" || shown === "paused";
}

export const Experiment = {
	noPrice: noPriceWords,
	gate,
	/** A batch's sends, before the first one leaves. */
	gateAll,
	/** What stops a batch before its next lab. */
	midway,
	leftOf,
	/** Whether a variant's idea was dropped. */
	isDropped,
	/** What a variant is for the gate: a baseline, or a case of the idea its `why` names. */
	ideaFacts: ideaFactsOf,
	/** What the next versions are compared with. */
	reference: referenceOf,
	/** Who judged a version, the strongest first; who marked one before that was asked; what a decision rests on. */
	judgments: judgmentsOf,
	recordedJudge,
	basis: basisOf,
	besideKeep,
	/** What scripts counted on a version's answers. */
	counts: countsOf,
	/** The line that draws a version's answers again, and its price. */
	draw: drawOf,
	draws: drawsOf,
	firstDraw,
	/** What the last keep waits for, its first line; undefined while none waits. */
	dueLine,
	/** A version's keeps that nothing took back; whether new answers bear them out, in words and the lines it asks for. */
	keeps: keepsOn,
	confirmation: confirmationOf,
	afterKeep,
	/** Where every version is measured from; a comparison of a kept one with it, and why it may confirm nothing. */
	start: startOf,
	measuresKeep,
	shortOfConfirming,
	/** What is no new answer for two versions. */
	spent: spentBy,
	/** What a comparison found of one of its versions; how many versions were compared. */
	findingOn: foundOf,
	compared: versionsCompared,
	/** One `--why` on all its cases, or the original, by key; the one a variant is a request of. */
	versions: versionsOf,
	/** Its rounds, its tries in each. */
	rounds: roundsOf,
	version: versionOfVariant,
	versionTyped,
	/** `no v12 in exp:2 (v1–v10)`. */
	noVersion: noVersionWords,
	/** A version's answers by the number each is called. */
	calls: callsOf,
	/** A lab's request of a version. */
	request: requestOf,
	criteria: criteriaOf,
	/** Every rubric a judge could read, the one in force last; one that waits for the human. */
	rubrics: rubricsOf,
	/** Each rubric's checks, by the same numbers. */
	rubricChecks: rubricChecksOf,
	rubricProposed,
	/** The experiment a grade or a blind view is read under: the open one, else the one the variant was sent in. */
	judging: (context: ExperimentContext, variant: string) =>
		context.records.experiments.current() ??
		experimentOfVariant(context, variant),
	/** The gate's read-only twin (fixes#D8): what `gate` would answer, no stop recorded. */
	check,
	/** The page's Pause: false when no experiment is open (D23). */
	pause: (context: ExperimentContext): boolean => paused(context),
	continue: continued,
	wait,
	show: shownExperiment,
	brief: briefOf,
	/** A peer's `next:` lines kept blind (D18). */
	peerNextLines,
	/** The marks on a variant's tries, each as the experiment it was sent under counts them (D10). */
	triesGrades: triesGradesOf,
	/** `show v:<variant>`'s verdicts section. */
	verdicts: verdictSectionOf,
	briefLine,
	needsHuman,
	/** A send's spend line under the open experiment (D14), none without one. */
	spendLine: (context: ExperimentContext): string[] | undefined => {
		const experiment = context.records.experiments.current();
		if (!experiment) return undefined;
		const spent = context.records.experiments.questionSpendOf(
			experiment.question,
		);
		return [
			`exp:${experiment.id}: ${spendWords(spent, experiment.mandate.budget)}${estimatedWords(context, experiment)}`,
		];
	},
	/** The open experiment's `exp:<n>`, if any. */
	openId: (context: ExperimentContext): string | undefined => {
		const experiment = context.records.experiments.current();
		return experiment ? `exp:${experiment.id}` : undefined;
	},
	/** The read API (D34). */
	list: experimentList,
	detail: experimentDetail,
	found: variantsFound,
};
