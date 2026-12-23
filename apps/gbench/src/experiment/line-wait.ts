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
import { ReplayEnded } from "../replay";
import { VersionRefused, VersionServerEnded, Versions } from "../versions";
import { finalStepOf } from "./final-step";
import type { JudgesWait } from "./judging-wait";
import { Work } from "./line-queue";
import { Overview } from "./overview";
import type { RateLimitWaits } from "./rate-limit-room";
import {
	atOnceOf,
	type ReplayReach,
	type ReplaySender,
	type ReplaysAsked,
	replayed,
	replaySender,
	replaysMissing,
} from "./replays";
import type { ReplaysDone } from "./replays-text";
import { Stopped } from "./stopped";

/** How the work reaches the world; a test gives its own. */
export interface Ways {
	sender?: (records: Records, reach: ReplayReach) => ReplaySender;
	wait?: JudgesWait;
	rateLimitWaits?: RateLimitWaits;
}

/** How long a line holds its answer with `--wait 0` (PD §D5): past it, it says how far the work is, and the work goes on
 * (T47). */
const LINE_BOUND_MS = 90_000;
/** `--wait` not given (T116b): minutes, under an agent tool's 10-minute limit. */
const WAIT_DEFAULT_MINUTES = 8;
const MINUTE_MS = 60_000;

/** How long `--wait <minutes>` holds the line, or why it is refused. */
export function waitMsOf(wait: unknown): number | { refused: string } {
	if (wait === undefined) return WAIT_DEFAULT_MINUTES * MINUTE_MS;
	const minutes = Number(wait);
	if (typeof wait !== "string" || !/^\d+$/.test(wait.trim()))
		return {
			refused: `--wait takes whole minutes, 0 or more: ${JSON.stringify(wait)} is not`,
		};
	return minutes === 0 ? LINE_BOUND_MS : minutes * MINUTE_MS;
}

const stageWords = (records: Records) =>
	Overview.stageNow(records)?.words ?? "its turn comes after the line before";

/**
 * The work done in its turn, its refusals and stops said as answers; `key` tells it from another asked with the same
 * line. Held `--wait` minutes (8 when not given, 90 s with 0), saying where it is each minute (T116b); past the bound, how far it
 * is, exit 3: the same line joins the work again (CLI decision 6).
 */
export async function working(
	context: VerbContext<Records>,
	kind: string,
	line: string,
	work: () => Promise<VerbAnswer>,
	{ key = "", wait }: { key?: string; wait?: unknown } = {},
): Promise<VerbAnswer> {
	const waitMs = waitMsOf(wait);
	if (typeof waitMs !== "number")
		return refused(context, kind, waitMs.refused, [`gbench ${kind} --help`]);
	const again = wait === undefined ? line : `${line} --wait ${wait}`;
	const startedAt = Date.now();
	const progress = setInterval(
		() =>
			context.say?.(
				`still under way, ${Math.round((Date.now() - startedAt) / MINUTE_MS)} min: ${stageWords(context.records)}`,
			),
		context.progressEveryMs ?? MINUTE_MS,
	);
	let bound: Timer | undefined;
	const goesOn = new Promise<VerbAnswer>((resolve) => {
		bound = setTimeout(
			() =>
				resolve(
					answerOf(
						context,
						kind,
						`still under way: ${stageWords(context.records)}; the same line joins it`,
						[again],
						EXIT.stillRunning,
						{ stillRunning: true },
					),
				),
			context.boundMs ?? waitMs,
		);
	});
	try {
		return await Promise.race([
			doneInTurn(context, kind, line, work, key),
			goesOn,
		]);
	} finally {
		clearTimeout(bound);
		clearInterval(progress);
	}
}

const doneInTurn = (
	context: VerbContext<Records>,
	kind: string,
	line: string,
	work: () => Promise<VerbAnswer>,
	key: string,
): Promise<VerbAnswer> =>
	Work.done(
		context,
		line,
		async () => {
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
				if (error instanceof ReplayEnded && error.wasSent)
					return answerOf(context, kind, error.message, [line], EXIT.failed);
				// V7-4: its code failed at load: the same line fails again until the code is fixed
				if (error instanceof VersionServerEnded)
					return answerOf(
						context,
						kind,
						error.message,
						[`fix the code its log names, commit, then ${line}`],
						EXIT.failed,
					);
				if (error instanceof ReplayEnded || error instanceof VersionRefused)
					return refused(
						context,
						kind,
						error.message,
						error.next.length ? error.next : [line],
					);
				throw error;
			}
		},
		key,
	);

/** The cases an experiment works on, or those it holds back; or one of them. */
const casesOf = (
	records: Records,
	{ setup }: { setup: ExperimentSetup },
	set: CaseSet,
	among?: readonly string[],
): CaseRecord[] =>
	Cases.named(
		records,
		(set === "test" ? setup.cases.test : setup.cases.tuning) ?? [],
	).filter(({ name }) => !among || among.includes(name));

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
		cases,
		replays = experiment.setup.replays,
		set = "tuning",
		onFirstOfEach,
		faultOnFirstTried,
	}: {
		experiment: ExperimentRecord;
		versions: readonly string[];
		againLine: string;
		/** One case alone. */
		only?: string;
		/** These cases alone: a round's wave (sequential-testing §2.4). */
		cases?: readonly string[];
		replays?: number;
		/** Which cases, and whether on replays no comparison has read. */
		set?: CaseSet;
		onFirstOfEach?: () => void;
		faultOnFirstTried?: ReplaysAsked["faultOnFirstTried"];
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
				cases: casesOf(records, experiment, set, only ? [only] : cases),
				versions,
				replays,
				...(through ? { through } : {}),
				isFresh: set === "fresh",
				mayPayFor: read.mayPayFor,
				againLine,
				atOnce: atOnceOf(context.folder),
				...(rateLimitWaits ? { rateLimitWaits } : {}),
				...(onFirstOfEach ? { onFirstOfEach } : {}),
				...(faultOnFirstTried ? { faultOnFirstTried } : {}),
			},
			sender,
			(doing, nextTry) => Work.says(records, doing, nextTry),
			(count) => Work.replaysInFlight(records, count),
		);
	} finally {
		if (!given) await Versions.stop(at, "all").catch(() => []);
	}
}
