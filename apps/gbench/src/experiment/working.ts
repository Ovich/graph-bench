// One line's work on the running experiment: begun at once, its refusals and stops said as answers, the versions' servers
// stopped once nothing uses them.

import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Cases } from "../cases";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { ReplayEnded } from "../replay";
import {
	VersionNotReady,
	VersionRefused,
	VersionServerEnded,
	Versions,
} from "../versions";
import { noteStep } from "./note-step";
import type { RateLimitWaits } from "./rate-limit-room";
import { finalStepOf } from "./reading/final-step";
import { Overview } from "./reading/overview";
import { replaysMissing } from "./reading/replays-missing";
import { Stopped } from "./reading/stopped";
import { wantedOf } from "./reading/waves";
import {
	atOnceOf,
	type ReplayReach,
	type ReplaySender,
	type ReplaysAsked,
	replayed,
	replaySender,
} from "./replays";
import type { ReplaysDone } from "./replays-text";
import type { JudgesWait } from "./scored";
import { LineLeft, Work } from "./work";
import { lostStepLine } from "./work-folder";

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
	Overview.stageNow(records)?.words ?? "at its start";

/**
 * The work done, its refusals and stops said as answers; `key` tells it from another asked with the same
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
	const heard = Work.heardBy(context);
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
		return await Promise.race([done(context, kind, line, work, key), goesOn]);
	} finally {
		clearTimeout(bound);
		clearInterval(progress);
		heard();
	}
}

const done = (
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
			noteStep(context.records, "getting ready");
			try {
				return await work();
			} catch (error) {
				if (error instanceof LineLeft) throw error;
				if (error instanceof Stopped)
					return answerOf(
						context,
						kind,
						error.message,
						error.next.length ? error.next : [Work.pickUpLine() ?? line],
						error.exit,
						{ stopped: error.message },
					);
				// V7-4: its code failed at load, or its server's own start did: what the line waits for is the error's to say
				if (error instanceof VersionServerEnded)
					return answerOf(
						context,
						kind,
						error.message,
						error.nextBefore(line),
						EXIT.failed,
					);
				if (error instanceof ReplayEnded && error.end.kind === "refused") {
					const { stepGoneFrom } = error.end;
					if (stepGoneFrom)
						return refused(
							context,
							kind,
							`${error.message}\nput the step back in its graph and commit, then try it again`,
							[lostStepLine(context, stepGoneFrom)],
						);
				}
				// V1-55: its server was started, whatever came of it
				if (error instanceof VersionNotReady)
					return {
						...refused(
							context,
							kind,
							error.message,
							error.nextBefore(Work.pickUpLine() ?? line),
						),
						acted: true,
					};
				if (error instanceof ReplayEnded || error instanceof VersionRefused)
					return refused(
						context,
						kind,
						error.message,
						error.next.length ? error.next : [Work.pickUpLine() ?? line],
					);
				throw error;
			}
		},
		key,
		// another line was typed: this one's work stays as it is, however far
		(again, isStopped) =>
			answerOf(
				context,
				kind,
				isStopped
					? "stopped, as gbench try --stop asked: nothing more is sent"
					: `stopped, another line was typed, and nothing more of it is sent: ${stageWords(context.records)}; ${again} picks it up`,
				isStopped ? ["gbench show"] : [again],
				EXIT.done,
				{ left: true },
			),
	);

/** How many replays these versions lack of those asked, each on the cases it was asked to run on. */
export const lackingOf = (
	records: Records,
	{ n, setup }: ExperimentRecord,
	versions: readonly string[],
): number => {
	const through = finalStepOf(setup.file.read);
	return versions.reduce((sum, version) => {
		const wanted = wantedOf(setup, version);
		return (
			sum +
			replaysMissing(records, {
				n,
				cases: Cases.named(records, n, [...wanted.keys()]),
				versions: [version],
				replaysOf: (_, name) => wanted.get(name) ?? 0,
				...(through ? { through } : {}),
			}).length
		);
	}, 0);
};

/** V8-8: when the line at work began, by the records' clock, kept once for the stages it replays. */
function keepLineBegan(records: Records, n: number): void {
	const began = Work.began(records);
	const setup = records.experiments.get(n)?.setup;
	if (!began || !setup) return;
	const at = new Date(began.recordedAt).toISOString();
	const kept = setup.replayLinesBegan ?? [];
	if (kept.at(-1) !== at)
		records.experiments.setup(n, { ...setup, replayLinesBegan: [...kept, at] });
}

/** The experiment's replays on these versions, what is missing sent; their servers stopped after. */
export async function withReplays(
	context: VerbContext<Records>,
	{ sender: given, rateLimitWaits }: Ways,
	{
		experiment,
		versions,
		againLine,
		cases,
		replaysOf,
		onFirstOfEach,
	}: {
		experiment: ExperimentRecord;
		versions: readonly string[];
		againLine: string;
		/** By name. */
		cases: readonly string[];
		/** How many of a case in all, on a version. */
		replaysOf: ReplaysAsked["replaysOf"];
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
	keepLineBegan(records, experiment.n);
	const served = Work.serves(records, versions);
	try {
		return await replayed(
			records,
			{
				n: experiment.n,
				cases: Cases.named(records, experiment.n, cases),
				versions,
				replaysOf,
				...(through ? { through } : {}),
				againLine,
				atOnce: atOnceOf(context.folder),
				...(rateLimitWaits ? { rateLimitWaits } : {}),
				...(onFirstOfEach ? { onFirstOfEach } : {}),
			},
			sender,
			(doing, nextTry) => Work.says(records, doing, nextTry),
		);
	} catch (error) {
		// whatever ended a line left is nobody's news, and undoes nothing of the next
		Work.goesOn();
		throw error;
	} finally {
		// S20.2: its servers stay up for the next line, while the experiment runs; past it, those the line typed since
		// uses do
		const { isLast, free } = served();
		if (!given && records.experiments.running()?.n !== experiment.n)
			for (const each of isLast ? ["all"] : free)
				await Versions.stop(at, each).catch(() => []);
	}
}
