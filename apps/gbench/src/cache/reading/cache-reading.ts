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
import type { CallRecord, RunFacts } from "../../records/reader";
import type { CallsAround, PrefixGroups } from "./calls-index";
import { LOOKBACK_BLOCKS, MARKERS_MAX, PREFIX_LIFETIME_MS } from "./consts";
import {
	followedLiveOf,
	type ProjectCall,
	sharedBlocks,
} from "./project-calls";

/** The tokens of a call an earlier one had put in the cache: of those it wrote, and of those it sent uncached. */
interface Missed {
	written: number;
	plain: number;
	/** Shared out by length: only a part of what it sent was. */
	approximate: boolean;
}

interface CachePricer {
	ofCall(call: CallRecord): CacheCall["cost"];
	ofWrite(call: CallRecord): number | null;
	ofMissed(
		call: CallRecord,
		missed: Pick<Missed, "written" | "plain">,
	): number | null;
	/** What writing that many of its tokens for 1 h costs over 5 min. */
	ofLongerWrite(call: CallRecord, tokens: number): number | null;
	effectOf(call: CallRecord): { saved: number; onWrites: number } | null;
	minimumOf(call: CallRecord): number | null;
}

const numberOf = (entry: ProjectCall) => callNumberOf(entry.call.n ?? 0);
const addressOf = (entry: ProjectCall) =>
	`${entry.run.graphId}/${entry.run.name}/${numberOf(entry)}`;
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

/** Whether an earlier call left this beginning of the request in the cache, still there and readable at its send. */
const isReadable = (entry: ProjectCall, hash: string, around: CallsAround) =>
	around
		.carrying(entry.call.model, hash)
		.some((other) => canRead(entry, other, hash, around));

/** How many blocks the call read: the longest beginning it could; undefined when no recorded call explains what it read. */
function readToOf(entry: ProjectCall, around: CallsAround): number | undefined {
	if (entry.usage.read === 0) return 0;
	if (around.readTo.has(entry)) return around.readTo.get(entry);
	const last = entry.hashes.findLastIndex((hash) =>
		isReadable(entry, hash, around),
	);
	const readTo = last < 0 ? undefined : last + 1;
	around.readTo.set(entry, readTo);
	return readTo;
}

