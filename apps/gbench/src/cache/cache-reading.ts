// A run's cache read after the fact (cost-cache#D14–#D17): each call's outcome from its usage, its cause by one
// ordered list of tests over every call of the project sent before it, the parallel double writes, the rules its
// visible markers break. Prices through cost/.
import {
	type CacheCall,
	type CacheRule,
	type CacheRun,
	type Cause,
	callNumberOf,
	type DoubleWrite,
	type Outcome,
	type RuleBroken,
	type Timing,
} from "@graph-bench/contracts";
import type { CallRecord, RunFacts } from "../records";
import type { CallsAround, PrefixGroups } from "./calls-index";
import { LOOKBACK_BLOCKS, MARKERS_MAX } from "./consts";
import {
	followedLiveOf,
	type ProjectCall,
	sharedBlocks,
} from "./project-calls";

interface CachePricer {
	ofCall(call: CallRecord): CacheCall["cost"];
	ofWrite(call: CallRecord): number | null;
	ofMissed(call: CallRecord, tokens: number): number | null;
	effectOf(call: CallRecord): { saved: number; onWrites: number } | null;
	minimumOf(call: CallRecord): number | null;
}

const numberOf = (entry: ProjectCall) => callNumberOf(entry.call.n ?? 0);
const lastPrefix = (entry: ProjectCall) => entry.prefixes.at(-1);

/** From the usage alone (D15); a double write is decided by its group. */
function usageOutcomeOf(entry: ProjectCall): Outcome {
	if (entry.call.state === "failed") return "failed";
	if (entry.usage.reported === "none") return "no usage";
	if (entry.usage.written > 0) return "written";
	return entry.usage.read > 0 ? "read" : "plain";
}

const firstContentOf = (entry: ProjectCall) =>
	entry.firstContentAt ??
	(entry.sentAt !== null &&
	entry.call.endedMs !== undefined &&
	entry.call.sentMs !== undefined
		? entry.sentAt + entry.call.endedMs - entry.call.sentMs
		: Number.POSITIVE_INFINITY);

/** One prefix's writers, in send order, cut into the runs each sent before any earlier one's first content. */
function overlappingWritersOf(writers: ProjectCall[]): ProjectCall[][] {
	const groups: ProjectCall[][] = [];
	let group: ProjectCall[] = [];
	let firstContent = Number.POSITIVE_INFINITY;
	for (const entry of writers) {
		if ((entry.sentAt ?? 0) >= firstContent) {
			groups.push(group);
			group = [];
			firstContent = Number.POSITIVE_INFINITY;
		}
		group.push(entry);
		firstContent = Math.min(firstContent, firstContentOf(entry));
	}
	groups.push(group);
	return groups.filter((each) => each.length > 1);
}

/** Sent before it on the same model, and held by the API: its usage read or wrote a prefix. */
const isEarlier = (
	other: ProjectCall,
	entry: ProjectCall,
	around: CallsAround,
) =>
	other.sentAt !== null &&
	entry.sentAt !== null &&
	other.sentAt < entry.sentAt &&
	other.call.model === entry.call.model &&
	other.usage.read + other.usage.written > 0 &&
	!around.isSame(other, entry);

/** A marked prefix of an earlier call this one could read: same model, its writer already answering, its lifetime not over. */
const canRead = (
	entry: ProjectCall,
	other: ProjectCall,
	hash: string,
	around: CallsAround,
) =>
	isEarlier(other, entry, around) &&
	firstContentOf(other) <= (entry.sentAt ?? 0) &&
	other.prefixes.some(
		(carried) =>
			carried.hash === hash &&
			(other.sentAt ?? 0) + carried.lifetimeMs >= (entry.sentAt ?? 0),
	);

/** The prefixes the call's write holds: past the longest one it could read, every one when it read nothing. */
function writtenPrefixesOf(entry: ProjectCall, around: CallsAround) {
	if (usageOutcomeOf(entry) !== "written") return [];
	if (entry.usage.read === 0) return entry.prefixes;
	const kept = around.written.get(entry);
	if (kept) return kept;
	// only a call carrying the same prefix on the same model can be the one it read from (`canRead`)
	const read = entry.prefixes.findLastIndex((prefix) =>
		around
			.carrying(entry.call.model, prefix.hash)
			.some((other) => canRead(entry, other, prefix.hash, around)),
	);
	// it read what no recorded call explains (another client's, a tool set): only its longest part is surely written
	const written =
		read < 0 ? entry.prefixes.slice(-1) : entry.prefixes.slice(read + 1);
	around.written.set(entry, written);
	return written;
}

