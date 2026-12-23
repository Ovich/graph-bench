// The replays an experiment rests on: each of its cases brought to as many on a version as it asks, what is there already
// never sent again. Priced and checked before anything is sent; stopped early when going on would only spend: the version
// fails every time, the service is down, a model nobody agreed to pay for. A whole graph's case is given its pinned seed
// as the replay's seed file first, which its version server's hook fills the replay's private store from (store-capture §5).

import { EXIT, type ExitCode } from "@graph-bench/contracts";
import { Capture } from "../capture";
import { Cost, capGate, countUnkept, priceItText } from "../cost";
import { plural } from "../lib/plural";
import { REPLAYABLE_GRAPHS_HINT } from "../lib/replayable-graphs-hint";
import type { CaseRecord, HeldSample, Records, SampleRecord } from "../records";
import { Replay, ReplayEnded, type ReplayTarget } from "../replay";
import { Versions, type VersionsAt } from "../versions";
import { experimentAddress, ownPrefix } from "./experiment-state";
import {
	atOnceFirst,
	RATE_LIMIT_WAITING,
	RateLimitRoom,
	type RateLimitWaits,
} from "./rate-limit-room";
import { progressText, type ReplaysDone, replaysInOf } from "./replays-text";
import { linePaceWordsOf } from "./stage-times";

/** Replays in flight at most unless gbench.json's `replay."at once"` says; the room starts under it and rises to it while
 * the model's API answers every one (T45, T148). */
const AT_ONCE_MOST = 8;
/** Replays in flight at most: gbench.json's `replay."at once"`, else `AT_ONCE_MOST`. */
export const atOnceOf = (folder: string): number =>
	Versions.placeOf(folder).config.replayAtOnce ?? AT_ONCE_MOST;

/** So many failures in a row, and no sample: going on would only spend. */
const FAILURES_MOST = 3;
/** The replays a whole graph's readers and checks are first tried on, sent one after another, before any other (T70b). */
export const FIRST_TRIED = 2;
/** How many replays a case an experiment asks of a version, unless `try --replays` says more. */
export const REPLAYS = 3;

/** What replays are sent through: a version's own server, or a stand-in in a test. */
export interface ReplaySender {
	check(found: CaseRecord, version: string): Promise<ReplayTarget>;
	replay(
		target: ReplayTarget,
		found: CaseRecord,
		id: string,
	): Promise<Omit<SampleRecord, "at">>;
	estimate(found: CaseRecord): { cost: number; unpricedModels: string[] };
}

/** How far a replay runs: to a later step, past none that is not safe to run for real. */
export interface ReplayReach {
	through?: string;
	safe: readonly string[];
}

export function replaySender(
	records: Records,
	at: VersionsAt,
	{ through, safe }: ReplayReach,
): ReplaySender {
	return {
		check: (found, version) =>
			Replay.check(at, found, version, {
				hook: Capture.versionHook(),
				...(through ? { through } : {}),
			}),
		replay: (target, found, id) => {
			if (found.seed)
				Versions.writeSeedFile(records, id, {
					case: found.name,
					...found.seed,
				});
			const sample = Replay.replayOnce(target, found, {
				id,
				...(through ? { through } : {}),
				safe,
				priceOf: (model, usage) => Cost.ofUsage({ records }, model, usage).cost,
				capturedOf: Replay.capturedOf(records),
				storeOf: Replay.storeOf(records),
			});
			// T59a: its seed goes with the replay, whatever came of it
			return found.seed
				? sample.finally(() => Versions.dropSeedFile(records, id))
				: sample;
		},
		estimate: (found) => Replay.estimate(records, found, through),
	};
}

/** Why work stopped, what to run next, and how the line ends. */
export class Stopped extends Error {
	constructor(
		why: string,
		readonly next: string[],
		readonly exit: ExitCode = EXIT.refused,
	) {
		super(why);
	}
}

