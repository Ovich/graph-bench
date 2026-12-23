// The forms of `show` another feature answers: the running experiment, its versions and their cases, `exp:<n>` and
// `compare:<n>`, and the addresses the page shows of them; every other address stays runs/'s.
import { isComparisonAddress, showComparisonAnswer } from "../compare";
import {
	bareVersionMissOf,
	inOwnNumbers,
	isExperimentAddress,
	numberedCommitOf,
	showExperiment,
} from "../experiment";
import { refused } from "../lib/verb-answers";
import { showVerb } from "../runs";
import { replayInShowOrder, shownAs } from "./page-address";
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

/** The experiment's own forms: itself, an `exp:<n>`, a `compare:<n>`, a version (`v2`, `v2/r3`, a look's `8016cab/r1`, the
 * `original`, whose lines name the experiment's versions, V7-1). */
const isNumberedShow = (typed: string | undefined) =>
	!typed ||
	/^(?:gbench:\/\/[^/]+\/)?(?:exp:|compare:|(?:v\d+|[0-9a-f]{7}|original)(?:\/|$))/.test(
		typed,
	);

/** `show`, an experiment's versions read and written in its own numbering (T16) before the address is told apart. */
export const showAnyVerb: VerbHandler = async (context, given) => {
	const [typed, ...more] = given.args;
	const request =
		typed === undefined
			? given
			: {
					...given,
					args: [replayInShowOrder(context.records, typed), ...more],
				};
	if (!isNumberedShow(request.args[0])) return showAddressed(context, request);
	// V5-m2: a bare version the experiment never numbered is refused, never read as another's kept name; V7-5: a commit it
	// numbered since is pointed to its v<n>
	const miss =
		bareVersionMissOf(context.records, request.args) ??
		numberedCommitOf(context.records, request.args);
	return miss
		? refused(context, "show", miss.miss, [miss.next])
		: inOwnNumbers(showAddressed)(context, request);
};
