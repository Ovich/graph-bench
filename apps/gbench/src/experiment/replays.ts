// The replays an experiment rests on: each of its cases brought to as many on a version as it asks, what is there already
// never sent again. Priced and checked before anything is sent; stopped early when going on would only spend: the version
// fails every time, the service is down, a model nobody agreed to pay for. A whole graph's case is given its pinned seed
// as the replay's seed file first, which its version server's hook fills the replay's private store from (store-capture §5).

import { EXIT, type VersionStop } from "@graph-bench/contracts";
import { Capture } from "../capture";
import { Cost, capGate, countUnkept, priceItText } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import {
	type CaseRecord,
	type HeldSample,
	type Records,
	replayIdOf,
	type SampleRecord,
} from "../records";
import { Replay, ReplayEnded, type ReplayTarget } from "../replay";
import { Versions, type VersionsAt } from "../versions";
import { ownPrefix, stepText } from "./experiment-state";
import { noteStep } from "./now-doing";
import {
	atOnceFirst,
	RATE_LIMIT_WAITING,
	RateLimitRoom,
	type RateLimitWaits,
} from "./rate-limit-room";
import { progressText, type ReplaysDone, replaysInOf } from "./replays-text";
import { linePaceWordsOf } from "./stage-times";
import { OverCap, Stopped, VersionStopped } from "./stopped";
import { LineLeft, Work } from "./work";

/** Replays in flight at most unless gbench.json's `replay."at once"` says; the room starts under it and rises to it while
 * the model's API answers every one (T45, T148). */
const AT_ONCE_MOST = 8;
/** Replays in flight at most: gbench.json's `replay."at once"`, else `AT_ONCE_MOST`. */
export const atOnceOf = (folder: string): number =>
	Versions.placeOf(folder).config.replayAtOnce ?? AT_ONCE_MOST;

/** So many of a version's replays failed in a row, whatever the cause: going on would only spend (runs-cases-waves#D10). */
const FAILURES_MOST = 3;

/** What replays are sent through: a version's own server, or a stand-in in a test. */
export interface ReplaySender {
	/** The one look at a version, for all its cases. */
	check(version: string, cases: readonly CaseRecord[]): Promise<ReplayTarget>;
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
		check: (version, cases) =>
			Replay.check(at, version, cases, {
				hook: Capture.versionHook(),
				left: Work.whenLeft(),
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
			// its server stays until it is back, whatever another line or a seeded run asks of the folder
			Versions.usesServers(records, target.version, sample, "replay");
			// T59a: its seed goes with the replay, whatever came of it
			return found.seed
				? sample.finally(() => Versions.dropSeedFile(records, id))
				: sample;
		},
		estimate: (found) => Replay.estimate(records, found, through),
	};
}

interface ToReplay {
	found: CaseRecord;
	version: string;
	k: number;
	/** A sample of another experiment, held as it is. */
	reused?: string;
	/** The rate limits it met, and when the first was. */
	limited?: { times: number; sinceMs: number };
}

/** A replay put back in the queue, to be sent again: no sample, and no failure. */
const SENT_AGAIN = Symbol("sent again");

export interface ReplaysAsked {
	n: number;
	cases: readonly CaseRecord[];
	versions: readonly string[];
	/** How many of a case in all, on a version. */
	replaysOf: (version: string, caseName: string) => number;
	/** The later step they run on to. */
	through?: string;
	/** Told once every case has its first replay back. */
	onFirstOfEach?: () => void;
	mayPayFor: readonly string[];
	/** The line that asked, run again to go on. */
	againLine: string;
	/** Replays in flight at most (`atOnceOf`). */
	atOnce: number;
	rateLimitWaits?: RateLimitWaits;
}

