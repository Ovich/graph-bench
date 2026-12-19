// One line's work on the running experiment: done in its turn, its refusals and stops said as answers, the versions'
// servers stopped once nothing uses them.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { JudgedExperiment } from "../compare";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { CaseRecord, ExperimentSetup, Records } from "../records";
import { ReplayFailed, ReplayRefused } from "../replay";
import { VersionRefused, Versions } from "../versions";
import type { FiledExperiment } from "./experiment-state";
import {
	type ReplaySender,
	type ReplaysDone,
	replayed,
	replaySender,
	Stopped,
} from "./replays";
import { type Compared, type JudgesWait, scored } from "./scored";
import { Work } from "./work";

/** How the work reaches the world; a test gives its own. */
export interface Ways {
	sender?: (records: Records) => ReplaySender;
	wait?: JudgesWait;
}

export async function working(
	context: VerbContext<Records>,
	kind: string,
	line: string,
	work: () => Promise<VerbAnswer>,
): Promise<VerbAnswer> {
	return Work.done(context, line, async () => {
		try {
			return await work();
		} catch (error) {
			if (error instanceof Stopped)
				return answerOf(
					context,
					kind,
					error.message,
					error.next.length ? error.next : [line],
					error.exit,
					{ stopped: error.message },
				);
			if (error instanceof ReplayFailed)
				return answerOf(context, kind, error.message, [line], EXIT.failed);
			if (error instanceof ReplayRefused || error instanceof VersionRefused)
				return refused(
					context,
					kind,
					error.message,
					error.next.length ? error.next : [line],
				);
			throw error;
		}
	});
}

/** The cases an experiment works on, or one of them. */
export const casesOf = (
	records: Records,
	{ setup }: { setup: ExperimentSetup },
	only?: string,
): CaseRecord[] =>
	Cases.inSet(records, setup.cases?.tuning).filter(
		({ name }) => !only || name === only,
	);

/** The experiment's replays on these versions, what is missing sent; their servers stopped after. */
export async function withReplays(
	context: VerbContext<Records>,
	{ sender: given }: Ways,
	{
		experiment,
		versions,
		againLine,
		only,
		replays = experiment.setup.replays,
	}: {
		experiment: FiledExperiment;
		versions: readonly string[];
		againLine: string;
		/** One case alone. */
		only?: string;
		replays?: number;
	},
): Promise<ReplaysDone> {
	const { records } = context;
	const at = Versions.at(context);
	const sender = given?.(records) ?? replaySender(records, at);
	try {
		return await replayed(
			records,
			{
				n: experiment.n,
				cases: casesOf(records, experiment, only),
				versions,
				replays,
				mayPayFor: experiment.setup.file.read.mayPayFor,
				againLine,
			},
			sender,
			(doing) => Work.says(records, doing),
		);
	} finally {
		sender.done();
		if (!given) await Versions.stop(at, "all").catch(() => []);
	}
}

/** The comparisons asked, judged whole. */
export const withJudges = (
	records: Records,
	{ wait }: Ways,
	experiment: JudgedExperiment,
	asked: readonly Compared[],
	againLine: string,
) => scored(records, experiment, asked, againLine, wait);
