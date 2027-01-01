// The outermost runs of a time range with their calls, read together and kept: what the Runs page's views are made from.
// Each run's rows are today's (`CallReading.rows`, `CacheReading.ofRun`'s reading), read once per change of them; a range asked again
// reads only the runs that moved, and those whose cache the moved ones may explain. A long range is read in slices, so a
// command never waits for it (rule 0f).
import {
	type CacheCall,
	type CacheRun,
	type CallRow,
	type RangeRun,
	shownStatusOf,
} from "@graph-bench/contracts";
import { CacheReading } from "../../cache/reading";
import { CallReading } from "../../calls/reading";
import { CostReading } from "../../cost/reading";
import { workSlices } from "../../lib/work-slices";
import {
	memoryOf,
	type NestedEntry,
	type RecordsReader,
	type RowMarks,
	type RunFacts,
	type RunRecorded,
} from "../../records/reader";
import {
	INTERRUPT_CHARS,
	RANGE_RUNS_KEPT_MOST,
	RANGES_KEPT_MOST,
	RUN_SETTLES_MS,
} from "./consts";
import { codeOfRun } from "./run-code";

/** `from` in the range, `to` not; ISO, as the records write a run's start. */
export interface Between {
	from: string;
	to: string;
}

/** An outermost run as a range answers it. */
export interface RangeRunRead {
	run: RangeRun;
	facts: RunFacts;
	/** Every run it called, at any depth, oldest first. */
	nested: RunFacts[];
	rows: CallRow[];
	/** Its cache as last read, each call's blocks joined between its markers. */
	cache?: CacheRun;
	/** What each view made of it, with the run's stamp then (`keptOf`). */
	views: Map<string, { stamp: string; made: unknown }>;
	/** The read that last found something of it moved. */
	movedAt: number;
}

/** What a view makes of a run, made once per change of it. */
export function keptOf<Made>(
	{ run, views }: RangeRunRead,
	view: string,
	make: () => Made,
): Made {
	const held = views.get(view);
	if (held?.stamp === run.stamp) return held.made as Made;
	const made = make();
	views.set(view, { stamp: run.stamp, made });
	// one that failed is made again when asked again
	if (made instanceof Promise) made.catch(() => views.delete(view));
	return made;
}

interface KeptRun extends RangeRunRead {
	/** What its rows and its nested runs' stood at. */
	moves: string;
	prices: string;
	/** Its rows without their cache and cost. */
	plain: CallRow[];
	/** The read its cache was last known good at. */
	cacheAt: number;
}

/** A run's own rows as last seen, and the time it was under way: what moves may move the caches near it. */
interface SeenRun {
	run: RunFacts;
	/** Its row, as one string. */
	facts: string;
	recorded: RunRecorded;
	movedAt: number;
	/** The read its calls, its start or its end last moved at: what a cache near it is read against. */
	callsMovedAt: number;
	/** Looked at each read until then (epoch ms); later only when a row was added to it, or a purge took some of any run's. */
	settlesAt: number;
	forgotten: number;
	/** The latest it was seen under way; undefined while it runs. */
	until: string | undefined;
}

/** A range as read, `at` the read that made it. */
export interface RangeRead {
	at: number;
	runs: RangeRunRead[];
}

interface RangeMemory {
	/** Tells this process's reads from an earlier one's: a stamp of that one asks for everything. */
	name: string;
	reads: number;
	seen: Map<string, SeenRun>;
	/** The newest rows at the last read. */
	rows: RowMarks | undefined;
	/** By address. */
	kept: Map<string, KeptRun>;
	/** Deleted runs, and the read that missed them. */
	gone: Map<string, { startedAt: string; at: number }>;
	/** Each range as last read, and what the records stood at. */
	ranges: Map<string, RangeRead & { mark: string }>;
	/** One read at a time: the page asks a view and its frame at once, the second finds the first's. */
	turn: Promise<unknown>;
}

const newMemory = (): RangeMemory => ({
	name: Date.now().toString(36),
	reads: 0,
	seen: new Map(),
	rows: undefined,
	kept: new Map(),
	gone: new Map(),
	ranges: new Map(),
	turn: Promise.resolve(),
});

export const rangeMemoryOf = (records: RecordsReader): RangeMemory =>
	memoryOf(records, "range", newMemory);

const addressOf = (run: { graphId: string; name: string }) =>
	`${run.graphId}/${run.name}`;

/** An outermost run and every run it called, at any depth, oldest first. */
interface RunTree {
	outer: RunFacts;
	nested: RunFacts[];
}