/** The parallel writes of one prefix: its writers, in the groups they overlap in. */
function groupsOfPrefix(
	model: string | undefined,
	hash: string,
	around: CallsAround,
): PrefixGroups {
	const key = `${model}:${hash}`;
	const kept = around.groups.get(key);
	if (kept) return kept;
	// a nested run's call is held by the runs above it too: one writer, never two in parallel
	const writers = around
		.once(around.carrying(model, hash))
		.filter(
			(entry) =>
				entry.sentAt !== null &&
				writtenPrefixesOf(entry, around).some((each) => each.hash === hash),
		);
	const found = {
		first: writers[0] ? around.placeOf(writers[0]) : 0,
		groups: overlappingWritersOf(writers),
	};
	around.groups.set(key, found);
	return found;
}

/** Whether the group holds the call, by this run's record of it or another's. */
const isIn = (group: ProjectCall[], entry: ProjectCall, around: CallsAround) =>
	group.some((each) => around.isSame(each, entry));

/** Whether the call is in a parallel write of a longer prefix than `blocks`. */
const isInLonger = (entry: ProjectCall, blocks: number, around: CallsAround) =>
	writtenPrefixesOf(entry, around).some(
		(prefix) =>
			prefix.blocks > blocks &&
			groupsOfPrefix(entry.call.model, prefix.hash, around).groups.some(
				(group) => isIn(group, entry, around),
			),
	);

/**
 * D16 (F5): calls writing the same marked prefix, each sent before any other's first content, whether or not they
 * read a shorter one first. The groups `own` are in, the longest prefix first, each in send order, the first kept
 * `written`; a group held by a longer prefix's is dropped.
 */
function doubleWriteGroupsOf(
	own: readonly ProjectCall[],
	around: CallsAround,
): ProjectCall[][] {
	const found = new Map<ProjectCall[], { blocks: number; first: number }>();
	for (const entry of own) {
		if (entry.sentAt === null) continue;
		for (const { hash, blocks } of writtenPrefixesOf(entry, around)) {
			const { first, groups } = groupsOfPrefix(entry.call.model, hash, around);
			for (const group of groups)
				if (isIn(group, entry, around)) found.set(group, { blocks, first });
		}
	}
	const placeOf = (group: ProjectCall[]) =>
		around.placeOf(group[0] as ProjectCall);
	return [...found]
		.filter(([group, { blocks }]) =>
			group.slice(1).some((entry) => !isInLonger(entry, blocks, around)),
		)
		.sort(
			([one, a], [other, b]) =>
				b.blocks - a.blocks ||
				a.first - b.first ||
				placeOf(one) - placeOf(other),
		)
		.map(([group]) => around.once(group, own));
}

/** The part of a call's write its group wrote too: the whole of it, or a share by characters (`approximate`). */
function sharedWriteOf(
	entry: ProjectCall,
	group: ProjectCall[],
	around: CallsAround,
) {
	const written = writtenPrefixesOf(entry, around);
	const shared = written.findLast((prefix) =>
		group.every((other) => other.prefixes.some((p) => p.hash === prefix.hash)),
	);
	const last = written.at(-1);
	const tokens = entry.usage.written;
	if (!shared || !last || shared === last)
		return { tokens, share: 1, approximate: false };
	const first = written[0] as (typeof written)[number];
	const from = entry.prefixes[entry.prefixes.indexOf(first) - 1]?.blocks ?? 0;
	const share =
		charsOf(entry, from, shared.blocks) /
		Math.max(1, charsOf(entry, from, last.blocks));
	return { tokens: Math.round(tokens * share), share, approximate: true };
}

interface CauseScene {
	entry: ProjectCall;
	around: CallsAround;
	minimum: number | null;
}