/** Whether a replay was made for an experiment on the same graph and step (a case's name is its graph's), set aside by none: those may be of another input. */
function sameWorkAs(records: Records, n: number): (id: string) => boolean {
	const workOf = (experiment: number) => {
		const work = records.experiments.get(experiment)?.setup.file.read.workOn;
		return work && stepText(work);
	};
	const own = workOf(n);
	const works = new Map<number, string | undefined>();
	const setAside = new Set(
		records.experiments.list().flatMap(({ n: by, setup }) => {
			const { replays = {} } = setup.startedOver ?? {};
			return Object.keys(replays).length
				? records.experiments
						.heldEver(by)
						.filter(({ caseName, k }) => k <= (replays[caseName] ?? 0))
						.map(({ sampleId }) => sampleId)
				: [];
		}),
	);
	return (id) => {
		if (setAside.has(id)) return false;
		const by = Number(/^exp:(\d+)\//.exec(id)?.[1]);
		if (!works.has(by)) works.set(by, workOf(by));
		return works.get(by) === own;
	};
}

/** What is missing of the replays asked; a version's are first taken from other experiments, its code the same. */
export function replaysMissing(
	records: Records,
	{
		n,
		cases,
		versions,
		replaysOf,
		through,
	}: Omit<ReplaysAsked, "mayPayFor" | "againLine" | "atOnce">,
): ToReplay[] {
	const held = records.experiments.heldEver(n);
	const startedOver = records.experiments.get(n)?.setup.startedOver?.replays;
	const heldIds = new Set(held.map((each) => each.sampleId));
	const isOfSameWork = sameWorkAs(records, n);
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
			const before = startedOver?.[found.name] ?? 0;
			const counted = its.filter(
				({ sampleId, k }) =>
					k > before && headOf.get(sampleId)?.through === through,
			);
			// reset, it asked for new ones
			const reusable =
				record && !before
					? records.samples
							.headsOf(found.name, version)
							.filter(
								(each) =>
									each.through === through &&
									!each.id.startsWith(ownPrefix(n)) &&
									isOfSameWork(each.id) &&
									!heldIds.has(each.id) &&
									each.commit === record.commit,
							)
							.map((each) => each.id)
					: [];
			const last = Math.max(before, ...its.map((each) => each.k));
			return Array.from(
				{
					length: Math.max(0, replaysOf(version, found.name) - counted.length),
				},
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

/** What a replay may cost, in dollars. */
type PriceOfReplay = (each: Pick<ToReplay, "found" | "version">) => number;

/**
 * V1-53: a version's replays at its own price once it has some: as its case's recorded calls cost, times how much dearer
 * or cheaper its replays came to than theirs; none in, as recorded. A crash, cut short, says nothing of a price.
 */
function ownPricesOf(
	records: Records,
	n: number,
	sender: Pick<ReplaySender, "estimate">,
): PriceOfReplay {
	const held = records.experiments.heldEver(n);
	const recorded = new Map<string, number>();
	const recordedOf = (found: CaseRecord) => {
		const known = recorded.get(found.name) ?? sender.estimate(found).cost;
		recorded.set(found.name, known);
		return known;
	};
	const paidOn = (version: string): PriceOfReplay => {
		const its = records.samples
			.headsNamed(
				held.flatMap((each) =>
					each.version === version ? [each.sampleId] : [],
				),
			)
			.filter(({ isFailed, cost }) => !isFailed && cost > 0);
		const paid = its.reduce((sum, { cost }) => sum + cost, 0);
		if (!paid) return ({ found }) => recordedOf(found);
		const asRecorded = its.reduce((sum, { caseName }) => {
			const found = records.cases.get(n, caseName);
			return sum + (found ? recordedOf(found) : 0);
		}, 0);
		return asRecorded
			? ({ found }) => (recordedOf(found) * paid) / asRecorded
			: () => paid / its.length;
	};
	const prices = new Map<string, PriceOfReplay>();
	return (each) => {
		const own = prices.get(each.version) ?? paidOn(each.version);
		prices.set(each.version, own);
		return own(each);
	};
}

/** How many cases still miss replays that are paid for, and what those are reckoned to cost; no figure with a model of no price. */
export function toPayFor(
	records: Records,
	asked: Parameters<typeof replaysMissing>[1],
	sender: Pick<ReplaySender, "estimate">,
): { cases: number; dollars?: number } {
	const missing = replaysMissing(records, asked).filter(
		({ reused }) => !reused,
	);
	const cases = new Set(missing.map(({ found }) => found.name)).size;
	if (missing.some(({ found }) => sender.estimate(found).unpricedModels.length))
		return { cases };
	const priceOf = ownPricesOf(records, asked.n, sender);
	return {
		cases,
		dollars: missing.reduce((sum, each) => sum + priceOf(each), 0),
	};
}

/** The cases taking turns, one replay each. */
function inTurns(missing: readonly ToReplay[]): ToReplay[] {
	const turns = new Map<string, number>();
	return missing
		.map((each) => {
			const its = `${each.found.name}\n${each.version}`;
			const turn = (turns.get(its) ?? 0) + 1;
			turns.set(its, turn);
			return { each, turn };
		})
		.sort((one, other) => one.turn - other.turn)
		.map(({ each }) => each);
}

/** What a row of failures is, in a few words: the last crash by its error's name; with none, they never came back. */
function stopWordsOf(
	row: readonly (string | undefined)[],
): Pick<VersionStop, "kind" | "words"> {
	const crash = row.findLast((each) => each !== undefined);
	if (crash === undefined)
		return {
			kind: "gone",
			words: `${row.length} replays in a row never came back`,
		};
	const [, error] = /^(?:[\w.]+\.)?(\w+)(?=:|$)/.exec(crash) ?? [];
	return {
		kind: "failed",
		words: `failed ${row.length} in a row${error ? `, ${error}` : ""}`,
	};
}

export async function replayed(
	records: Records,
	asked: ReplaysAsked,
	sender: ReplaySender,
	say: (doing: string, nextTry?: number) => void = () => {},
): Promise<ReplaysDone> {
	await Work.back(records, asked.n, asked.versions);
	const missing = replaysMissing(records, asked);
	const sentTo = [...new Set(missing.map(({ version }) => version))];
	const of = asked.cases.reduce(
		(sum, { name }) =>
			sum +
			sentTo.reduce((its, version) => its + asked.replaysOf(version, name), 0),
		0,
	);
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
	const toSend = inTurns(missing.filter((each) => !each.reused));
	if (!toSend.length) {
		asked.onFirstOfEach?.();
		return done;
	}
	refuseOverCap(records, asked.n, toSend, sender);
	const names = [...new Set(toSend.map((each) => each.version))];
	const targets = new Map<string, ReplayTarget>();
	// one look a version, kept while its server runs: this line
	for (const version of names) {
		Work.goesOn();
		Work.steps(records, "getting ready");
		noteStep(records, "getting ready", { n: asked.n, versions: [version] });
		say(`${version}: starting its server`);
		const its = toSend.filter((each) => each.version === version);
		targets.set(
			version,
			await sender.check(version, [...new Set(its.map(({ found }) => found))]),
		);
	}
	// left while a server started: that server is the next line's to switch, and nothing is sent to it
	Work.goesOn();
	const firsts = asked.onFirstOfEach ? toSend.filter(({ k }) => k === 1) : [];
	/** Those of them still to come back; told once none is. */
	const firstsOut = new Set(firsts);
	const firstBack = (each: ToReplay) => {
		if (firstsOut.delete(each) && !firstsOut.size && !stopped && !isOverCap)
			asked.onFirstOfEach?.();
	};
	const queue: ToReplay[] = [];
	let stopped: Error | undefined;
	/** The cap is reached: nothing more is sent, and what the rest needs is reckoned once all are back. */
	let isOverCap = false;
	/** The replays of each version that failed since its last that did not: the error of each that crashed. */
	const inARow = new Map<string, (string | undefined)[]>();
	/** One more failed: what stops the line at the third in a row, saying why and what to open or run next. */
	const failedOnce = (
		version: string,
		{ why, crash }: { why: string; crash?: string },
		next: string[],
	): void => {
		const row = [...(inARow.get(version) ?? []), crash];
		inARow.set(version, row);
		if (row.length >= FAILURES_MOST)
			stopped ??= new VersionStopped(
				version,
				stopWordsOf(row),
				`${version} stopped, ${row.length} replays in a row failed: ${why}`,
				next,
			);
	};
	const room = new RateLimitRoom(asked.atOnce, asked.rateLimitWaits);
	// left for another line: what is out is kept once back, nothing more is sent
	void Work.whenLeft().then(() => {
		stopped ??= new LineLeft();
		room.wake();
	});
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
		else {
			const again = { ...each, limited: { times, sinceMs } };
			if (firstsOut.delete(each)) firstsOut.add(again);
			unsent.add(again);
			goesNext();
			void room.waitThen(ms, () => queue.push(again));
		}
		return SENT_AGAIN;
	};
	/** Sent, and what came of it: a sample, one that never came back, or back in the queue. */
	const sendOne = (each: ToReplay, id: string) =>
		sender
			.replay(targets.get(each.version) as ReplayTarget, each.found, id)
			.catch((error) => {
				if (!(error instanceof ReplayEnded)) throw error;
				const { end } = error;
				if (end.kind === "crashed") return end.sample;
				// what it sent before it ended is paid all the same, mid-stream too (V1-5)
				countUnkept(records, "experiments", error.spent);
				done.cost += error.spent;
				if (end.kind === "limited")
					return limitedAgain(each, id, end.retryAfterMs);
				if (end.kind !== "lost") throw error;
				const { putRight } = end;
				return { why: error.message, ...(putRight ? { putRight } : {}) };
			});
	const isAlone = asked.versions.length === 1;
	const isOriginal = (version: string) =>
		records.versions.get(version)?.original === true;
	const placeOf = ({ found, version, k }: ToReplay) => ({
		n: asked.n,
		version,
		caseName: found.name,
		k,
	});
	const its = { n: asked.n, versions: names };
	/** Those still to send, in their order. */
	const unsent = new Set<ToReplay>();
	const goesNext = () => {
		const [next] = unsent;
		Work.goesNext(records, next && placeOf(next));
	};
	const worker = async () => {
		while (!stopped && !isOverCap) {
			if (!queue.length || !room.hasRoom()) {
				if (!queue.length && !room.waiting) return;
				if (room.waiting) {
					Work.steps(records, "waiting on the rate limit");
					noteStep(records, "waiting on the rate limit", its);
					say(
						`${names.join(", ")}: ${RATE_LIMIT_WAITING}: ${plural(queue.length + room.waiting, "replay")} queued, ${room.atOnce} at once`,
						room.nextTry(),
					);
				}
				await room.changed();
				continue;
			}
			const each = queue.shift() as ToReplay;
			const id = replayIdOf(asked.n, {
				caseName: each.found.name,
				version: each.version,
				k: each.k,
			});
			say(
				`${names.join(", ")}: ${progressText(
					done,
					linePaceWordsOf(records, asked.n, names, replaysInOf(done).toGo),
				)}${atOnceNow()}`,
			);
			room.sent();
			const back = Work.sent(records, id, placeOf(each));
			noteStep(records, "replaying", its);
			unsent.delete(each);
			goesNext();
			let isClean = false;
			try {
				const sample = await sendOne(each, id);
				if (sample === SENT_AGAIN) continue;
				if ("why" in sample) {
					done.lost.push(sample);
					failedOnce(each.version, sample, [
						...(sample.putRight ? [sample.putRight] : []),
						asked.againLine,
					]);
					continue;
				}
				isClean = true;
				records.samples.add(sample);
				records.experiments.hold(asked.n, {
					caseName: each.found.name,
					version: each.version,
					k: each.k,
					sampleId: id,
				});
				done.sent++;
				done.cost += sample.cost;
				done.unanswered += unansweredOf(sample);
				if (sample.failed) done.crashed.push({ id, why: sample.failed });
				// beside a version the original's crash is a result: what the version may be there to fix
				if (sample.failed && (isAlone || !isOriginal(each.version)))
					failedOnce(
						each.version,
						{ why: `${id}: ${sample.failed}`, crash: sample.failed },
						[gbenchLine("show", `${each.version}/${each.found.name}`)],
					);
				else inARow.delete(each.version);
				stopped ??=
					unagreedModel(sample, asked) ?? unpricedCall(records, sample);
				if (!stopped && isPastCap(records, asked.n, queue, sender))
					isOverCap = true;
			} finally {
				room.back({ isClean });
				back();
				firstBack(each);
			}
		}
	};
	// what breaks one stops the others at their next replay, and ends the line only once nothing is being sent
	const oneOfThem = () =>
		worker().catch((error) => {
			stopped ??= error;
			room.wake();
		});
	// a version's very first before its others: what its calls say of models and prices stops the line before any other is
	// sent (T48); one that answered in this experiment said it already
	const known = new Set(
		records.samples
			.headsNamed(
				records.experiments.held(asked.n).map((each) => each.sampleId),
			)
			.flatMap(({ version, isFailed }) => (isFailed ? [] : [version])),
	);
	const ordered = [...new Set([...firsts, ...toSend])];
	const before = names.flatMap((name) =>
		known.has(name)
			? []
			: (ordered.find(({ version }) => version === name) ?? []),
	);
	const rounds = [before, ordered.filter((each) => !before.includes(each))];
	for (const each of rounds.flat()) unsent.add(each);
	// none of them is a case's first: nothing to wait for
	if (!firsts.length) asked.onFirstOfEach?.();
	for (const round of rounds) {
		queue.push(...round);
		await Promise.all(Array.from({ length: asked.atOnce }, oneOfThem));
		if (stopped || isOverCap) break;
	}
	const stop =
		stopped ?? (isOverCap ? overCapAtEnd(records, asked, sender) : undefined);
	if (stop) throw stop;
	return done;
}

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

/** Asked for beyond the estimate: replays of one version differ, and the person is asked once. */
const ROOM_ASKED = 1.1;

/** The cap held against all these replays: refused where it doesn't take them, with the cap that does. */
function overCapFor(
	records: Records,
	n: number,
	toSend: readonly ToReplay[],
	sender: ReplaySender,
	what: string,
	models: readonly string[] = [],
) {
	const priceOf = ownPricesOf(records, n, sender);
	const dollars = toSend.reduce((sum, each) => sum + priceOf(each), 0);
	return capGate(records, dollars, what, { models }, dollars * ROOM_ASKED);
}

function refuseOverCap(
	records: Records,
	n: number,
	toSend: readonly ToReplay[],
	sender: ReplaySender,
): void {
	const models = [
		...new Set(
			toSend.flatMap(({ found }) => sender.estimate(found).unpricedModels),
		),
	];
	const over = overCapFor(
		records,
		n,
		toSend,
		sender,
		plural(toSend.length, "replay"),
		models,
	);
	if (!over) return;
	const [unpriced] = models;
	if (unpriced)
		throw new Stopped(`${over.refused}. ${priceItText(records, unpriced)}`, []);
	throw over.needs === undefined
		? new Stopped(over.refused, over.next)
		: new OverCap(over.refused, over.next, over.needs, false);
}

/** Whether the cap is reached for the next one while it runs: a replay cost more than was reckoned. */
function isPastCap(
	records: Records,
	n: number,
	[next]: readonly ToReplay[],
	sender: ReplaySender,
): boolean {
	return (
		next !== undefined &&
		capGate(records, ownPricesOf(records, n, sender)(next), "the next one") !==
			undefined
	);
}

/** The cap reached, once every replay in flight is back and paid: what the rest needs, asked for once (V1-53). */
function overCapAtEnd(
	records: Records,
	asked: ReplaysAsked,
	sender: ReplaySender,
): Stopped {
	const left = replaysMissing(records, asked).filter(({ reused }) => !reused);
	const over = overCapFor(
		records,
		asked.n,
		left,
		sender,
		`${plural(left.length, "replay")} to go`,
	);
	// those in flight came back cheaper than reckoned: the rest fits after all, and the line goes on when typed again
	return over?.needs === undefined
		? new Stopped(
				`${plural(left.length, "replay")} to go, within the project's budget again: ${asked.againLine} goes on`,
				[asked.againLine],
				EXIT.stillRunning,
			)
		: new OverCap(
				`${over.refused} more`,
				[...over.next, asked.againLine],
				over.needs,
				true,
			);
}