/** The trees of the runs started in the range, the newest first: a run nested in one that began before it is that one's. */
export function treesBetween(
	records: RecordsReader,
	heads: RunFacts[],
	{ from, to }: Between,
): RunTree[] {
	const entries = records.range.entriesBetween(from, to);
	const byEntry = new Map(entries.map((each) => [each.entry, each]));
	const entryOfRun = new Map<string, NestedEntry>();
	for (const each of entries)
		if (!entryOfRun.has(each.runId) || !each.parentEntry)
			entryOfRun.set(each.runId, each);
	const byId = new Map<string, RunFacts | undefined>(
		heads.map((run) => [run.runId, run]),
	);
	const runOf = (runId: string) => {
		if (!byId.has(runId)) byId.set(runId, records.runs.factsOfRunId(runId));
		return byId.get(runId);
	};
	const outermostOf = (run: RunFacts): RunFacts => {
		let at = run;
		for (const seen = new Set([run.runId]); ; seen.add(at.runId)) {
			const parent = entryOfRun.get(at.runId)?.parentEntry;
			const above = parent && byEntry.get(parent)?.runId;
			const outer = above && !seen.has(above) ? runOf(above) : undefined;
			if (!outer) return at;
			at = outer;
		}
	};
	const trees = new Map<string, RunTree>();
	for (const run of heads)
		if (run.startedAt >= from && run.startedAt < to && outermostOf(run) === run)
			trees.set(run.runId, { outer: run, nested: [] });
	for (const runId of entryOfRun.keys()) {
		const run = runOf(runId);
		const outer = run && outermostOf(run);
		if (outer && outer !== run) trees.get(outer.runId)?.nested.push(run);
	}
	for (const { nested } of trees.values())
		nested.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
	return [...trees.values()];
}

/** The interrupt as the divider says it: a long payload cut. */
function interruptOf({ interrupt }: RunFacts): unknown {
	const said = JSON.stringify(interrupt?.payload) ?? "";
	return said.length > INTERRUPT_CHARS
		? { ...interrupt, payload: `${said.slice(0, INTERRUPT_CHARS)}…` }
		: interrupt;
}

/** Every call a lab was made from, by its run's address. */
function labCallsOf(records: RecordsReader): Map<string, Set<string>> {
	const calls = new Map<string, Set<string>>();
	for (const { source } of records.labs.list()) {
		if (source.from !== "call") continue;
		const run = source.address.split("/").slice(0, 2).join("/");
		calls.set(run, (calls.get(run) ?? new Set()).add(source.address));
	}
	return calls;
}

/** A call's blocks up to each marker as one, at the marker's address: the bar's places and lengths are the same. */
function joinedBlocksOf(call: CacheCall): CacheCall {
	const ends = [
		...new Set([
			...call.markers.map(({ block }) => block),
			call.blocks.length - 1,
		]),
	].sort((a, b) => a - b);
	return {
		...call,
		blocks: ends.flatMap((end, at) => {
			const last = call.blocks[end];
			const joined = call.blocks.slice((ends[at - 1] ?? -1) + 1, end + 1);
			const chars = joined.reduce((sum, { chars }) => sum + chars, 0);
			return last ? [{ ...last, chars }] : [];
		}),
		markers: call.markers.map((marker) => ({
			...marker,
			block: ends.indexOf(marker.block),
		})),
	};
}

/** One read of a range: what moved since the last is read, the rest is as kept. */
class RangeReading {
	private readonly at: number;
	private readonly pause = workSlices();
	private readonly prices: string;
	private readonly labCalls: Map<string, Set<string>>;

	constructor(
		private readonly records: RecordsReader,
		private readonly memory: RangeMemory,
		private readonly between: Between,
	) {
		this.at = ++memory.reads;
		this.prices = CostReading.pricesStamp(records.project.folder);
		this.labCalls = labCallsOf(records);
	}

	async read(): Promise<RangeRead> {
		const { from, to } = this.between;
		const windowFrom = from && CacheReading.windowOf({ startedAt: from }).from;
		const heads = this.records.runs.headsBetween(windowFrom, to);
		await this.pause();
		const trees = treesBetween(this.records, heads, this.between);
		const ends = trees
			.map(({ outer }) => CacheReading.windowOf(outer).to)
			.sort();
		const last = ends.at(-1) ?? "";
		// a run that outlived the range is read against those that began after it
		const near =
			last > to ? this.records.runs.headsBetween(windowFrom, last) : heads;
		await this.see([...near, ...trees.flatMap(({ nested }) => nested)]);
		this.missGone(trees);
		const inTree = new Set<string>();
		for (const tree of trees) {
			for (const run of [tree.outer, ...tree.nested]) {
				inTree.add(run.runId);
				if (this.hasMoved(run))
					await CallReading.readAhead(this.records, run, this.pause);
			}
			this.readRows(tree);
			await this.pause();
		}
		for (const run of near) {
			if (inTree.has(run.runId) || !this.hasMoved(run)) continue;
			await CallReading.readAhead(this.records, run, this.pause);
			CacheReading.readRun(this.records, run);
			await this.pause();
		}
		await this.readCaches(trees, near);
		return {
			at: this.at,
			runs: trees
				.map(({ outer }) => this.memory.kept.get(addressOf(outer)) as KeptRun)
				.reverse(),
		};
	}