interface ToReplay {
	found: CaseRecord;
	version: string;
	k: number;
	/** A sample of another experiment, held as it is. */
	reused?: string;
	/** Sent again on its version's server as it is now, the first send having met none. */
	isSentAgain?: boolean;
	/** Failed once where its case failed nowhere else: sent again live, this second failure the one that counts (T54). */
	isRetried?: boolean;
	/** The rate limits it met, and when the first was. */
	limited?: { times: number; sinceMs: number };
}

/** Why a replay met no server, kept so the next line that meets it again says so instead of trying once more. */
const SERVER_GONE = "its version's server was gone";
/** A replay put back in the queue, to be sent again: no sample, and no failure. */
const SENT_AGAIN = Symbol("sent again");

export interface ReplaysAsked {
	n: number;
	cases: readonly CaseRecord[];
	versions: readonly string[];
	/** How many a case in all. */
	replays: number;
	/** The later step they run on to. */
	through?: string;
	/** Made to confirm a version on cases worked on: those no comparison has read. */
	isFresh?: boolean;
	/** Told once every case has its first replay, before any other is sent. */
	onFirstOfEach?: () => void;
	/** What stops the line once the first `FIRST_TRIED` samples are held, a reader that gives nothing on them (T70b). */
	faultOnFirstTried?: (samples: readonly SampleRecord[]) => string | undefined;
	mayPayFor: readonly string[];
	/** The line that asked, run again to go on. */
	againLine: string;
	/** Replays in flight at most (`atOnceOf`). */
	atOnce: number;
	rateLimitWaits?: RateLimitWaits;
}

/** What is missing of the replays asked; a version's are first taken from other experiments, its code the same. */
export function replaysMissing(
	records: Records,
	{
		n,
		cases,
		versions,
		replays,
		through,
		isFresh = false,
	}: Omit<
		ReplaysAsked,
		"mayPayFor" | "againLine" | "atOnce" | "faultOnFirstTried"
	>,
): ToReplay[] {
	const held = records.experiments.held(n);
	const fresh = new Set(records.experiments.get(n)?.setup.fresh);
	const read = isFresh ? records.comparisons.readSamples(n) : new Set();
	const heldIds = new Set(held.map((each) => each.sampleId));
	const headOf = new Map(
		records.samples.headsNamed([...heldIds]).map((each) => [each.id, each]),
	);
	return cases.flatMap((found) =>
		versions.flatMap((version) => {
			const record = records.versions.get(version);
			const its = held.filter(
				(each: HeldSample) =>
					each.caseName === found.name && each.version === version,
			);
			const counted = its.filter(({ sampleId }) => {
				const head = headOf.get(sampleId);
				return (
					fresh.has(sampleId) === isFresh &&
					!read.has(sampleId) &&
					head?.through === through
				);
			});
			const reusable =
				record && !isFresh
					? records.samples
							.headsOf(found.name, version)
							.filter(
								(each) =>
									each.through === through &&
									!each.id.startsWith(ownPrefix(n)) &&
									!heldIds.has(each.id) &&
									each.commit === record.commit,
							)
							.map((each) => each.id)
					: [];
			const last = Math.max(0, ...its.map((each) => each.k));
			return Array.from(
				{ length: Math.max(0, replays - counted.length) },
				(_, at): ToReplay => ({
					found,
					version,
					k: last + at + 1,
					...(reusable[at] ? { reused: reusable[at] } : {}),
				}),
			);
		}),
	);
}

/** What the replays missing may cost, as the cases' recorded calls did. */
export const costOf = (
	missing: readonly ToReplay[],
	sender: Pick<ReplaySender, "estimate">,
): number => {
	const prices = new Map<string, number>();
	return missing.reduce((sum, { found, reused }) => {
		if (reused) return sum;
		if (!prices.has(found.name))
			prices.set(found.name, sender.estimate(found).cost);
		return sum + (prices.get(found.name) ?? 0);
	}, 0);
};