/** The longest earlier prefix still whole in this request, carried before,, whose every carrier's lifetime was over at this send: its last carrier, and its blocks. */
function expired({ entry, around }: CauseScene) {
	const sentAt = entry.sentAt;
	if (sentAt === null) return undefined;
	for (const [at, hash] of [...entry.hashes.entries()].reverse()) {
		const carriers = around
			.carrying(entry.call.model, hash)
			.filter((other) => isEarlier(other, entry, around));
		const isOver = () =>
			carriers.every((other) =>
				other.prefixes.every(
					(carried) =>
						carried.hash !== hash ||
						(other.sentAt ?? 0) + carried.lifetimeMs < sentAt,
				),
			);
		const last = carriers.at(-1);
		if (last) return isOver() ? { last, blocks: at + 1 } : undefined;
	}
	return undefined;
}

/** Both say their parallel copy, in this run (every run gives its copies new ids), and it differs. */
const otherCopy = (a: ProjectCall, b: ProjectCall) =>
	a.copy !== undefined &&
	b.copy !== undefined &&
	a.run.name === b.run.name &&
	a.run.graphId === b.run.graphId &&
	a.copy !== b.copy;

/**
 * The family's earlier call this one continues: the one it shares the most blocks with, the newest on a tie, never
 * a sibling of the same step (a fan-out's workers differ by design), nor, when both say theirs, another parallel
 * copy's. Parallel loops each meet their own last turn.
 */
function previousOf({ entry, around }: CauseScene) {
	let best: ProjectCall | undefined;
	let bestShared = -1;
	for (const other of around.ofFamily(entry.family)) {
		if (
			!isEarlier(other, entry, around) ||
			(other.run.name === entry.run.name &&
				other.call.step === entry.call.step) ||
			otherCopy(other, entry)
		)
			continue;
		const shared = sharedBlocks(other, entry);
		if (shared >= bestShared) {
			best = other;
			bestShared = shared;
		}
	}
	return best;
}

/** `later` carries on from `from`: it shares all of the marked prefix `from` carried. */
const continues = (later: ProjectCall, from: ProjectCall) =>
	sharedBlocks(from, later) >=
	(lastPrefix(from)?.blocks ?? Number.POSITIVE_INFINITY);

/** `ranSideBySide`, worked out once per node and run. */
function sideBySide(scene: CauseScene): boolean {
	const { entry, around } = scene;
	const key = `${entry.run.graphId}/${entry.run.name}/${entry.family}`;
	const known = around.sideBySide.get(key);
	if (known !== undefined) return known;
	const found = ranSideBySide(scene);
	around.sideBySide.set(key, found);
	return found;
}

/**
 * The node ran in turns of parallel copies in this run: a call carries on from an earlier one past a call between
 * them that does not. Then, with no copy ids to tell them apart, which call came before this one is a guess.
 */
function ranSideBySide({ entry, around }: CauseScene): boolean {
	const own = around
		.ofRun(entry.run)
		.filter((other) => other.family === entry.family);
	return own.some((later, at) => {
		const from = own.slice(0, at).findLast((other) => continues(later, other));
		return (
			from !== undefined &&
			own
				.slice(own.indexOf(from) + 1, at)
				.some((between) => !continues(between, from))
		);
	});
}

/** The call this one continues carried a marked prefix this call matches only up to an earlier block. */
function earlierBlockChanged(scene: CauseScene): boolean {
	const previous = previousOf(scene);
	const carried = previous && lastPrefix(previous);
	if (!previous || !carried) return false;
	return sharedBlocks(previous, scene.entry) < carried.blocks;
}

/** The first block that differs from the same family's previous call. */
function changedBlockOf(scene: CauseScene): string | undefined {
	const previous = previousOf(scene);
	return (
		previous && scene.entry.blocks[sharedBlocks(previous, scene.entry)]?.address
	);
}

function firstWrite({ entry, around }: CauseScene): boolean {
	const prefix = lastPrefix(entry);
	return !(
		prefix &&
		around
			.carrying(entry.call.model, prefix.hash)
			.some((other) => isEarlier(other, entry, around))
	);
}

/** D15's order: the causes the developer can act on first; "first write" is not a miss. */
const WRITTEN_CAUSES: [Cause, (scene: CauseScene) => boolean][] = [
	["the prefix expired", (scene) => expired(scene) !== undefined],
	["an earlier block changed", earlierBlockChanged],
	["first write of this prefix", firstWrite],
];