	private hasMoved = (run: RunFacts) =>
		this.memory.seen.get(run.runId)?.movedAt === this.at;

	/** The runs a row was added to since the last read, by address and by run id. */
	private touched(): Set<string> {
		const { range, calls, captured } = this.records;
		const since = this.memory.rows;
		this.memory.rows = range.rowMarks();
		if (!since) return new Set();
		return new Set([
			...calls.runsWithCallsAfter(since.calls),
			...captured.runIdsWithCapturedAfter(since.captured_calls),
			...range.runsWithStepsAfter(since),
		]);
	}

	private async see(runs: RunFacts[]): Promise<void> {
		const { seen } = this.memory;
		const now = Date.now();
		const isFirst = seen.size === 0;
		const touched = this.touched();
		const forgotten = this.records.forgotten();
		for (const id of touched) {
			const held = seen.get(id);
			if (held) held.settlesAt = now + RUN_SETTLES_MS;
		}
		for (const run of runs) {
			const held = seen.get(run.runId);
			if (held?.run === run) continue;
			const { lastEventId: _, ...rest } = run;
			const facts = JSON.stringify(rest);
			if (
				held?.facts === facts &&
				held.settlesAt < now &&
				held.forgotten === forgotten &&
				!touched.has(addressOf(run))
			)
				continue;
			const recorded = this.records.range.recordedOf(run);
			const hasMoved =
				held?.facts !== facts || held.recorded.moves !== recorded.moves;
			const haveCallsMoved =
				held?.recorded.calls !== recorded.calls ||
				held.run.endedAt !== run.endedAt ||
				held.run.startedAt !== run.startedAt;
			seen.set(run.runId, {
				run,
				facts,
				recorded,
				forgotten,
				movedAt: hasMoved ? this.at : held.movedAt,
				callsMovedAt: haveCallsMoved ? this.at : held.callsMovedAt,
				settlesAt:
					hasMoved && !isFirst
						? now + RUN_SETTLES_MS
						: Math.max(
								held?.settlesAt ?? 0,
								run.endedAt
									? Date.parse(run.endedAt) + RUN_SETTLES_MS
									: Number.POSITIVE_INFINITY,
							),
				// seen running, then ended: it was near whatever ran until now
				until:
					haveCallsMoved && held && !held.run.endedAt ? undefined : run.endedAt,
			});
			await this.pause();
		}
	}

	/** The runs of the range kept from before and no more in the records. */
	private missGone(trees: RunTree[]): void {
		const { kept, seen, gone } = this.memory;
		const there = new Set(trees.map(({ outer }) => addressOf(outer)));
		for (const [address, { facts }] of kept) {
			const isInRange =
				facts.startedAt >= this.between.from &&
				facts.startedAt < this.between.to;
			if (!isInRange || there.has(address)) continue;
			kept.delete(address);
			gone.set(address, { startedAt: facts.startedAt, at: this.at });
			const last = seen.get(facts.runId);
			if (last) last.callsMovedAt = this.at;
		}
	}

	/** The run's rows, without what its cache says, read again when anything of its tree moved. */
	private readRows({ outer, nested }: RunTree): void {
		const address = addressOf(outer);
		const labCalls = this.labCalls.get(address);
		const moves = [
			...[outer, ...nested].map((run) => {
				const seen = this.memory.seen.get(run.runId);
				return `${seen?.recorded.moves}|${seen?.facts}`;
			}),
			...(labCalls ?? []),
			// a second checkout's first run: each one kept says its own from then on
			this.records.checkouts.haveRunsOfSeveral(),
		].join("\n");
		const held = this.memory.kept.get(address);
		if (held?.moves === moves) return;
		const plain = CallReading.rows({ records: this.records }, outer).map(
			(row) =>
				labCalls?.has(row.address ?? "")
					? { ...row, tags: [...row.tags, "lab"] }
					: row,
		);
		const recorded = this.memory.seen.get(outer.runId)?.recorded;
		const error =
			(outer.status === "error"
				? CallReading.apiError(this.records, outer)
				: undefined) ?? outer.error;
		const run: RangeRun = {
			address,
			...codeOfRun(this.records, outer),
			graphId: outer.graphId,
			name: outer.name,
			threadId: outer.threadId,
			status: shownStatusOf(outer),
			startedAt: outer.startedAt,
			...(outer.endedAt ? { endedAt: outer.endedAt } : {}),
			startedBy: outer.startedBy,
			byBench: outer.byBench,
			...(outer.label ? { label: outer.label } : {}),
			...(error ? { error: error.split("\n")[0] } : {}),
			...(outer.interrupt ? { interrupt: interruptOf(outer) } : {}),
			calls: 0,
			callsFrom: CallReading.from(outer),
			cost: null,
			notPriced: 0,
			nested: nested.map((each) => ({
				graphId: each.graphId,
				name: each.name,
				status: shownStatusOf(each),
				startedAt: each.startedAt,
				...(each.endedAt ? { endedAt: each.endedAt } : {}),
			})),
			recorded: {
				input: recorded?.input ?? false,
				output: recorded?.output ?? false,
				steps: recorded?.steps ?? false,
			},
			stamp: "",
		};
		this.memory.kept.set(address, {
			run,
			facts: outer,
			nested,
			rows: plain,
			views: new Map(),
			plain,
			moves,
			prices: "",
			cacheAt: 0,
			movedAt: this.at,
		});
		// while the calls just read are at hand: the runs nested in it made some of them
		for (const each of [outer, ...nested])
			CacheReading.readRun(this.records, each);
	}