export async function replayed(
	records: Records,
	asked: ReplaysAsked,
	sender: ReplaySender,
	say: (doing: string, nextTry?: number) => void = () => {},
	inFlightNow: (count: number) => void = () => {},
): Promise<ReplaysDone> {
	const missing = replaysMissing(records, asked);
	const of =
		asked.cases.length *
		asked.replays *
		new Set(missing.map(({ version }) => version)).size;
	const done: ReplaysDone = {
		cost: 0,
		sent: 0,
		of,
		before: of - missing.length,
		reused: 0,
		crashed: [],
		lost: [],
		unanswered: 0,
	};
	for (const { found, version, k, reused } of missing)
		if (reused) {
			done.reused++;
			records.experiments.hold(asked.n, {
				caseName: found.name,
				version,
				k,
				sampleId: reused,
			});
		}
	const toSend = missing.filter((each) => !each.reused);
	if (!toSend.length) {
		asked.onFirstOfEach?.();
		return done;
	}
	// T70b: judged once, when the first tried are held; an earlier line's already, before anything is sent
	let isFirstTriedJudged = !asked.faultOnFirstTried;
	const firstTriedStop = (): Stopped | undefined => {
		const first = isFirstTriedJudged ? [] : firstTriedOf(records, asked);
		if (first.length < FIRST_TRIED) return undefined;
		isFirstTriedJudged = true;
		const fault = asked.faultOnFirstTried?.(first);
		return fault ? new Stopped(fault, [asked.againLine]) : undefined;
	};
	const stoppedBefore = firstTriedStop();
	if (stoppedBefore) throw stoppedBefore;
	refuseOverCap(records, toSend, sender);
	const names = [...new Set(toSend.map((each) => each.version))];
	say(`${names.join(", ")}: starting its server`);
	const targets = new Map<string, ReplayTarget>();
	const keyOf = ({ found, version }: ToReplay) => `${found.name}\n${version}`;
	/** The version whose server was started last in this line, and how many times in a row (C3-3). */
	const startedInARow = { version: "", starts: 0 };
	/** A case checked on its version, and every case of that version sent to the server this check found. */
	const checked = async (each: ToReplay) => {
		const target = await sender.check(each.found, each.version);
		// versions sharing the bench's one worktree stop each other's servers: only one started again alone counts
		if (target.served?.reused === false) {
			startedInARow.starts =
				startedInARow.version === each.version ? startedInARow.starts + 1 : 1;
			startedInARow.version = each.version;
			refuseRestartLoop(each.version, startedInARow.starts, target);
		}
		targets.set(keyOf(each), target);
		onServerNow(targets, toSend, keyOf, each.version, target);
	};
	const toCheck = [
		...new Map(toSend.map((each) => [keyOf(each), each])).values(),
	];
	for (const [at, each] of toCheck.entries()) {
		// C3-3: what the line waits on before its first replay, said as it goes
		say(
			`${each.version}: checking ${each.found.name} on its server before any replay, case ${at + 1} of ${toCheck.length}`,
		);
		await checked(each);
	}
	/** Its version checked again (its server started anew where it was gone), then sent again, once. */
	const sentAgain = async (each: ToReplay): Promise<typeof SENT_AGAIN> => {
		await checked(each);
		queue.unshift({ ...each, isSentAgain: true });
		return SENT_AGAIN;
	};
	const firsts = asked.onFirstOfEach ? toSend.filter(({ k }) => k === 1) : [];
	const queue: ToReplay[] = [];
	let stopped: Error | undefined;
	let failedInARow = 0;
	// why a case failed in an earlier line: the same again, and another time would only pay once more
	const failedBefore = records.experiments.get(asked.n)?.setup.failedSo ?? {};
	const room = new RateLimitRoom(asked.atOnce, asked.rateLimitWaits);
	/** `, 2 at once` once a limit or a clean stretch changed how many are sent together (T148). */
	const atOnceNow = () =>
		room.atOnce === atOnceFirst(asked.atOnce) ? "" : `, ${room.atOnce} at once`;
	/** Met the model's rate limit: back in the queue after a wait, or, waited too long, the line pauses. */
	const limitedAgain = (
		each: ToReplay,
		id: string,
		retryAfterMs?: number,
	): typeof SENT_AGAIN => {
		const times = (each.limited?.times ?? 0) + 1;
		const sinceMs = each.limited?.sinceMs ?? Date.now();
		const ms = room.limited(times, Date.now() - sinceMs, retryAfterMs);
		if (ms === undefined)
			stopped ??= new Stopped(
				`rate limited: ${id} waited ${Math.round((Date.now() - sinceMs) / 60_000)} min on the model's rate limit; the experiment pauses, nothing failed: ${asked.againLine} goes on`,
				[asked.againLine],
				EXIT.stillRunning,
			);
		else
			void room.waitThen(ms, () =>
				queue.push({ ...each, limited: { times, sinceMs } }),
			);
		return SENT_AGAIN;
	};
	/** Sent, and what came of it: a sample, why none counts, or back in the queue. */
	const sendOne = (each: ToReplay, id: string) =>
		sender
			.replay(targets.get(keyOf(each)) as ReplayTarget, each.found, id)
			.catch(
				async (
					error,
				): Promise<
					| Awaited<ReturnType<ReplaySender["replay"]>>
					| string
					| typeof SENT_AGAIN
					| undefined
				> => {
					if (!(error instanceof ReplayEnded)) throw error;
					const { end } = error;
					if (end.kind === "crashed") return end.sample;
					// what it sent before it ended is paid all the same, mid-stream too (V1-5)
					countUnkept(records, "experiments", error.spent);
					done.cost += error.spent;
					switch (end.kind) {
						case "unreachable":
							return each.isSentAgain
								? serverGone(records, asked, each, error, failedBefore)
								: sentAgain(each);
						case "limited":
							return limitedAgain(each, id, end.retryAfterMs);
						case "tooLong":
							return hungAgain(records, asked, each, id);
						case "unsafe":
							throw error;
					}
					if (error.reason) keptReason(records, asked.n, each, error.reason);
					if (error.reason && failedBefore[failedKey(each)] === error.reason)
						stopped ??= new Stopped(
							`${error.message}. A second time for the same reason, and each is paid: solve that first, then ${asked.againLine}`,
							["gbench show"],
							EXIT.failed,
						);
					return error.message;
				},
			);
	const worker = async () => {
		while (!stopped) {
			if (!queue.length || !room.hasRoom()) {
				if (!queue.length && !room.waiting) return;
				if (room.waiting)
					say(
						`${names.join(", ")}: ${RATE_LIMIT_WAITING}: ${plural(queue.length + room.waiting, "replay")} queued, ${room.atOnce} at once`,
						room.nextTry(),
					);
				await room.changed();
				continue;
			}
			const each = queue.shift() as ToReplay;
			const id = `${experimentAddress(asked.n)}/${each.found.name}/${each.version}/${each.k}`;
			say(
				`${names.join(", ")}: ${progressText(
					done,
					linePaceWordsOf(records, asked.n, names, replaysInOf(done).toGo),
				)}${atOnceNow()}`,
			);
			room.sent();
			inFlightNow(room.inFlight);
			let isClean = false;
			try {
				const sample = await sendOne(each, id);
				if (sample === SENT_AGAIN) continue;
				if (typeof sample === "string" || !sample) {
					failedInARow++;
					done.lost.push(sample || `${id} ran past the time limit`);
					if (failedInARow >= FAILURES_MOST)
						stopped ??= new Stopped(
							`${failedInARow} replays in a row failed, not by the version's doing: ${done.lost.at(-1)}`,
							[asked.againLine],
							EXIT.stillRunning,
						);
					continue;
				}
				isClean = true;
				if (
					sample.failed &&
					!each.isRetried &&
					isFirstFailureOf(records, asked, each.found.name)
				) {
					// paid, never kept: a one-off on one side is no result until it fails again
					countUnkept(records, "experiments", sample.cost);
					done.cost += sample.cost;
					queue.unshift({ ...each, isRetried: true });
					continue;
				}
				records.samples.add(sample);
				records.experiments.hold(asked.n, {
					caseName: each.found.name,
					version: each.version,
					k: each.k,
					sampleId: id,
				});
				if (asked.isFresh) keptFresh(records, asked.n, id);
				done.sent++;
				done.cost += sample.cost;
				done.unanswered += unansweredOf(sample);
				if (sample.failed) done.crashed.push({ id, why: sample.failed });
				failedInARow = 0;
				stopped ??=
					neverRuns(done, () => droppedFunctionsOf(records, asked.cases)) ??
					unagreedModel(sample, asked) ??
					unpricedCall(records, sample) ??
					firstTriedStop() ??
					pastCap(records, queue, sender, asked);
			} finally {
				room.back({ isClean });
				inFlightNow(room.inFlight);
			}
		}
	};
	// what breaks one stops the others at their next replay, and ends the line only once nothing is being sent
	const oneOfThem = () =>
		worker().catch((error) => {
			stopped ??= error;
			room.wake();
		});
	// the very first alone: what its calls say of models and prices stops the line before any other is sent (T48); a whole
	// graph's first tried each alone, so a reader giving nothing on them stops it before any other is sent (T70b)
	const ordered = [...new Set([...firsts, ...toSend])];
	const alone = ordered.slice(0, asked.faultOnFirstTried ? FIRST_TRIED : 1);
	const otherFirsts = firsts.filter((each) => !alone.includes(each));
	const rounds = [
		...alone.map((each) => [each]),
		otherFirsts,
		ordered.filter((each) => !alone.includes(each) && !firsts.includes(each)),
	];
	for (const round of rounds) {
		queue.push(...round);
		await Promise.all(Array.from({ length: asked.atOnce }, oneOfThem));
		if (stopped) break;
		if (round === otherFirsts) asked.onFirstOfEach?.();
	}
	if (stopped) throw stopped;
	return done;
}

