// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbName } from "@graph-bench/contracts";
import { budgetVerb } from "../cost";
import { attachVerb, briefVerb, detachVerb } from "../discovery";
import {
	finishVerbOf,
	judgeVerbOf,
	setAsideVerb,
	startVerbOf,
	tryVerbOf,
	whyVerb,
} from "../experiment";
import { labVerb, resendVerb } from "../lab";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { recordVerb } from "../recording";
import type { Records } from "../records";
import { findVerb, resumeVerb, runVerb, waitVerb } from "../runs";
import { purgeVerb } from "./purge-verb";
import { showAnyVerb } from "./verb-forms";

/** The context and handler of this instance's verbs: lib/'s, fixed with the folder's records. */
export type InstanceContext = VerbContext<Records>;
export type VerbHandler = VerbHandlerOf<Records>;

export const verbRoutes: Record<VerbName, VerbHandler> = {
	brief: briefVerb,
	attach: attachVerb,
	detach: detachVerb,
	run: runVerb,
	wait: waitVerb,
	resume: resumeVerb,
	show: showAnyVerb,
	lab: labVerb,
	resend: resendVerb,
	purge: purgeVerb,
	record: recordVerb,
	find: findVerb,
	start: startVerbOf(),
	try: tryVerbOf(),
	finish: finishVerbOf(),
	why: whyVerb,
	judge: judgeVerbOf(),
	"set-aside": setAsideVerb,
	budget: budgetVerb,
};