	/** What the caches say of the calls, worked out again where a run near them moved. */
	private async readCaches(trees: RunTree[], near: RunFacts[]): Promise<void> {
		const runs = trees.map(
			({ outer }) => this.memory.kept.get(addressOf(outer)) as KeptRun,
		);
		const oldest = Math.min(...runs.map((each) => each.cacheAt));
		const moved = [...this.memory.seen.values()].filter(
			(each) => each.callsMovedAt > oldest,
		);
		const stale = runs.filter((each) => {
			if (each.prices !== this.prices) return true;
			const { from, to } = CacheReading.windowOf(each.facts);
			return moved.some(
				({ run, callsMovedAt, until }) =>
					callsMovedAt > each.cacheAt &&
					run.startedAt <= to &&
					(until ?? to) >= from,
			);
		});
		for (const each of runs) each.cacheAt = this.at;
		if (stale.length === 0) return;
		const windows = stale.map((each) => CacheReading.windowOf(each.facts));
		const first = windows.reduce((a, b) => (a.from < b.from ? a : b)).from;
		const last = windows.reduce((a, b) => (a.to > b.to ? a : b)).to;
		await this.pause();
		const cacheOf = await CacheReading.ofRuns(
			this.records,
			near.filter(
				(run) => run.startedAt <= last && (run.endedAt ?? last) >= first,
			),
			this.pause,
		);
		for (const each of stale) {
			const cache = cacheOf(each.facts);
			each.cache = { ...cache, calls: cache.calls.map(joinedBlocksOf) };
			each.rows = CallReading.withFacts(
				each.plain,
				CacheReading.factsIn(cache),
			);
			each.prices = this.prices;
			const run = {
				...each.run,
				calls: cache.calls.length,
				cost:
					cache.calls.length || each.run.callsFrom === "stream"
						? cache.cost
						: null,
				notPriced: cache.calls.filter(({ cost }) => cost.cost === null).length,
				stamp: "",
			};
			const stamp = Bun.hash(
				JSON.stringify([run, each.rows, each.cache, each.moves]),
			).toString(36);
			if (stamp !== each.run.stamp) each.movedAt = this.at;
			each.run = { ...run, stamp };
			await this.pause();
		}
	}
}

/** One run read alone, from records whose only run it is (`withReplay`): over and done, nothing of it is kept to compare. */
export async function readAlone(
	records: RecordsReader,
	{ startedAt }: Pick<RunFacts, "startedAt">,
): Promise<{ range: RangeRead; memory: RangeMemory }> {
	const memory = newMemory();
	const range = await new RangeReading(records, memory, {
		from: startedAt,
		to: "9999",
	}).read();
	return { range, memory };
}

/** The range's outermost runs, oldest first, as they stand now. */
export function readRange(
	records: RecordsReader,
	between: Between,
): Promise<RangeRead> {
	const memory = rangeMemoryOf(records);
	const read = async (): Promise<RangeRead> => {
		const mark = `${records.changeMark()}|${CostReading.pricesStamp(records.project.folder)}`;
		const key = `${between.from}/${between.to}`;
		const held = memory.ranges.get(key);
		if (held?.mark === mark) return held;
		const found = await new RangeReading(records, memory, between).read();
		memory.ranges.delete(key);
		memory.ranges.set(key, { ...found, mark });
		drop(memory.ranges, RANGES_KEPT_MOST);
		drop(memory.kept, Math.max(RANGE_RUNS_KEPT_MOST, found.runs.length));
		return found;
	};
	const next = memory.turn.then(read, read);
	memory.turn = next.catch(() => undefined);
	return next;
}

/** The oldest kept gone, past the most kept. */
function drop(kept: Map<string, unknown>, most: number): void {
	for (const key of kept.keys()) {
		if (kept.size <= most) return;
		kept.delete(key);
	}
}