/** The first samples held of the versions asked that did not fail: what a whole graph's readers are first tried on. */
const firstTriedOf = (
	records: Records,
	{ n, versions }: Pick<ReplaysAsked, "n" | "versions">,
): SampleRecord[] =>
	records.experiments
		.held(n)
		.filter((each) => versions.includes(each.version))
		.flatMap(({ sampleId }) => records.samples.get(sampleId) ?? [])
		.filter((sample) => !sample.failed)
		.slice(0, FIRST_TRIED);

/** A replay made to confirm a version: no verdict of a `try` reads it. */
/** No replay of the case, on any version this line sends to, has failed in the experiment yet. */
function isFirstFailureOf(
	records: Records,
	{ n, versions }: Pick<ReplaysAsked, "n" | "versions">,
	caseName: string,
): boolean {
	return !records.experiments
		.held(n)
		.some(
			(each) =>
				each.caseName === caseName &&
				versions.includes(each.version) &&
				records.samples.get(each.sampleId)?.failed,
		);
}

function keptFresh(records: Records, n: number, id: string): void {
	const setup = records.experiments.get(n)?.setup;
	if (setup)
		records.experiments.setup(n, {
			...setup,
			fresh: [...(setup.fresh ?? []), id],
		});
}

/** A case that ran past the time limit on a version once before: it counts as failed, or the same line would never end. */
function hungAgain(
	records: Records,
	{ n, through, isFresh }: ReplaysAsked,
	{ found, version }: ToReplay,
	id: string,
): (Omit<SampleRecord, "at"> & { failed: string }) | undefined {
	const setup = records.experiments.get(n)?.setup;
	if (!setup) return undefined;
	const isHeldBack = setup.cases.test?.includes(found.name);
	const set = isFresh ? "fresh" : isHeldBack ? "test" : "tuning";
	const key = `${set}/${version}`;
	const hung = setup.hung ?? [];
	const before = hung.includes(`${found.name}/${version}`);
	records.experiments.setup(n, {
		...setup,
		hung: [...hung, `${found.name}/${version}`],
		tooLong: { ...setup.tooLong, [key]: (setup.tooLong?.[key] ?? 0) + 1 },
	});
	if (!before) return undefined;
	return {
		id,
		caseName: found.name,
		version,
		commit: records.versions.get(version)?.commit ?? "",
		...(through ? { through } : {}),
		sources: found.input,
		nodes: [],
		calls: [],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 0,
		failed: "ran past the time limit, twice on this case",
	};
}

