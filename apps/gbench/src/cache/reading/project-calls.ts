// Every model call of the project as the cache sees it (cost-cache#D14): its prefixes (each marked block's prefix,
// hashed from the stored request in API order, system and messages only), its absolute send and first content, its
// family (node path + thread) and its usage.
import { createHash } from "node:crypto";
import { type Block, isModelCall } from "@graph-bench/contracts";
import type { Usage } from "@graph-bench/langgraph";
import {
	CallReading,
	type ReadCall,
	type RequestMarker,
} from "../../calls/reading";
import { workSlices } from "../../lib/work-slices";
import {
	type CallRecord,
	isHookRun,
	memoryOf,
	type ProjectMarks,
	type RecordsReader,
	type RunFacts,
} from "../../records/reader";
import { PREFIX_LIFETIME_MS, PROJECT_RUNS_MAX } from "./consts";

interface Prefix {
	hash: string;
	/** How many blocks it holds, its marker's block the last. */
	blocks: number;
	lifetimeMs: number;
	/** Its marker goes to the last block of each request: a new last block is no change of it. */
	moves?: true;
}

export interface ProjectCall {
	run: RunFacts;
	call: CallRecord;
	/** The hook's id of it, when it saw it. */
	capturedId?: string;
	usage: Usage;
	/** The request's blocks, their shape only: the texts are dropped once hashed, so the kept project stays small. */
	blocks: Block[];
	/** What the API caches ahead of the blocks, hashed: with other tools, or another output format, nothing cached is read. */
	front: { tools: string; format: string; chars: number };
	/** What the messages are cached under, as JSON: with another of these none of them is read. */
	settings: { toolChoice: string; thinking: string; effort: string };
	/** Each block's own hash. */
	contents: string[];
	/** Each block's running hash, in API order and from the front on (what two requests share). */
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

const hashOf = (text: string) =>
	createHash("sha256").update(text).digest("hex");

/** `""` where the request has none, or was not captured. */
function frontOf(request: ReadCall["request"]): ProjectCall["front"] {
	const tools = request?.tools ? JSON.stringify(request.tools) : "";
	const format = request?.format ? JSON.stringify(request.format) : "";
	return {
		tools: tools && hashOf(tools),
		format: format && hashOf(format),
		chars: tools.length + format.length,
	};
}

function settingsOf(request: ReadCall["request"]): ProjectCall["settings"] {
	const { toolChoice, thinking, effort } = request?.parameters ?? {};
	const textOf = (setting: unknown) => JSON.stringify(setting) ?? "";
	return {
		toolChoice: textOf(toolChoice),
		thinking: textOf(thinking),
		effort: textOf(effort),
	};
}

function runningHashes(
	front: ProjectCall["front"],
	settings: ProjectCall["settings"],
	contents: string[],
	firstMessage: number,
): string[] {
	const running = createHash("sha256").update(`${front.tools} ${front.format}`);
	return contents.map((content, at) => {
		if (at === firstMessage) running.update(JSON.stringify(settings));
		return running.update(content).copy().digest("hex");
	});
}

function projectCallOf(
	run: RunFacts,
	{ record: call, captured, request }: ReadCall,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall {
	const { blocks, markers } = CallReading.request(call, request?.cacheControl);
	const front = frontOf(request);
	const contents = blocks.map((block) =>
		hashOf(JSON.stringify([block.role, block.type, block.text])),
	);
	const settings = settingsOf(request);
	const hashes = runningHashes(
		front,
		settings,
		contents,
		blocks.findIndex(({ role }) => role !== "system"),
	);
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
		...(captured ? { capturedId: captured.last.id } : {}),
		usage: usageOf(call),
		blocks: blocks.map((block) => ({ ...block, text: "" })),
		front,
		settings,
		contents,
		hashes,
		markers,
		prefixes: markers.map((marker) => ({
			hash: hashes[marker.block] ?? "",
			blocks: marker.block + 1,
			lifetimeMs: PREFIX_LIFETIME_MS[marker.ttl],
			...(marker.moves ? { moves: marker.moves } : {}),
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
	/** The run row's own state then (`factsStampOf`): a run ended in place is read again. */
	facts: string;
	/** The read of the project's calls it was last checked at: only a run checked at the last one may skip its stamp. */
	checkedAt?: string;
	calls: ProjectCall[];
}

/** The project's calls as last read, kept until the project's calls or runs change (one parse per change, not per answer). */
type KeptCalls = {
	stamp: string;
	/** What the project's rows stood at (G-2): a later read tells the runs a change moved from them. */
	marks?: ProjectMarks;
	usageOf: (call: CallRecord) => Usage;
	calls: ProjectCall[];
	/** P-2: by run, so a change reads again only the runs it moved (a live run's), never every run of the project. */
	runs: Map<string, KeptRun>;
};
/** By checkout: each sees its own runs. */
const keptCallsOf = (records: RecordsReader): Map<string, KeptCalls> =>
	memoryOf(records, "project calls", () => new Map());

/** The run row's own state: its status and end. */
const factsStampOf = (run: RunFacts): string =>
	`${run.status}|${run.endedAt ?? ""}`;

/** What a run's calls stand at: its stream calls, its captured calls, and whether it ended. */
const runStampOf = (records: RecordsReader, run: RunFacts): string =>
	[
		records.forgotten(),
		records.calls.changeStampOf(run),
		records.captured.changeStampOfRun(run.runId),
		run.status,
		run.endedAt ?? "",
	].join("|");

/** One run's model calls, read and made the cache's. */
const runCallsOf = (
	records: RecordsReader,
	run: RunFacts,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall[] =>
	CallReading.read(records, run)
		.filter(({ record }) => isModelCall(record))
		.map((read) => projectCallOf(run, read, usageOf));

/** One run's calls as kept, read now when they moved since: what a read ahead and a time range's read fill. */
export function readRunCalls(
	records: RecordsReader,
	run: RunFacts,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall[] {
	const { folder } = records.project;
	let kept = keptCallsOf(records).get(folder);
	if (kept?.usageOf !== usageOf) {
		kept = { stamp: "", usageOf, calls: [], runs: new Map() };
		keptCallsOf(records).set(folder, kept);
	}
	const key = `${run.graphId}/${run.name}`;
	const stamp = runStampOf(records, run);
	const held = kept.runs.get(key);
	if (held?.stamp === stamp) return held.calls;
	const calls = runCallsOf(records, run, usageOf);
	kept.runs.set(key, { stamp, facts: factsStampOf(run), calls });
	return calls;
}

/**
 * P-2: after a start, every run's calls read ahead a slice at a time, so the first run the page opens finds the project's
 * calls read (a whole project is seconds of reading), and a verb arriving meanwhile waits one slice at most (rule 0f).
 */
export async function readAheadProjectCalls(
	records: RecordsReader,
	usageOf: (call: CallRecord) => Usage,
): Promise<void> {
	const pause = workSlices();
	for (const run of records.runs.heads({ limit: PROJECT_RUNS_MAX })) {
		await pause();
		const kept = keptCallsOf(records).get(records.project.folder);
		// the page read them all meanwhile: nothing left to read ahead
		if (kept?.stamp && kept.usageOf === usageOf) return;
		readRunCalls(records, run, usageOf);
	}
}

/**
 * G-2: the runs a change since `before` may have moved, when it only added rows (a recording's); undefined when something
 * was deleted or ended in place, every run then stamped again.
 */
function movedSince(
	records: RecordsReader,
	before: ProjectMarks,
	now: ProjectMarks,
): { keys: Set<string>; runIds: Set<string> } | undefined {
	// every row added since is a row more: none was deleted, as many rows more as the newest moved on
	const onlyAdded = (
		was: { held: number; last: number },
		is: { held: number; last: number },
	) => is.held >= was.held && is.held - was.held === is.last - was.last;
	const isAdded =
		onlyAdded(before.calls, now.calls) &&
		onlyAdded(before.runs, now.runs) &&
		onlyAdded(before.captured, now.captured) &&
		now.calls.ended - before.calls.ended <= now.calls.held - before.calls.held;
	if (!isAdded) return undefined;
	return {
		keys: records.calls.runsWithCallsAfter(before.calls.last),
		runIds: records.captured.runIdsWithCapturedAfter(before.captured.last),
	};
}

/** The longest a prefix written lives: a call older than that before a run can explain none of its cache. */
const LONGEST_PREFIX_MS = Math.max(...Object.values(PREFIX_LIFETIME_MS));

/**
 * The time a run's cache is read over (G-2): from the longest prefix lifetime before its start to its end (now, while it
 * runs); the runs under way then are those whose calls it is read against, never every run of the project.
 */
export function windowOf(run: { startedAt: string; endedAt?: string }): {
	from: string;
	to: string;
} {
	return {
		from: new Date(Date.parse(run.startedAt) - LONGEST_PREFIX_MS).toISOString(),
		to: run.endedAt ?? new Date().toISOString(),
	};
}

/**
 * The model calls of the project's runs, ordered by send (unsent last): every run's, or, given a run, those of the runs
 * under way in its window (`windowOf`): a single run's Calls, Cost and Cache read what is near it (G-2).
 */
export function projectCallsOf(
	records: RecordsReader,
	usageOf: (call: CallRecord) => Usage,
	around?: { startedAt: string; endedAt?: string },
): ProjectCall[] {
	const marks = records.calls.projectMarks();
	const window = around && windowOf(around);
	// a running run's window ends now: kept for the second it is read in, as the page reads it several times at once
	const stamp = `${records.forgotten()}|${JSON.stringify(marks)}|${window ? `${window.from}/${around?.endedAt ?? Math.floor(Date.now() / 1_000)}` : "all"}`;
	const kept = keptCallsOf(records).get(records.project.folder);
	if (kept && kept.stamp === stamp && kept.usageOf === usageOf)
		return kept.calls;
	const keptRuns = kept?.usageOf === usageOf ? kept.runs : new Map();
	// G-2: while a recording only adds, only its runs, the new ones and those still open are stamped and read again
	const moved = kept?.marks && movedSince(records, kept.marks, marks);
	const runs = new Map<string, KeptRun>();
	const inWindow = window
		? records.runs.headsBetween(window.from, window.to)
		: records.runs.heads({ limit: PROJECT_RUNS_MAX });
	// the runs read before and out of this window stay kept for the next (another run's, or every run's)
	if (window) for (const [key, keptRun] of keptRuns) runs.set(key, keptRun);
	for (const run of inWindow) {
		const key = `${run.graphId}/${run.name}`;
		const keptRun = keptRuns.get(key);
		const isStill =
			moved &&
			keptRun &&
			// checked at the last read: a run kept from an older one is stamped again
			keptRun.checkedAt === kept?.stamp &&
			run.endedAt !== undefined &&
			keptRun.facts === factsStampOf(run) &&
			!moved.keys.has(key) &&
			!moved.runIds.has(run.runId);
		if (isStill) {
			runs.set(key, { ...keptRun, checkedAt: stamp });
			continue;
		}
		const runStamp = runStampOf(records, run);
		runs.set(
			key,
			keptRun?.stamp === runStamp
				? { ...keptRun, checkedAt: stamp }
				: {
						stamp: runStamp,
						facts: factsStampOf(run),
						checkedAt: stamp,
						calls: runCallsOf(records, run, usageOf),
					},
		);
	}
	const read = window
		? inWindow.flatMap((run) => runs.get(`${run.graphId}/${run.name}`) ?? [])
		: [...runs.values()];
	const calls = inSendOrder(read.flatMap((run) => run.calls));
	keptCallsOf(records).set(records.project.folder, {
		stamp,
		marks,
		usageOf,
		calls,
		runs,
	});
	return calls;
}

/** By send, the unsent last. */
const inSendOrder = (calls: ProjectCall[]) =>
	calls.sort(
		(a, b) =>
			(a.sentAt ?? Number.POSITIVE_INFINITY) -
			(b.sentAt ?? Number.POSITIVE_INFINITY),
	);

/** The model calls of these runs (`headsBetween`'s, newest first), ordered as `projectCallsOf` gives them, as `readRunCalls` last kept them: whoever asks reads the ones that moved first. */
export function callsOfRuns(
	records: RecordsReader,
	runs: RunFacts[],
	usageOf: (call: CallRecord) => Usage,
): ProjectCall[] {
	const kept = keptCallsOf(records).get(records.project.folder);
	const held = kept?.usageOf === usageOf ? kept.runs : undefined;
	return inSendOrder(
		runs.flatMap(
			(run) =>
				held?.get(`${run.graphId}/${run.name}`)?.calls ??
				readRunCalls(records, run, usageOf),
		),
	);
}

/** How many leading blocks two requests share. */
export function sharedBlocks(a: ProjectCall, b: ProjectCall): number {
	const first = a.hashes;
	const second = b.hashes;
	let shared = 0;
	while (shared < first.length && first[shared] === second[shared]) shared++;
	return shared;
}
