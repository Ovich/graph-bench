// The forms of a shared verb that another feature answers (node-replay §3): `lab --from-runs <graph> --node <n>` makes
// cases, `show case|sample` reads them, `show compare:<n>` a comparison; `resend --tag <t> --versions …` is an experiment's round, `show '@exp'` and
// `wait '@exp'` read it; every other form stays the lab's and runs/'s.
import { casesFromRunsVerb, showCaseAnswer } from "../cases";
import { isComparisonAddress, showComparisonAnswer } from "../compare";
import { roundVerb, showExperimentAnswer, waitForHuman } from "../experiment";
import { labVerb, resendVerb } from "../lab";
import { showSampleAnswer } from "../replay";
import { showVerb, waitVerb } from "../runs";
import type { VerbHandler } from "./verb-routes";

export const labOrCasesVerb: VerbHandler = (context, request) =>
	request.flags.node !== undefined && request.flags["from-runs"] !== undefined
		? casesFromRunsVerb(context, request)
		: labVerb(context, request);

export const showOrSampleVerb: VerbHandler = async (context, request) => {
	const [form, name] = request.args;
	if (form === "case") return showCaseAnswer(context, name);
	if (form && isComparisonAddress(form))
		return showComparisonAnswer(context, form);
	if (form && (form === "@exp" || form === "@draft" || /^exp:\d+$/.test(form)))
		return showExperimentAnswer(context, form, request.flags.md === true);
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