/** A changed block is said only when the call before this one is certain: its copy known, or the node never ran side by side. */
function writtenCauseOf(scene: CauseScene): Cause {
	const cause = WRITTEN_CAUSES.find(([, holds]) => holds(scene))?.[0];
	if (cause !== "an earlier block changed") return cause ?? "unexplained";
	const previous = previousOf(scene);
	const copyKnown =
		previous &&
		scene.entry.copy &&
		previous.run.name === scene.entry.run.name &&
		previous.copy;
	return copyKnown || !sideBySide(scene) ? cause : "unexplained";
}

function causeOf(scene: CauseScene, outcome: Outcome): Cause | null {
	const marked = scene.entry.markers.length > 0;
	switch (outcome) {
		case "read":
		case "failed":
		case "no usage":
			return marked || outcome !== "read"
				? null
				: "markers set below LangChain: not visible";
		case "double write":
			return "a parallel call wrote the same prefix";
		case "written":
			if (!marked) return "markers set below LangChain: not visible";
			return writtenCauseOf(scene);
		case "plain":
			if (!marked) return "no marker";
			return scene.minimum !== null &&
				(scene.entry.usage.input ?? 0) < scene.minimum
				? "below the model's minimum"
				: "unexplained";
	}
}

const charsOf = (entry: ProjectCall, from: number, to: number) =>
	sumOf(entry.blocks.slice(from, to).map((block) => block.chars));

/**
 * The tokens the call wrote that an earlier one had put in the cache: all it holds in common with a parallel writer; else
 * what the earlier call left there, whole when a block changed before it, as far as this request goes on alike when it
 * expired (by characters, where that is inside its prefix).
 */
function missedOf(
	scene: CauseScene,
	cause: Cause | null,
	parallel: ProjectCall[] | undefined,
): number {
	const { entry, around } = scene;
	if (parallel) return sharedWriteOf(entry, parallel, around).tokens;
	const over = cause === "the prefix expired" ? expired(scene) : undefined;
	const earlier =
		over?.last ??
		(cause === "an earlier block changed" ? previousOf(scene) : undefined);
	if (!earlier) return 0;
	const whole = lastPrefix(earlier)?.blocks ?? 0;
	const share = over
		? charsOf(earlier, 0, over.blocks) / Math.max(1, charsOf(earlier, 0, whole))
		: 1;
	const left = (earlier.usage.read + earlier.usage.written) * share;
	return Math.round(
		Math.min(entry.usage.written, Math.max(0, left - entry.usage.read)),
	);
}

/** D17, as found in the call's visible markers. */
function rulesOf(entry: ProjectCall): RuleBroken[] {
	const call = numberOf(entry);
	const markers = entry.markers;
	const broken: { rule: CacheRule; found: string }[] = [];
	if (markers.length > MARKERS_MAX)
		broken.push({
			rule: "more than four markers",
			found: `${markers.length} markers`,
		});
	const firstFiveMin = markers.findIndex((marker) => marker.ttl === "5m");
	if (
		firstFiveMin >= 0 &&
		markers.slice(firstFiveMin).some((marker) => marker.ttl === "1h")
	)
		broken.push({
			rule: "a 1 h marker after a 5 min one",
			found: `1h at block ${markers.findLast((marker) => marker.ttl === "1h")?.block}, 5m at block ${markers[firstFiveMin]?.block}`,
		});
	const far = markers.find(
		(marker, i) =>
			i > 0 && marker.block - (markers[i - 1]?.block ?? 0) > LOOKBACK_BLOCKS,
	);
	if (far)
		broken.push({
			rule: "a marker past the 20-block lookback",
			found: `a marker ${far.block - (markers[markers.indexOf(far) - 1]?.block ?? 0)} blocks after the previous`,
		});
	return broken.map((found) => ({ call, ...found }));
}

function timingOf(entry: ProjectCall): Timing | null {
	const call = entry.call;
	if (!followedLiveOf(entry.run) || call.sentMs === undefined) return null;
	return {
		sentMs: call.sentMs,
		...(call.firstContentMs === undefined
			? {}
			: { firstContentMs: call.firstContentMs }),
		...(call.firstThinkingMs === undefined
			? {}
			: { firstThinkingMs: call.firstThinkingMs }),
		...(call.firstTextMs === undefined
			? {}
			: { firstTextMs: call.firstTextMs }),
		...(call.endedMs === undefined ? {} : { endedMs: call.endedMs }),
	};
}

/** Whether a node path is the one asked: its whole path with `/`, or one node's name ending it. */
function nodeMatches(path: string[], node: string | undefined): boolean {
	if (!node) return true;
	const whole = path.join("/");
	return whole === node || whole.endsWith(`/${node}`);
}

