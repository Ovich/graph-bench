// Every model call of the project as the cache sees it (cost-cache#D14): its prefixes (each marked block's prefix,
// hashed from the stored request in API order, system and messages only), its absolute send and first content, its
// family (node path + thread) and its usage.
import { createHash } from "node:crypto";
import { type Block, isModelCall } from "@graph-bench/contracts";
import type { Usage } from "@graph-bench/langgraph";
import { Calls, type RequestMarker } from "../calls";
import {
	type CallRecord,
	isHookRun,
	type Records,
	Records as RecordsOf,
	type RunFacts,
} from "../records";
import { PREFIX_LIFETIME_MS, PROJECT_RUNS_MAX } from "./consts";

interface Prefix {
	hash: string;
	/** How many blocks it holds, its marker's block the last. */
	blocks: number;
	lifetimeMs: number;
}

export interface ProjectCall {
	run: RunFacts;
	call: CallRecord;
	usage: Usage;
	/** The request's blocks, their shape only: the texts are dropped once hashed, so the kept project stays small. */
	blocks: Block[];
	/** Each block's running hash, in API order (what two requests share). */
	hashes: string[];
	markers: RequestMarker[];
	/** In API order; the last the longest. */
	prefixes: Prefix[];
	family: string;
	/** The parallel copy of the outer node it ran in, when the stream said (a call inside a subgraph of a new run). */
	copy?: string;
	/** Epoch ms; null for a call not followed live. */
	sentAt: number | null;
	firstContentAt: number | null;
}

/** A run whose calls carry their own times: one the bench started, or one a hook captured. */
export const followedLiveOf = (run: RunFacts) => run.byBench || isHookRun(run);

function blockHashes(blocks: Block[]): string[] {
	const running = createHash("sha256");
	return blocks.map((block) => {
		running.update(JSON.stringify([block.role, block.type, block.text]));
		return running.copy().digest("hex");
	});
}

function projectCallOf(
	run: RunFacts,
	call: CallRecord,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall {
	const { blocks, markers } = Calls.request(call);
	const hashes = blockHashes(blocks);
	const startedAt = Date.parse(run.startedAt);
	const at = (ms: number | undefined) =>
		followedLiveOf(run) && ms !== undefined ? startedAt + ms : null;
	const {
		context: _context,
		response: _response,
		rawInput: _rawInput,
		params,
		...kept
	} = call;
	const copy = (params as { copyId?: unknown } | null)?.copyId;
	return {
		run,
		call: kept,
		usage: usageOf(call),
		blocks: blocks.map((block) => ({ ...block, text: "" })),
		hashes,
		markers,
		prefixes: markers.map((marker) => ({
			hash: hashes[marker.block] ?? "",
			blocks: marker.block + 1,
			lifetimeMs: PREFIX_LIFETIME_MS[marker.ttl],
		})),
		family: `${call.path.join("/")}@${run.threadId}`,
		...(typeof copy === "string" ? { copy } : {}),
		sentAt: at(call.sentMs),
		firstContentAt: at(call.firstContentMs),
	};
}

/** One run's model calls as last read, and what its calls and captured calls stood at then. */
interface KeptRun {
	stamp: string;
	calls: ProjectCall[];
}

/** The project's calls as last read, kept until the project's calls or runs change (one parse per change, not per answer). */
type KeptCalls = {
	stamp: string;
	usageOf: (call: CallRecord) => Usage;
	calls: ProjectCall[];
	/** P-2: by run, so a change reads again only the runs it moved (a live run's), never every run of the project. */
	runs: Map<string, KeptRun>;
};
/** By checkout: each sees its own runs. */
const keptCallsOf = (records: Records): Map<string, KeptCalls> =>
	RecordsOf.memoryOf(records, "project calls", () => new Map());

/** What a run's calls stand at: its stream calls, its captured calls, and whether it ended. */
const runStampOf = (records: Records, run: RunFacts): string =>
	[
		records.calls.changeStampOf(run),
		records.captured.changeStampOfRun(run.runId),
		run.status,
		run.endedAt ?? "",
	].join("|");

/** One run's model calls, read and made the cache's. */
const runCallsOf = (
	records: Records,
	run: RunFacts,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall[] =>
	Calls.read(records, run)
		.map((read) => read.record)
		.filter(isModelCall)
		.map((call) => projectCallOf(run, call, usageOf));

/** How long a read ahead holds the instance at once before it lets a verb or a page's read in. */
const READ_AHEAD_SLICE_MS = 20;

/**
 * P-2: after a start, every run's calls read ahead a slice at a time, so the first run the page opens finds the project's
 * calls read (a whole project is seconds of reading), and a verb arriving meanwhile waits one slice at most (rule 0f).
 */
export async function readAheadProjectCalls(
	records: Records,
	usageOf: (call: CallRecord) => Usage,
): Promise<void> {
	const folder = records.project.folder;
	let sliceStarted = performance.now();
	for (const run of records.runs.heads({ limit: PROJECT_RUNS_MAX })) {
		if (performance.now() - sliceStarted > READ_AHEAD_SLICE_MS) {
			await new Promise((resolve) => setImmediate(resolve));
			sliceStarted = performance.now();
		}
		const kept = keptCallsOf(records).get(folder);
		// the page read them all meanwhile: nothing left to read ahead
		if (kept?.stamp && kept.usageOf === usageOf) return;
		const ahead =
			kept?.usageOf === usageOf
				? kept
				: { stamp: "", usageOf, calls: [], runs: new Map<string, KeptRun>() };
		keptCallsOf(records).set(folder, ahead);
		const key = `${run.graphId}/${run.name}`;
		const stamp = runStampOf(records, run);
		if (ahead.runs.get(key)?.stamp !== stamp)
			ahead.runs.set(key, { stamp, calls: runCallsOf(records, run, usageOf) });
	}
}

/** Every model call of the project, from any run of any graph, ordered by send (unsent last). */
export function projectCallsOf(
	records: Records,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall[] {
	const stamp = records.calls.changeStampOfProject();
	const kept = keptCallsOf(records).get(records.project.folder);
	if (kept && kept.stamp === stamp && kept.usageOf === usageOf)
		return kept.calls;
	const keptRuns = kept?.usageOf === usageOf ? kept.runs : new Map();
	const runs = new Map<string, KeptRun>();
	for (const run of records.runs.heads({ limit: PROJECT_RUNS_MAX })) {
		const key = `${run.graphId}/${run.name}`;
		const runStamp = runStampOf(records, run);
		const keptRun = keptRuns.get(key);
		runs.set(
			key,
			keptRun?.stamp === runStamp
				? keptRun
				: { stamp: runStamp, calls: runCallsOf(records, run, usageOf) },
		);
	}
	const calls = [...runs.values()]
		.flatMap((run) => run.calls)
		.sort(
			(a, b) =>
				(a.sentAt ?? Number.POSITIVE_INFINITY) -
				(b.sentAt ?? Number.POSITIVE_INFINITY),
		);
	keptCallsOf(records).set(records.project.folder, {
		stamp,
		usageOf,
		calls,
		runs,
	});
	return calls;
}

/** How many leading blocks two requests share. */
export function sharedBlocks(a: ProjectCall, b: ProjectCall): number {
	const first = a.hashes;
	const second = b.hashes;
	let shared = 0;
	while (shared < first.length && first[shared] === second[shared]) shared++;
	return shared;
}
