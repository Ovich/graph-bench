// The forms of `show` another feature answers: the running experiment, its versions and their cases, `exp:<n>` and
// `compare:<n>`, and the addresses the page shows of them; every other address stays runs/'s.
import { isComparisonAddress, showComparisonAnswer } from "../compare";
import { isExperimentAddress, showExperiment } from "../experiment";
import { showVerb } from "../runs";
import { shownAs } from "./page-address";
import type { VerbHandler } from "./verb-routes";

export const showAnyVerb: VerbHandler = async (context, request) => {
	const [typed, ...more] = request.args;
	const address = typed && shownAs(context.records, typed);
	if (address && isComparisonAddress(address))
		return showComparisonAnswer(context, address);
	return isExperimentAddress(context.records, address)
		? showExperiment(context, {
				...request,
				args: address ? [address, ...more] : request.args,
			})
		: showVerb(context, request);
};
