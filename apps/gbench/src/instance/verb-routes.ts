// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbName } from "@graph-bench/contracts";
import { attachVerb, briefVerb, detachVerb } from "../discovery";
import { resendVerb } from "../lab";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { recordVerb } from "../recording";
import type { Records } from "../records";
import { replayVerb } from "../replay";
import {
	findVerb,
	gradeVerb,
	ratesVerb,
	resumeVerb,
	runVerb,
	waitVerb,
} from "../runs";
import { versionVerb } from "../versions";
import { labOrCasesVerb, showOrSampleVerb } from "./verb-forms";
import { purgeVerb } from "./purge-verb";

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
	show: showOrSampleVerb,
	lab: labOrCasesVerb,
	resend: resendVerb,
	purge: purgeVerb,
	record: recordVerb,
	grade: gradeVerb,
	rates: ratesVerb,
	find: findVerb,
	version: versionVerb,
	replay: replayVerb,
};
