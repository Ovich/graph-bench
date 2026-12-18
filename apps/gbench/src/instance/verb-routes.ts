// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbName } from "@graph-bench/contracts";
import { compareVerbOf } from "../compare";
import { attachVerb, briefVerb, detachVerb } from "../discovery";
import { Experiment, experimentVerb, humanVerb, noteVerb } from "../experiment";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { recordVerb } from "../recording";
import type { Records } from "../records";
import { replayVerb } from "../replay";
import { findVerb, gradeVerb, ratesVerb, resumeVerb, runVerb } from "../runs";
import { versionVerb } from "../versions";
import { purgeVerb } from "./purge-verb";
import {
	labOrCasesVerb,
	resendOrRoundVerb,
	showOrSampleVerb,
	waitOrHumanVerb,
} from "./verb-forms";

/** The context and handler of this instance's verbs: lib/'s, fixed with the folder's records. */
export type InstanceContext = VerbContext<Records>;
export type VerbHandler = VerbHandlerOf<Records>;

export const verbRoutes: Record<VerbName, VerbHandler> = {
	brief: briefVerb,
	attach: attachVerb,
	detach: detachVerb,
	run: runVerb,
	wait: waitOrHumanVerb,
	resume: resumeVerb,
	show: showOrSampleVerb,
	lab: labOrCasesVerb,
	resend: resendOrRoundVerb,
	purge: purgeVerb,
	record: recordVerb,
	grade: gradeVerb,
	rates: ratesVerb,
	find: findVerb,
	version: versionVerb,
	replay: replayVerb,
	experiment: experimentVerb,
	human: humanVerb,
	note: noteVerb,
	compare: compareVerbOf(Experiment),
};
