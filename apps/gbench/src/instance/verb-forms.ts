// The forms of `show` another feature answers: the running experiment, its versions and their cases, `exp:<n>` and
// `compare:<n>`; every other address stays runs/'s.
import { isComparisonAddress, showComparisonAnswer } from "../compare";
import { isExperimentAddress, showExperiment } from "../experiment";
import { showVerb } from "../runs";
import type { VerbHandler } from "./verb-routes";

export const showAnyVerb: VerbHandler = async (context, request) => {
	const [address] = request.args;
	if (address && isComparisonAddress(address))
		return showComparisonAnswer(context, address);
	return isExperimentAddress(context.records, address)
		? showExperiment(context, request)
		: showVerb(context, request);
};