const failedKey = ({ found, version }: ToReplay) => `${found.name}/${version}`;

/**
 * A version's targets on the server its latest check found: a check may start the server anew, on another port (its
 * copied files changed meanwhile), and a replay sent to the port before meets nothing.
 */
function onServerNow(
	targets: Map<string, ReplayTarget>,
	toSend: readonly ToReplay[],
	keyOf: (each: ToReplay) => string,
	version: string,
	now: ReplayTarget,
): void {
	for (const each of toSend.filter((one) => one.version === version)) {
		const target = targets.get(keyOf(each));
		// a stand-in's targets may hold no connection
		if (target && target.connection?.url !== now.connection?.url)
			targets.set(keyOf(each), {
				...target,
				served: now.served,
				connection: now.connection,
			});
	}
}

/** C3-3: restarts of one version's server in a line before it stops: one that never stays up only reloads its graphs. */
const RESTARTS_MOST = 2;
/** The server log's last lines a stopped line shows. */
const LOG_TAIL_SHOWN = 10;

/** Its server started `starts` times in a row in this line, past `RESTARTS_MOST` times again: stopped, exit 4, with that
 * server's own log and its last lines. */
function refuseRestartLoop(
	version: string,
	starts: number,
	{ served }: ReplayTarget,
): void {
	if (starts <= RESTARTS_MOST) return;
	const log = served.log;
	throw new Stopped(
		[
			`${version}'s server was started ${starts} times in this line and never kept for a replay; nothing more is sent${log ? `; its log: ${log}` : ""}`,
			...(log
				? Versions.logTailOf(log, LOG_TAIL_SHOWN).map((line) => `  ${line}`)
				: []),
		].join("\n"),
		["gbench show"],
		EXIT.noProgress,
	);
}

