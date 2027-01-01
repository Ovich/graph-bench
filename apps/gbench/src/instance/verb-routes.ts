// The control API's route table (see-graph#D39): one line per verb, to the handler its feature exports.
// A seat that builds a verb's handler adds its line here, and nothing else.
import type { VerbAnswer, VerbName } from "@graph-bench/contracts";
import { type CaptureState, capturesTheStore } from "../capture";
import { Compare } from "../compare";
import { budgetBriefLine, budgetVerb } from "../cost";
import { attachVerb, briefVerb, detachVerb } from "../discovery";
import {
	caseVerb,
	finishVerbOf,
	inOwnNumbers,
	judgeVerbOf,
	linesNamed,
	Overview,
	startVerb,
	tryVerbOf,
} from "../experiment";
import { labVerb, resendVerb } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import type {
	VerbContext,
	VerbHandler as VerbHandlerOf,
} from "../lib/verb-handler";
import { GBENCH_VERSION } from "../lib/version";
import { Recording, recordVerb } from "../recording";
import { Records } from "../records";
import { findVerb, resumeVerb, runVerb, waitVerb } from "../runs";
import { storeCaptureStatusOf } from "./cli-status";
import { purgeVerb } from "./purge-verb";
import { showAnyVerb } from "./verb-forms";

/** The context and handler of this instance's verbs: lib/'s, fixed with the folder's records. */
export type InstanceContext = VerbContext<Records>;
export type VerbHandler = VerbHandlerOf<Records>;

/** Whether a server the brief read loads the hook (V1-39). */
const isHookedHere = (answer: VerbAnswer): boolean =>
	(answer.data as { servers?: { capture?: CaptureState }[] }).servers?.some(
		({ capture }) => capturesTheStore(capture),
	) === true;

/** T116d: the rest of the status in one read: the instance, the pool, the running experiment, the budget left. */
const briefStatusLines = (records: Records): string[] => [
	...Overview.briefLines(records),
	...Recording.poolBriefLines(records),
	budgetBriefLine(records),
];

/** Said by the project's first brief alone: a run is kept with nothing asked, so whoever has one hears where, and how it goes. */
const RUNS_KEPT_SAID = "runs_kept_said";
function runsKeptLines({ meta, project }: Records): string[] {
	if (meta.get(RUNS_KEPT_SAID)) return [];
	meta.set(RUNS_KEPT_SAID, "yes");
	return [
		`every run of this project's graphs is kept, on this machine alone, in ${project.recordsFolder}: ${gbenchLine("projects")} says how much it takes, ${gbenchLine("purge", "--older-than", "30d")} removes the old ones`,
	];
}

/** The brief, its first line graph-bench's version and whether the store capture works here (CLI decision 13). */
const briefWithVersion: VerbHandler = async (context, request) => {
	const answer = await briefVerb(context, request);
	Compare.readAnswersIn(context.records);
	// T56, T59a: what a start did that no reader has said yet is this brief's, whichever command started the bench
	const saidOnce = Records.takeSaidOnce(context.records.project.recordsFolder);
	// m8: judge files waiting, the judging panel's line comes first; D5-2: after a no-progress stop, the line that goes on
	const [first] = Records.inEveryPlace(context.records).flatMap((its) => {
		const line = Overview.nextLineOf(Overview.stageNow(its));
		return line ? [linesNamed(its, its.experiments.running()?.n, line)] : [];
	});
	return {
		...answer,
		...(first
			? { next: [first, ...answer.next.filter((each) => each !== first)] }
			: {}),
		text: [
			// V3-7: the name, then the version: a line starting `gbench ` would be printed as the command gbench was run with
			`graph-bench ${GBENCH_VERSION} · ${storeCaptureStatusOf(context, isHookedHere(answer))}`,
			...runsKeptLines(context.records),
			...(saidOnce ? [saidOnce] : []),
			answer.text,
			...briefStatusLines(context.records),
		].join("\n"),
		// the person's Activity: what was read, never the CLI's version line (V2-18)
		said: "read the bench's brief",
	};
};

export const verbRoutes: Record<VerbName, VerbHandler> = {
	brief: briefWithVersion,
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
	// an experiment's verbs: the versions in their words, answers and said lines numbered as the experiment numbers them
	start: inOwnNumbers(startVerb),
	case: inOwnNumbers(caseVerb),
	try: inOwnNumbers(tryVerbOf()),
	finish: inOwnNumbers(finishVerbOf()),
	judge: inOwnNumbers(judgeVerbOf()),
	budget: budgetVerb,
};