const sumOf = (values: number[]) => values.reduce((sum, v) => sum + v, 0);

export function cacheRunOf(
	run: RunFacts,
	around: CallsAround,
	pricer: CachePricer,
	node: string | undefined,
): CacheRun {
	// an app run is captured exactly by the hook, its requests whole like a run the bench starts
	const followedLive = followedLiveOf(run);
	const own = around
		.ofRun(run)
		.filter((entry) => nodeMatches(entry.call.path, node));
	const groups = doubleWriteGroupsOf(own, around);
	const laterWriters = new Set(groups.flatMap((group) => group.slice(1)));
	const calls: CacheCall[] = own
		.sort((a, b) => (a.call.n ?? 0) - (b.call.n ?? 0))
		.map((entry) => {
			const outcome = laterWriters.has(entry)
				? "double write"
				: usageOutcomeOf(entry);
			const scene: CauseScene = {
				entry,
				around,
				minimum: pricer.minimumOf(entry.call),
			};
			const cause = followedLive ? causeOf(scene, outcome) : null;
			const changedBlock =
				cause === "an earlier block changed"
					? changedBlockOf(scene)
					: undefined;
			const missed = missedOf(
				scene,
				cause,
				groups.find((group) => group.indexOf(entry) > 0),
			);
			return {
				call: numberOf(entry),
				path: entry.call.path,
				state: entry.call.state,
				outcome,
				cause,
				...(changedBlock ? { changedBlock } : {}),
				...(outcome === "failed" && entry.call.error
					? { error: entry.call.error }
					: {}),
				input: entry.usage.reported === "none" ? null : entry.usage.input,
				// V3-4: no usage reported (a failed call): missing, never 0
				...(entry.usage.reported === "none"
					? { read: null, written: null, plain: null }
					: {
							read: entry.usage.read,
							written: entry.usage.written,
							plain: entry.usage.plain,
						}),
				blocks: followedLive
					? entry.blocks.map(({ address, role, type, chars }) => ({
							address,
							role,
							type,
							chars,
						}))
					: [],
				markers: followedLive ? entry.markers : [],
				timing: timingOf(entry),
				cost: pricer.ofCall(entry.call),
				split: entry.usage.split,
				...(missed
					? { missed, missedCost: pricer.ofMissed(entry.call, missed) }
					: {}),
			};
		});
	const doubleWrites: DoubleWrite[] = followedLive
		? groups.map((group) => {
				const writes = group.map((entry) =>
					sharedWriteOf(entry, group, around),
				);
				const costs = group.slice(1).map((entry, i) => {
					const cost = pricer.ofWrite(entry.call);
					return cost === null ? null : cost * (writes[i + 1]?.share ?? 1);
				});
				const priced = costs.filter((cost): cost is number => cost !== null);
				const approximate = writes.some((write) => write.approximate);
				return {
					calls: group.map(numberOf),
					addresses: group.map(
						(entry) =>
							`${entry.run.graphId}/${entry.run.name}/${numberOf(entry)}`,
					),
					prefixTokens: writes[0]?.tokens ?? 0,
					writtenTwice: sumOf(writes.slice(1).map((write) => write.tokens)),
					cost: priced.length ? sumOf(priced) : null,
					...(approximate ? { approximate } : {}),
				};
			})
		: [];
	const input = sumOf(calls.map((call) => call.input ?? 0));
	const read = sumOf(calls.map((call) => call.read ?? 0));
	const costs = calls.flatMap((call) =>
		call.cost.cost === null ? [] : [call.cost.cost],
	);
	const effects = own.flatMap((entry) => {
		const effect = pricer.effectOf(entry.call);
		return effect ? [effect] : [];
	});
	return {
		share: input > 0 ? read / input : null,
		read,
		written: sumOf(calls.map((call) => call.written ?? 0)),
		plain: sumOf(calls.map((call) => call.plain ?? 0)),
		cost: calls.length === 0 ? 0 : costs.length ? sumOf(costs) : null,
		saved: effects.length ? sumOf(effects.map((e) => e.saved)) : null,
		onWrites: effects.length ? sumOf(effects.map((e) => e.onWrites)) : null,
		followedLive,
		calls,
		doubleWrites,
		rulesBroken: own.flatMap(rulesOf),
	};
}
