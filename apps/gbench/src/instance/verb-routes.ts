// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbName } from "@graph-bench/contracts";
import { attachVerb, briefVerb } from "../discovery";
import type { VerbHandler } from "../lib/verb-handler";
import { resumeVerb, runVerb, showVerb, waitVerb } from "../runs";

export type { InstanceContext, VerbHandler } from "../lib/verb-handler";

export const verbRoutes: Record<VerbName, VerbHandler> = {
	brief: briefVerb,
	attach: attachVerb,
	run: runVerb,
	wait: waitVerb,
	resume: resumeVerb,
	show: showVerb,
};
