// One line's work on the running experiment: done in its turn, its refusals and stops said as answers, the versions'
// servers stopped once nothing uses them.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Cases } from "../cases";
import type { CaseSet } from "../compare";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type {
	CaseRecord,
	ExperimentRecord,
	ExperimentSetup,
	Records,
} from "../records";
import { ReplayFailed, ReplayRefused } from "../replay";
import { VersionRefused, Versions } from "../versions";
import { finalStepOf } from "./final-step";
import type { RateLimitWaits } from "./rate-limit-room";
import {
	atOnceOf,
	type ReplayReach,
	type ReplaySender,
	type ReplaysDone,
	replayed,
	replaySender,
	replaysMissing,
	Stopped,
} from "./replays";
import type { JudgesWait } from "./scored";
import { Work } from "./work";

/** How the work reaches the world; a test gives its own. */
export interface Ways {
	sender?: (records: Records, reach: ReplayReach) => ReplaySender;
	wait?: JudgesWait;
	rateLimitWaits?: RateLimitWaits;
}

/** The work done in its turn, its refusals and stops said as answers; `key` tells it from another asked with the same line. */
export const working = (
	context: VerbContext<Records>,
	kind: string,
	line: string,
	work: () => Promise<VerbAnswer>,
	key = "",
): Promise<VerbAnswer> =>
	Work.done(context, `${line} ${key}`, async () => {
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

/** The cases an experiment works on, or those it holds back; or one of them. */
const casesOf = (
	records: Records,
	{ setup }: { setup: ExperimentSetup },
	set: CaseSet,
	only?: string,
): CaseRecord[] =>
	Cases.named(
		records,
		(set === "test" ? setup.cases.test : setup.cases.tuning) ?? [],
	).filter(({ name }) => !only || name === only);

/** How many replays these versions lack of those asked, on the cases worked on. */
export const lackingOf = (
	records: Records,
	experiment: ExperimentRecord,
	versions: readonly string[],
	replays: number,
): number => {
	const through = finalStepOf(experiment.setup.file.read);
	return replaysMissing(records, {
		n: experiment.n,
		cases: casesOf(records, experiment, "tuning"),
		versions,
		replays,
		...(through ? { through } : {}),
	}).length;
};

/** The experiment's replays on these versions, what is missing sent; their servers stopped after. */
export async function withReplays(
	context: VerbContext<Records>,
	{ sender: given, rateLimitWaits }: Ways,
	{
		experiment,
		versions,
		againLine,
		only,
		replays = experiment.setup.replays,
		set = "tuning",
		onFirstOfEach,
	}: {
		experiment: ExperimentRecord;
		versions: readonly string[];
		againLine: string;
		/** One case alone. */
		only?: string;
		replays?: number;
		/** Which cases, and whether on replays no comparison has read. */
		set?: CaseSet;
		onFirstOfEach?: () => void;
	},
): Promise<ReplaysDone> {
	const { records } = context;
	const at = Versions.at(context);
	const { read } = experiment.setup.file;
	const through = finalStepOf(read);
	const reach: ReplayReach = {
		...(through ? { through } : {}),
		// a whole graph replays on a private store: its own steps are T7b's to run (store-capture §3)
		safe: read.safeToReplay === "all" ? [] : read.safeToReplay,
	};
	const sender = given?.(records, reach) ?? replaySender(records, at, reach);
	try {
		return await replayed(
			records,
			{
				n: experiment.n,
				cases: casesOf(records, experiment, set, only),
				versions,
				replays,
				...(through ? { through } : {}),
				isFresh: set === "fresh",
				mayPayFor: read.mayPayFor,
				againLine,
				atOnce: atOnceOf(context.folder, !read.workOn.step),
				...(rateLimitWaits ? { rateLimitWaits } : {}),
				...(onFirstOfEach ? { onFirstOfEach } : {}),
			},
			sender,
			(doing) => Work.says(records, doing),
		);
	} finally {
		if (!given) await Versions.stop(at, "all").catch(() => []);
	}
}
