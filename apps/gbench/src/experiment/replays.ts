// The replays an experiment rests on: each of its cases brought to as many on a version as it asks, what is there already
// never sent again. Priced and checked before anything is sent; stopped early when going on would only spend: the version
// fails every time, the service is down, a model nobody agreed to pay for.
import { EXIT, type ExitCode } from "@graph-bench/contracts";
import { Cost, capGate, priceItText } from "../cost";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type { CaseRecord, HeldSample, Records, SampleRecord } from "../records";
import {
	Replay,
	ReplayCrashed,
	ReplayRefused,
	type ReplayTarget,
	ReplayTooLong,
	ReplayUnsafe,
} from "../replay";
import { VersionRefused, Versions, type VersionsAt } from "../versions";
import { experimentAddress, ownPrefix } from "./experiment-state";

/** Samples replayed at once. */
const AT_ONCE = 4;
/** So many failures in a row, and no sample: going on would only spend. */
const FAILURES_MOST = 3;

/** What replays are sent through: a version's own server, or a stand-in in a test. */
export interface ReplaySender {
	check(found: CaseRecord, version: string): Promise<ReplayTarget>;
	/** Fixes the code a version's samples are of; throws once its worktree holds another. */
	holdCode(version: string): void;
	replay(
		target: ReplayTarget,
		found: CaseRecord,
		id: string,
	): Promise<Omit<SampleRecord, "at">>;
	estimate(found: CaseRecord): { cost: number; unpricedModels: string[] };
	/** The versions it checked may be given other files. */
	done(): void;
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
	const held: (() => void)[] = [];
	return {
		check: async (found, version) => {
			const target = await Replay.check(at, found, version, through);
			held.push(target.served.release);
			return target;
		},
		holdCode: (version) => Versions.holdCode(at, version),
		replay: (target, found, id) =>
			Replay.replayOnce(target, found, {
				id,
				...(through ? { through } : {}),
				safe,
				priceOf: (model, usage) => Cost.ofUsage({ records }, model, usage).cost,
				capturedOf: Replay.capturedOf(records),
			}),
		estimate: (found) => Replay.estimate(records, found, through),
		done: () => {
			for (const release of held.splice(0)) release();
		},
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
}

interface ReplaysAsked {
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
	mayPayFor: readonly string[];
	/** The line that asked, run again to go on. */
	againLine: string;
}

/** What is missing of the replays asked; a version's are first taken from other experiments, its code the same. */
export function replaysMissing(
	records: Records,
	{ n, cases, versions, replays, through, isFresh = false }: ReplaysAsked,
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
					head?.through === through &&
					!head?.isAside &&
					(!record || Versions.isSameCommit(head?.commit ?? "", record.commit))
				);
			});
			const reusable =
				record && !isFresh
					? records.samples
							.headsOf(found.name, version)
							.filter(
								(each) =>
									!each.isAside &&
									each.through === through &&
									each.id.startsWith("exp:") &&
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

export interface ReplaysDone {
	cost: number;
	sent: number;
	reused: number;
	/** The replays the version's own code failed: they count. */
	crashed: { id: string; why: string }[];
	/** Those that count for nothing: the service, the connection, the time limit. */
	lost: string[];
}

export async function replayed(
	records: Records,
	asked: ReplaysAsked,
	sender: ReplaySender,
	say: (doing: string) => void = () => {},
): Promise<ReplaysDone> {
	const missing = replaysMissing(records, asked);
	const done: ReplaysDone = {
		cost: 0,
		sent: 0,
		reused: 0,
		crashed: [],
		lost: [],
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
	refuseOverCap(records, toSend, sender);
	const names = [...new Set(toSend.map((each) => each.version))];
	say(`${names.join(", ")}: starting its server`);
	const targets = new Map<string, ReplayTarget>();
	const keyOf = ({ found, version }: ToReplay) => `${found.name}\n${version}`;
	for (const each of toSend)
		if (!targets.has(keyOf(each)))
			targets.set(keyOf(each), await sender.check(each.found, each.version));
	for (const version of names) sender.holdCode(version);
	const firsts = asked.onFirstOfEach ? toSend.filter(({ k }) => k === 1) : [];
	const queue: ToReplay[] = [];
	let stopped: Error | undefined;
	let failedInARow = 0;
	const sentIds: string[] = [];
	const worker = async () => {
		for (let each = queue.shift(); each && !stopped; each = queue.shift()) {
			const id = `${experimentAddress(asked.n)}/${each.found.name}/${each.version}/${each.k}`;
			say(
				`${names.join(", ")}: ${done.sent} of ${plural(toSend.length, "replay")} in`,
			);
			const sample = await sender
				.replay(targets.get(keyOf(each)) as ReplayTarget, each.found, id)
				.catch((error) => {
					if (error instanceof ReplayCrashed) return error.sample;
					if (error instanceof ReplayTooLong)
						return hungAgain(records, asked, each, id);
					if (error instanceof ReplayUnsafe) throw error;
					if (error instanceof ReplayRefused) return error.message;
					throw error;
				});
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
			records.samples.add(sample);
			records.experiments.hold(asked.n, {
				caseName: each.found.name,
				version: each.version,
				k: each.k,
				sampleId: id,
			});
			if (asked.isFresh) keptFresh(records, asked.n, id);
			sentIds.push(id);
			done.sent++;
			done.cost += sample.cost;
			if (sample.failed) done.crashed.push({ id, why: sample.failed });
			failedInARow = 0;
			stopped ??=
				neverRuns(done) ??
				unagreedModel(sample, asked) ??
				unpricedModel(records, sample) ??
				pastCap(records, queue, sender, asked);
		}
	};
	// what breaks one stops the others at their next replay, and ends the line only once nothing is being sent
	const oneOfThem = () =>
		worker().catch((error) => {
			stopped ??= error;
		});
	const isFirst = new Set(firsts);
	for (const round of [firsts, toSend.filter((each) => !isFirst.has(each))]) {
		queue.push(...round);
		await Promise.all(Array.from({ length: AT_ONCE }, oneOfThem));
		if (stopped) break;
		if (round === firsts) asked.onFirstOfEach?.();
	}
	refuseEdited(records, names, sender, sentIds);
	if (stopped) throw stopped;
	return done;
}

/** A replay made to confirm a version: no verdict of a `try` reads it. */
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
	const isHeldBack = Array.isArray(setup.cases?.test)
		? setup.cases.test.includes(found.name)
		: false;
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

const neverRuns = ({ crashed, sent }: ReplaysDone): Stopped | undefined =>
	sent >= FAILURES_MOST && crashed.length === sent
		? new Stopped(
				`its first ${sent} replays all failed: ${crashed.at(-1)?.why}`,
				[],
				EXIT.failed,
			)
		: undefined;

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

/** A call with no price would pass the budget as $0. */
function unpricedModel(
	records: Records,
	{ calls, version }: Omit<SampleRecord, "at">,
): Stopped | undefined {
	const model = calls.find(({ cost }) => cost === null)?.model;
	return model
		? new Stopped(
				`${version} calls ${model}, with no price: it would pass the budget as $0; nothing more is sent. ${priceItText(records, model)}`,
				[],
			)
		: undefined;
}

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

/** A worktree edited while its version was replayed: those samples are of no one code, and are left out. */
function refuseEdited(
	records: Records,
	versions: readonly string[],
	sender: ReplaySender,
	sentIds: readonly string[],
): void {
	for (const version of versions)
		try {
			sender.holdCode(version);
		} catch (error) {
			if (!(error instanceof VersionRefused)) throw error;
			records.samples.markEdited(
				sentIds.filter((id) => id.split("/")[2] === version),
			);
			throw new Stopped(
				`${version}'s worktree was edited while it was replayed: those replays are left out; commit, and it is the next version`,
				[],
			);
		}
}

/** `$0.21 for 27 replays, 4 reused`. */
export const replaysText = ({ cost, sent, reused }: ReplaysDone): string =>
	`${moneyText(cost)} for ${plural(sent, "replay")}${reused ? `, ${reused} reused` : ""}`;
