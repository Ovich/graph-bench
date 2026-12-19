// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbName } from "@graph-bench/contracts";
import {
	calibrateVerbOf,
	compareVerbOf,
	confirmVerbOf,
	decideVerbOf,
	goldenVerb,
	labelRowsOf,
	rubricChecks,
	verdictRowsOf,
} from "../compare";
import { budgetVerb } from "../cost";
import { attachVerb, briefVerb, detachVerb } from "../discovery";
import {
	Experiment,
	experimentVerbOf,
	exportVerbOf,
	humanVerb,
	notesVerb,
	noteVerb,
	roundVerb,
} from "../experiment";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { recordVerb } from "../recording";
import type { Records } from "../records";
import { replayVerb } from "../replay";
import { findVerb, gradeVerb, resumeVerb, runVerb } from "../runs";
import { purgeVerb } from "./purge-verb";
import {
	labOrCasesVerb,
	ratesOrExperimentVerb,
	resendOrRoundVerb,
	showOrSampleVerb,
	versionOrDraftVerb,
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
	rates: ratesOrExperimentVerb,
	find: findVerb,
	version: versionOrDraftVerb,
	replay: replayVerb,
	experiment: experimentVerbOf(rubricChecks),
	human: humanVerb,
	note: noteVerb,
	compare: compareVerbOf(Experiment),
	calibrate: calibrateVerbOf(Experiment),
	export: exportVerbOf({ verdictRowsOf, labelRowsOf }),
	notes: notesVerb,
	decide: decideVerbOf(Experiment),
	verdict: decideVerbOf(Experiment),
	confirm: confirmVerbOf(Experiment, (context, request) =>
		roundVerb(context, request, undefined, true),
	),
	golden: goldenVerb,
	budget: budgetVerb,
};
