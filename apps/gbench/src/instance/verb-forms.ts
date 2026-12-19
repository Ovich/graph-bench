// The forms of a shared verb that another feature answers (node-replay §3): `lab --from-runs <graph> --node <n>` makes
// cases, `show case|sample` reads them, `show compare:<n>` a comparison; `resend --tag <t> --versions …` is an
// experiment's round, `show '@exp'` and `wait '@exp'` read it; `lab --from-runs` and `version add|pin` lead on to the
// open draft's step. Every other form stays the lab's, the versions' and runs/'s.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { casesFromRunsVerb, showCaseAnswer } from "../cases";
import {
	experimentRatesAnswer,
	isComparisonAddress,
	showComparisonAnswer,
} from "../compare";
import {
	Experiment,
	roundVerb,
	showExperimentAnswer,
	waitForHuman,
} from "../experiment";
import { labVerb, resendVerb } from "../lab";
import { showSampleAnswer } from "../replay";
import { ratesVerb, showVerb, waitVerb } from "../runs";
import { versionVerb } from "../versions";
import type { VerbHandler } from "./verb-routes";

export const labOrCasesVerb: VerbHandler = async (context, request) => {
	if (
		request.flags.node === undefined ||
		request.flags["from-runs"] === undefined
	)
		return labVerb(context, request);
	const answer = await casesFromRunsVerb(context, request);
	const tag =
		typeof request.flags.tag === "string" ? request.flags.tag : undefined;
	return withDraftLine(
		answer,
		Experiment.draftLineAfter(context.records, "cases", tag),
	);
};

/** `version add|pin`: then the open draft's versions step, as the prototype's CLI draft shows. */
export const versionOrDraftVerb: VerbHandler = async (context, request) => {
	const answer = await versionVerb(context, request);
	const [form] = request.args;
	return form === "add" || form === "pin"
		? withDraftLine(
				answer,
				form === "add"
					? Experiment.versionLineAfter(context.records, request.args[1] ?? "")
					: Experiment.draftLineAfter(context.records, "versions"),
			)
		: answer;
};

/** A done answer whose first `next:` becomes the draft's line; any other answer as it is. */
const withDraftLine = (
	answer: VerbAnswer,
	line: string | undefined,
): VerbAnswer =>
	line && answer.exit === EXIT.done
		? { ...answer, next: [line, ...answer.next] }
		: answer;

export const showOrSampleVerb: VerbHandler = async (context, request) => {
	const [form, name] = request.args;
	if (form === "case") return showCaseAnswer(context, name);
	if (form && isComparisonAddress(form))
		return showComparisonAnswer(context, form);
	if (form && (form === "@exp" || form === "@draft" || /^exp:\d+$/.test(form)))
		return showExperimentAnswer(
			context,
			form,
			request.flags.rubrics ? "rubrics" : request.flags.md === true,
		);
	if (form === "sample")
		return showSampleAnswer(
			context,
			name,
			typeof request.flags.node === "string" ? request.flags.node : undefined,
		);
	return showVerb(context, request);
};

export const resendOrRoundVerb: VerbHandler = (context, request) =>
	request.flags.versions !== undefined
		? roundVerb(context, request)
		: resendVerb(context, request);

export const waitOrHumanVerb: VerbHandler = (context, request) =>
	request.args[0] === "@exp" || /^exp:\d+$/.test(request.args[0] ?? "")
		? waitForHuman(context, request)
		: waitVerb(context, request);

/** `rates exp:<n>|'@exp' [--tag <t>]`: an experiment's comparisons rated; every other form stays runs/'s. */
export const ratesOrExperimentVerb: VerbHandler = async (context, request) =>
	request.args[0] === "@exp" || /^exp:\d+$/.test(request.args[0] ?? "")
		? experimentRatesAnswer(context, request, Experiment)
		: ratesVerb(context, request);
