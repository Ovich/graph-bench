// The forms of `show` another feature answers: the running experiment, its versions and their cases, `exp:<n>` and
// `compare:<n>`, and the addresses the page shows of them; every other address stays runs/'s.
import { isComparisonAddress, showComparisonAnswer } from "../compare";
import {
	inOwnNumbers,
	isExperimentAddress,
	showExperiment,
} from "../experiment";
import { showVerb } from "../runs";
import { shownAs } from "./page-address";
import type { VerbHandler } from "./verb-routes";

const showAddressed: VerbHandler = async (context, request) => {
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

/** The experiment's own forms: itself, an `exp:<n>`, a `compare:<n>`, a version (`v2`, `v2/r3`). */
const isNumberedShow = (typed: string | undefined) =>
	!typed ||
	/^(?:gbench:\/\/[^/]+\/)?(?:exp:|compare:|v\d+(?:\/|$))/.test(typed);

/** `show`, an experiment's versions read and written in its own numbering (T16) before the address is told apart. */
export const showAnyVerb: VerbHandler = (context, request) =>
	isNumberedShow(request.args[0])
		? inOwnNumbers(showAddressed)(context, request)
		: showAddressed(context, request);
