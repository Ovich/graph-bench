// experiment (the evaluations design): one file, the person's goal and the agent's questions; its conversations split and
// kept; the original and each version replayed, judged blind, its verdict. It never waits for the person, and tells the
// truth instead of forbidding. compare/ judges what it hands it; lab/ never imports it (node-replay#D8).
//
// Words, as the code uses them:
// - line: one `start`, `try` or `finish` the agent typed, run in its turn (line-queue.ts) and held its --wait minutes
//   (line-wait.ts); what it is doing now is the stage the brief and the page say.
// - round: one version's replays and judging in a try, in waves (round-run.ts runs it, round.ts counts it, round-view.ts
//   tells it to the overview, round-answer.ts says it in try's and show's answer).
// - wave: a part of a round: wave 0 the quick look (one case a conversation, once), waves 1…n the plan's conversations
//   (waves.ts, round-plan.ts); after each but the last, a version that can't read better any more stops (compare/round-stop.ts).
// - stage: where an experiment's line stands, said alike by the brief, show and the page (stage.ts, stage-times.ts,
//   stage-pace.ts); its standing, how far a version is in its round (version-standing.ts, stageStandingOf).
// - verdict: each question on its own, read from a comparison (compare/), in show's words (verdict-words.ts).
//
// The flow: start (start-verb.ts: the file checked, the original replayed, the plan of waves fixed) → try (try-verb.ts,
// trying.ts: a version made of a commit, its round in waves) → judge (judge-verb.ts hands the files out;
// judging-wait.ts waits for their answers) → finish (finish-verb.ts, finished.ts: the conversations held back, the report).
import type { ExperimentState } from "@graph-bench/contracts";
import { type Records, versionNumbersOf } from "../records";
import { experimentOfVersion, ownPrefix, stateOf } from "./experiment-state";
import { isFirstAsked } from "./first-asked";
import { calibratedOf } from "./labels";
import { purgeExperiment } from "./purge-experiment";
import { casesAsRecorded, replaysOf } from "./replay-pairs";

export { experimentBriefLines } from "./brief-lines";
export { finishVerbOf } from "./finish-verb";
export { Halts } from "./halts";
export { judgeVerbOf } from "./judge-verb";
export { Overview } from "./overview";
export { setAsideVerb } from "./set-aside";
export { isExperimentAddress, showExperiment } from "./show-verb";
export { startVerbOf } from "./start-verb";
export { tryVerbOf } from "./try-verb";
export {
	bareVersionMissOf,
	inOwnNumbers,
	numberedCommitOf,
} from "./version-numbers";
export { whyVerb } from "./why-verb";

export const Experiment = {
	stateOf,
	/** The prefix of every replay id under experiment `n`, `exp:<n>/`. */
	ownPrefix,
	/** An experiment as its labels are read: its questions and the cases nobody is asked. */
	calibrated: calibratedOf,
	/** A question as it was first asked, under a name of its own beside the one in force. */
	isFirstAsked,
	/** The experiment a version is read in: the running one, else the newest that holds it. */
	ofVersion: experimentOfVersion,
	/** A version's replays beside the original's, case by case, those to come too, before any judge. */
	replaysOf,
	casesAsRecorded: (records: Records, n: number): string[] => {
		const record = records.experiments.get(n);
		return record ? casesAsRecorded(record) : [];
	},
	/** Experiment `n`'s own numbering of its versions (T16): as it shows them, and as they are kept. */
	versionNumbers: (records: Records, n: number) =>
		versionNumbersOf(records, records.experiments.get(n)),
	/** `purge exp:<n>`: the experiment, its own rows and files (T59b). */
	purge: purgeExperiment,
	/** Experiment `n` as it stands, ended too; undefined when there is none. */
	numbered(records: Records, n: number): ExperimentState | undefined {
		const record = records.experiments.get(n);
		return record ? stateOf(records, record) : undefined;
	},
};
