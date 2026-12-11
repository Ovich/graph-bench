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
import { APP_STARTED_BY, type CallRecord, type RunRow } from "../records";
import { DOUBLE_WRITE_FIX, LOOKBACK_BLOCKS, MARKERS_MAX } from "./consts";
import { type ProjectCall, sharedBlocks } from "./project-calls";

export interface CachePricer {
	ofCall(call: CallRecord): CacheCall["cost"];
	ofWrite(call: CallRecord): number | null;
	effectOf(call: CallRecord): { saved: number; onWrites: number } | null;
	minimumOf(call: CallRecord): number | null;
}

const numberOf = (entry: ProjectCall) => callNumberOf(entry.call.n ?? 0);
const isSame = (a: ProjectCall, b: ProjectCall) =>
	a.run.graphId === b.run.graphId &&
	a.run.name === b.run.name &&
	a.call.seq === b.call.seq;
const lastPrefix = (entry: ProjectCall) => entry.prefixes.at(-1);

/** From the usage alone (D15); a double write is decided by its group. */
function usageOutcomeOf(entry: ProjectCall): Outcome {
	if (entry.call.state === "failed") return "failed";
	if (entry.usage.reported === "none") return "no usage";
	if (entry.usage.written > 0) return "written";
	return entry.usage.read > 0 ? "read" : "plain";
}

const firstContentOf = (entry: ProjectCall) =>
	entry.firstContentAt ?? Number.POSITIVE_INFINITY;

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

/**
 * D16: calls writing the same first marked prefix, each sent before any other's first content. The groups, each in
 * send order, the first kept `written`.
 */
function doubleWriteGroupsOf(project: ProjectCall[]): ProjectCall[][] {
	const byPrefix = new Map<string, ProjectCall[]>();
	for (const entry of project) {
		const key = entry.prefixes[0]?.hash;
		if (!key || entry.sentAt === null || usageOutcomeOf(entry) !== "written")
			continue;
		byPrefix.set(key, [...(byPrefix.get(key) ?? []), entry]);
	}
	return [...byPrefix.values()].flatMap(overlappingWritersOf);
}

interface CauseScene {
	entry: ProjectCall;
	earlier: ProjectCall[];
	minimum: number | null;
}

/** The prefix this call wrote was carried before, and every carrier's lifetime was over at this send. */
function expired({ entry, earlier }: CauseScene): boolean {
	const prefix = lastPrefix(entry);
	if (!prefix || entry.sentAt === null) return false;
	const carriers = earlier.filter((other) =>
		other.prefixes.some((carried) => carried.hash === prefix.hash),
	);
	const sentAt = entry.sentAt;
	return (
		carriers.length > 0 &&
		carriers.every((other) => (other.sentAt ?? 0) + prefix.lifetimeMs < sentAt)
	);
}

/** The same family's previous call carried a marked prefix this call matches only up to an earlier block. */
function earlierBlockChanged({ entry, earlier }: CauseScene): boolean {
	const previous = earlier
		.filter((other) => other.family === entry.family)
		.at(-1);
	const carried = previous && lastPrefix(previous);
	if (!previous || !carried) return false;
	return sharedBlocks(previous, entry) < carried.blocks;
}

function firstWrite({ entry, earlier }: CauseScene): boolean {
	const prefix = lastPrefix(entry);
	return earlier.every(
		(other) => !other.prefixes.some((carried) => carried.hash === prefix?.hash),
	);
}

/** D15's order: the causes the developer can act on first; "first write" is not a miss. */
const WRITTEN_CAUSES: [Cause, (scene: CauseScene) => boolean][] = [
	["the prefix expired", expired],
	["an earlier block changed", earlierBlockChanged],
	["first write of this prefix", firstWrite],
];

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
			return (
				WRITTEN_CAUSES.find(([, holds]) => holds(scene))?.[0] ?? "unexplained"
			);
		case "plain":
			if (!marked) return "no marker";
			return scene.minimum !== null &&
				(scene.entry.usage.input ?? 0) < scene.minimum
				? "below the model's minimum"
				: "unexplained";
	}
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
	if (!entry.run.byBench || call.sentMs === undefined) return null;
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
export function nodeMatches(path: string[], node: string | undefined): boolean {
	if (!node) return true;
	const whole = path.join("/");
	return whole === node || whole.endsWith(`/${node}`);
}

const sumOf = (values: number[]) => values.reduce((sum, v) => sum + v, 0);

export function cacheRunOf(
	run: RunRow,
	project: ProjectCall[],
	pricer: CachePricer,
	node: string | undefined,
): CacheRun {
	// an app run is captured exactly by the hook, its requests whole like a run the bench starts
	const followedLive = run.byBench || run.startedBy === APP_STARTED_BY;
	const groups = doubleWriteGroupsOf(project);
	const laterWriters = groups.flatMap((group) => group.slice(1));
	const own = project.filter(
		(entry) =>
			entry.run.graphId === run.graphId &&
			entry.run.name === run.name &&
			nodeMatches(entry.call.path, node),
	);
	const calls: CacheCall[] = own
		.sort((a, b) => (a.call.n ?? 0) - (b.call.n ?? 0))
		.map((entry) => {
			const outcome = laterWriters.some((later) => isSame(later, entry))
				? "double write"
				: usageOutcomeOf(entry);
			const scene: CauseScene = {
				entry,
				earlier: project.filter(
					(other) =>
						other.sentAt !== null &&
						entry.sentAt !== null &&
						other.sentAt < entry.sentAt,
				),
				minimum: pricer.minimumOf(entry.call),
			};
			return {
				call: numberOf(entry),
				path: entry.call.path,
				state: entry.call.state,
				outcome,
				cause: followedLive ? causeOf(scene, outcome) : null,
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
			};
		});
	const doubleWrites: DoubleWrite[] = followedLive
		? groups
				.filter((group) =>
					group.some((member) => own.some((entry) => isSame(entry, member))),
				)
				.map((group) => {
					const later = group.slice(1);
					const costs = later.map((entry) => pricer.ofWrite(entry.call));
					const priced = costs.filter((cost): cost is number => cost !== null);
					return {
						calls: group.map(numberOf),
						prefixTokens: group[0]?.usage.written ?? 0,
						writtenTwice: sumOf(later.map((entry) => entry.usage.written)),
						cost: priced.length ? sumOf(priced) : null,
						fix: DOUBLE_WRITE_FIX,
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