/** Met no server twice, its server started anew between: the line stops, saying why; the same line again only once. */
function serverGone(
	records: Records,
	asked: ReplaysAsked,
	each: ToReplay,
	error: ReplayEnded,
	failedBefore: Record<string, string>,
): never {
	const again = failedBefore[failedKey(each)] === SERVER_GONE;
	keptReason(records, asked.n, each, SERVER_GONE);
	throw new Stopped(
		again
			? `${error.message}. The second line in a row to meet it gone: read its log, then ${asked.againLine}`
			: `${error.message}. Its server is started again by ${asked.againLine}`,
		again ? ["gbench show"] : [asked.againLine],
		EXIT.failed,
	);
}

/** Why a case failed on a version, kept for the next line that replays it. */
function keptReason(
	records: Records,
	n: number,
	failed: ToReplay,
	reason: string,
): void {
	const setup = records.experiments.get(n)?.setup;
	if (setup)
		records.experiments.setup(n, {
			...setup,
			failedSo: { ...setup.failedSo, [failedKey(failed)]: reason },
		});
}

/**
 * T137: an error that calls what the capture dropped as a function (`frame.endWith is not a function` and a dropped
 * `input.handed.frame.endWith`), tied to it, with the fix; undefined for any other.
 */
export function droppedFunctionWords(
	why: string,
	functions: readonly string[],
): string | undefined {
	const called = /([\w$.]+) is not a function/.exec(why)?.[1];
	const name = called?.split(".").at(-1);
	const path =
		name &&
		functions.find(
			(each) => each.endsWith(`.${called}`) || each.endsWith(`.${name}`),
		);
	return path
		? `the replays call ${path}, a function dropped at capture ${REPLAYABLE_GRAPHS_HINT}\nfill: ${path} as data in the input your app gives the graph, then record its runs again`
		: undefined;
}

/** The dropped paths a replay may have called: the functions, where the kinds were kept; every dropped path of a record
 * from before them (T137 follow-up: the client's records). */
