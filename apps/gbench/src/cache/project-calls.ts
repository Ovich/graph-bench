// Every model call of the project as the cache sees it (cost-cache#D14): its prefixes (each marked block's prefix,
// hashed from the stored request in API order, system and messages only), its absolute send and first content, its
// family (node path + thread) and its usage.
import { createHash } from "node:crypto";
import { type Block, isModelCall } from "@graph-bench/contracts";
import type { Usage } from "@graph-bench/langgraph";
import { Calls, type RequestMarker } from "../calls";
import type { CallRecord, Records, RunRow } from "../records";
import { PREFIX_LIFETIME_MS, PROJECT_RUNS_MAX } from "./consts";

export interface Prefix {
	hash: string;
	/** How many blocks it holds, its marker's block the last. */
	blocks: number;
	lifetimeMs: number;
}

export interface ProjectCall {
	run: RunRow;
	call: CallRecord;
	usage: Usage;
	blocks: Block[];
	markers: RequestMarker[];
	/** In API order; the last the longest. */
	prefixes: Prefix[];
	family: string;
	/** Epoch ms; null for a call not followed live. */
	sentAt: number | null;
	firstContentAt: number | null;
}

function blockHashes(blocks: Block[]): string[] {
	const running = createHash("sha256");
	return blocks.map((block) => {
		running.update(JSON.stringify([block.role, block.type, block.text]));
		return running.copy().digest("hex");
	});
}

function projectCallOf(
	run: RunRow,
	call: CallRecord,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall {
	const { blocks, markers } = Calls.request(call);
	const hashes = blockHashes(blocks);
	const startedAt = Date.parse(run.startedAt);
	const at = (ms: number | undefined) =>
		run.byBench && ms !== undefined ? startedAt + ms : null;
	return {
		run,
		call,
		usage: usageOf(call),
		blocks,
		markers,
		prefixes: markers.map((marker) => ({
			hash: hashes[marker.block] ?? "",
			blocks: marker.block + 1,
			lifetimeMs: PREFIX_LIFETIME_MS[marker.ttl],
		})),
		family: `${call.path.join("/")}@${run.threadId}`,
		sentAt: at(call.sentMs),
		firstContentAt: at(call.firstContentMs),
	};
}

/** Every model call of the project, from any run of any graph, ordered by send (unsent last). */
export function projectCallsOf(
	records: Records,
	usageOf: (call: CallRecord) => Usage,
): ProjectCall[] {
	return records.runs
		.list({ limit: PROJECT_RUNS_MAX })
		.flatMap((run) =>
			Calls.read(records, run)
				.map((read) => read.record)
				.filter(isModelCall)
				.map((call) => projectCallOf(run, call, usageOf)),
		)
		.sort(
			(a, b) =>
				(a.sentAt ?? Number.POSITIVE_INFINITY) -
				(b.sentAt ?? Number.POSITIVE_INFINITY),
		);
}

/** How many leading blocks two requests share. */
export function sharedBlocks(a: ProjectCall, b: ProjectCall): number {
	const first = blockHashes(a.blocks);
	const second = blockHashes(b.blocks);
	let shared = 0;
	while (shared < first.length && first[shared] === second[shared]) shared++;
	return shared;
}