/** The prefixes the call's write holds: past what it read; only its longest is surely written when that is not known. */
function writtenPrefixesOf(entry: ProjectCall, around: CallsAround) {
	if (usageOutcomeOf(entry) !== "written") return [];
	const readTo = readToOf(entry, around);
	return readTo === undefined
		? entry.prefixes.slice(-1)
		: entry.prefixes.filter((prefix) => prefix.blocks > readTo);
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

/** The part of what a call did not read whose blocks `isSame` holds for: the whole of it, or a share by characters (`approximate`). */
function partOfSent(
	entry: ProjectCall,
	around: CallsAround,
	isSame: (at: number) => boolean,
	isFrontSame = true,
): Missed & { share: number } {
	const { usage, blocks, front } = entry;
	const end = lastPrefix(entry)?.blocks ?? 0;
	const readTo = readToOf(entry, around);
	const charsIn = (from: number, to: number, keep = (_: number) => true) =>
		sumOf(
			blocks
				.slice(from, to)
				.map((block, at) => (keep(from + at) ? block.chars : 0)),
		);
	// the front holds no marker of its own: it is the same with the first block, or not at all
	const ahead = readTo ? 0 : front.chars;
	const all = ahead + charsIn(readTo ?? 0, end);
	const alike =
		(isFrontSame && isSame(0) ? ahead : 0) + charsIn(readTo ?? 0, end, isSame);
	const share = all ? alike / all : 0;
	// not known where its read ends: what is the same of all it holds, less what it read
	const written =
		readTo === undefined
			? Math.max(0, (usage.read + usage.written) * share - usage.read)
			: usage.written * share;
	const tail = charsIn(end, blocks.length);
	const tailShare = tail ? charsIn(end, blocks.length, isSame) / tail : 0;
	return {
		written: Math.round(written),
		plain: Math.round(usage.plain * tailShare),
		share,
		approximate: [share, tailShare].some((each) => each > 0 && each < 1),
	};
}

/** The part of a call's write its group wrote too. */
function sharedWriteOf(
	entry: ProjectCall,
	group: ProjectCall[],
	around: CallsAround,
) {
	const written = writtenPrefixesOf(entry, around);
	const shared = written.findLast((prefix) =>
		group.every((other) => other.prefixes.some((p) => p.hash === prefix.hash)),
	);
	return partOfSent(
		entry,
		around,
		(at) => at < (shared?.blocks ?? Number.POSITIVE_INFINITY),
	);
}

interface CauseScene {
	entry: ProjectCall;
	around: CallsAround;
	minimum: number | null;
}

/** The longest earlier prefix still whole in this request, when every carrier's lifetime was over at this send, and the last to carry it. */
function expired({
	entry,
	around,
}: Pick<CauseScene, "entry" | "around">):
	| { last: ProjectCall; hash: string }
	| undefined {
	const sentAt = entry.sentAt;
	if (sentAt === null) return undefined;
	for (const hash of entry.hashes.toReversed()) {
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
		if (last) return isOver() ? { last, hash } : undefined;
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
	const carried =
		previous?.prefixes.findLast((prefix) => !prefix.moves) ??
		(previous && lastPrefix(previous));
	if (!previous || !carried) return false;
	return sharedBlocks(previous, scene.entry) < carried.blocks;
}

/** The first thing that differs from the same family's previous call: what stands ahead of the blocks, else a block. */
function changedBlockOf(scene: CauseScene): string | undefined {
	const { entry } = scene;
	const previous = previousOf(scene);
	if (!previous) return undefined;
	if (previous.front.tools !== entry.front.tools) return "tools";
	if (previous.front.format !== entry.front.format)
		return "output_config.format";
	const block = entry.blocks[sharedBlocks(previous, entry)];
	if (block?.role !== "system") {
		const { toolChoice, thinking, effort } = entry.settings;
		if (previous.settings.toolChoice !== toolChoice) return "tool_choice";
		if (previous.settings.thinking !== thinking) return "thinking";
		if (previous.settings.effort !== effort) return "output_config.effort";
	}
	return block?.address;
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

/** The earlier call a cause is told against. */
function comparedWith(
	scene: CauseScene,
	cause: Cause | null,
): ProjectCall | undefined {
	switch (cause) {
		case "the prefix expired":
			return expired(scene)?.last;
		case "an earlier block changed":
		case "no marker":
			return previousOf(scene);
		default:
			return undefined;
	}
}

/** Whether what an earlier call put in the cache was there to read at this send, or would have been with the longest lifetime. */
function couldBeThere(
	{ entry, around }: CauseScene,
	cause: Cause | null,
	earlier: ProjectCall,
): boolean {
	if (cause === "the prefix expired")
		return (
			(entry.sentAt ?? 0) - (earlier.sentAt ?? 0) <= PREFIX_LIFETIME_MS["1h"]
		);
	return earlier.prefixes.some(({ hash }) =>
		around
			.carrying(entry.call.model, hash)
			.some((other) => canRead(entry, other, hash, around)),
	);
}

/**
 * What the call wrote, or sent uncached, that `earlier` had already put in the cache, the same content: each block that
 * one's marked prefix holds too, wherever it stands. A block that changed, and new text, are not missed.
 */
function missedOf(
	scene: CauseScene,
	cause: Cause | null,
	earlier: ProjectCall,
): Missed | undefined {
	if (!couldBeThere(scene, cause, earlier)) return undefined;
	const { entry, around } = scene;
	const cached = earlier.contents.slice(0, lastPrefix(earlier)?.blocks ?? 0);
	const same = entry.contents.map((content) => {
		const at = cached.indexOf(content);
		// each of its blocks stands for one here: a text sent twice was cached once
		if (at >= 0) cached.splice(at, 1);
		return at >= 0;
	});
	return partOfSent(
		entry,
		around,
		(at) => same[at] ?? false,
		earlier.front.tools === entry.front.tools &&
			earlier.front.format === entry.front.format,
	);
}

/**
 * What a 1 h cache would have saved on calls whose prefix had expired: their tokens read instead of written, less the
 * dearer write of those beginnings in every call that would still have written them; null when one has no price.
 */
export function savedWithAnHourOf(
	calls: { entry: ProjectCall; tokens: number }[],
	around: CallsAround,
	pricer: Pick<CachePricer, "ofMissed" | "ofLongerWrite">,
): number | null {
	const keyOf = (entry: ProjectCall, hash: string) =>
		`${entry.call.model}:${hash}`;
	const beginnings = new Set<string>();
	const writers: ProjectCall[] = [];
	for (const { entry } of calls) {
		const hash = expired({ entry, around })?.hash;
		if (!hash || beginnings.has(keyOf(entry, hash))) continue;
		beginnings.add(keyOf(entry, hash));
		writers.push(...around.carrying(entry.call.model, hash));
	}
	const longerWrites = around.once([...new Set(writers)]).map((entry) => {
		const until = entry.prefixes.findLast(({ hash }) =>
			beginnings.has(keyOf(entry, hash)),
		)?.blocks;
		const held = entry.hashes.findLastIndex((hash) =>
			around
				.carrying(entry.call.model, hash)
				.some((other) => couldReadWithAnHour(entry, other, around)),
		);
		const { written } = partOfSent(
			entry,
			around,
			(at) => at > held && at < (until ?? 0),
		);
		return written ? pricer.ofLongerWrite(entry.call, written) : 0;
	});
	const saved = calls.map(({ entry, tokens }) =>
		pricer.ofMissed(entry.call, { written: tokens, plain: 0 }),
	);
	return [...saved, ...longerWrites].includes(null)
		? null
		: sumOf(saved.map(Number)) - sumOf(longerWrites.map(Number));
}

const couldReadWithAnHour = (
	entry: ProjectCall,
	other: ProjectCall,
	around: CallsAround,
) =>
	isEarlier(other, entry, around) &&
	firstContentOf(other) <= (entry.sentAt ?? 0) &&
	(entry.sentAt ?? 0) - (other.sentAt ?? 0) <= PREFIX_LIFETIME_MS["1h"];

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

/** The tokens of these calls a cache had held until it expired. */
export const expiredTokensOf = (calls: CacheCall[]) => ({
	tokens: sumOf(calls.map((call) => call.expired ?? 0)),
	...(calls.some((call) => call.expiredIsEstimate)
		? { isEstimate: true as const }
		: {}),
});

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
	const expiredCalls: { entry: ProjectCall; tokens: number }[] = [];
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
			const parallel = groups.find((group) => group.indexOf(entry) > 0);
			const earlier = parallel?.[0] ?? comparedWith(scene, cause);
			const missed = parallel
				? sharedWriteOf(entry, parallel, around)
				: earlier && missedOf(scene, cause, earlier);
			const tokens = missed ? missed.written + missed.plain : 0;
			// a beginning under the model's minimum is never read
			const isMissed =
				tokens > 0 && entry.usage.read + tokens >= (scene.minimum ?? 0);
			if (isMissed && cause === "the prefix expired")
				expiredCalls.push({ entry, tokens });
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
				markers: followedLive
					? entry.markers.map(({ block, ttl }) => ({ block, ttl }))
					: [],
				timing: timingOf(entry),
				cost: pricer.ofCall(entry.call),
				split: entry.usage.split,
				...(earlier && (isMissed || cause !== "no marker")
					? { missedFrom: addressOf(earlier) }
					: {}),
				...(missed && isMissed && cause === "the prefix expired"
					? {
							expired: tokens,
							...(missed.approximate ? { expiredIsEstimate: true } : {}),
						}
					: {}),
				...(missed && isMissed && cause !== "the prefix expired"
					? {
							missed: tokens,
							missedCost: pricer.ofMissed(entry.call, missed),
							...(missed.approximate ? { missedIsEstimate: true } : {}),
						}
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
					addresses: group.map(addressOf),
					prefixTokens: writes[0]?.written ?? 0,
					writtenTwice: sumOf(writes.slice(1).map((write) => write.written)),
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
		...(expiredCalls.length
			? {
					expired: {
						...expiredTokensOf(calls),
						saved: savedWithAnHourOf(expiredCalls, around, pricer),
					},
				}
			: {}),
		doubleWrites,
		rulesBroken: own.flatMap(rulesOf),
	};
}