export const callablePathsOf = ({
	dropped = [],
	droppedKinds,
}: {
	dropped?: readonly string[];
	droppedKinds?: Record<string, string>;
}): string[] =>
	droppedKinds
		? Object.entries(droppedKinds)
				.filter(([, kind]) => kind === "function")
				.map(([path]) => path)
		: [...dropped];

/** The dropped paths these cases' replays may have called (T137). */
const droppedFunctionsOf = (
	records: Records,
	cases: readonly CaseRecord[],
): string[] => [
	...new Set(
		cases.flatMap(({ taskId }) => {
			const entry = records.entries.get(taskId);
			return entry ? callablePathsOf(entry) : [];
		}),
	),
];

const neverRuns = (
	{ crashed, sent }: ReplaysDone,
	functionsOf: () => readonly string[],
): Stopped | undefined => {
	if (sent < FAILURES_MOST || crashed.length !== sent) return undefined;
	const why = crashed.at(-1)?.why ?? "";
	const tied = droppedFunctionWords(why, functionsOf());
	return new Stopped(
		`its first ${sent} replays all failed: ${why}${tied ? `\n${tied}` : ""}`,
		[],
		EXIT.failed,
	);
};

/** A model named by its family is agreed under every date of it. */
export const isAgreed = (model: string, mayPayFor: readonly string[]) =>
	mayPayFor.some((each) => model === each || model.startsWith(`${each}-`));

function unagreedModel(
	{ calls, version }: Omit<SampleRecord, "at">,
	{ mayPayFor }: ReplaysAsked,
): Stopped | undefined {
	const found = calls.find(
		({ model }) => model && !isAgreed(model, mayPayFor),
	)?.model;
	return found
		? new Stopped(
				`${version} calls ${found}, which is not under "may pay for" in the file; nothing more is sent`,
				[],
			)
		: undefined;
}

/** A call priced at nothing would pass the budget as $0 (T48): only a model with no price in the bench's table nor the
 * project's stops the line, the price asked for. A call that never answered (refused by the API, or the run cut) was not
 * billed: it stops nothing and the line says how many; one answered without counts is priced from an estimate of them. */
function unpricedCall(
	records: Records,
	{ calls, version }: Omit<SampleRecord, "at">,
): Stopped | undefined {
	const priced = Cost.table({ records });
	const unknown = calls.find(
		({ cost, usage, model }) =>
			model && cost === null && usage !== null && !priced.rowOf(model),
	)?.model;
	return unknown
		? new Stopped(
				`${version} calls ${unknown}, with no price: it would pass the budget as $0; nothing more is sent. ${priceItText(records, unknown)}`,
				[],
			)
		: undefined;
}

/** Calls of a sample that never answered: kept, counted at $0, said in the line. */
const unansweredOf = ({ calls }: Omit<SampleRecord, "at">): number =>
	calls.filter(({ usage }) => usage === null).length;

function refuseOverCap(
	records: Records,
	toSend: readonly ToReplay[],
	sender: ReplaySender,
): void {
	const models = [
		...new Set(
			toSend.flatMap(({ found }) => sender.estimate(found).unpricedModels),
		),
	];
	const over = capGate(
		records,
		costOf(toSend, sender),
		plural(toSend.length, "replay"),
		{ models },
	);
	const [unpriced] = models;
	if (over)
		throw new Stopped(
			unpriced
				? `${over.refused}. ${priceItText(records, unpriced)}`
				: over.refused,
			unpriced ? [] : over.next,
		);
}

/** The cap reached while it ran: a replay cost more than the recorded calls said. */
function pastCap(
	records: Records,
	queue: readonly ToReplay[],
	sender: ReplaySender,
	{ againLine }: ReplaysAsked,
): Stopped | undefined {
	const [next] = queue;
	const over =
		next && capGate(records, sender.estimate(next.found).cost, "the next one");
	return over
		? new Stopped(`${over.refused} more`, [...over.next, againLine])
		: undefined;
}
