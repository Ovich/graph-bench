// The run's calls in the records (calls#D10): model calls, tools and custom events in run order, one row per
// LangChain run id; JSON kept as text, read back whole. What a call is to the bench is `calls/`'s.
import type { Database } from "bun:sqlite";
import type { CallKind, CallSource, CallState } from "@graph-bench/contracts";
import { type Blocks, blocksOf } from "./blocks";

interface RunRef {
	graphId: string;
	name: string;
}

/** A row as stored; `seq` is its place in the run. */
export interface CallRecord {
	seq: number;
	kind: CallKind;
	/** A model call's number (calls#D11). */
	n?: number;
	lcRunId?: string;
	node: string;
	path: string[];
	step: number;
	model?: string;
	provider?: string;
	params?: unknown;
	context?: unknown;
	response?: unknown;
	usage?: unknown;
	responseUsage?: unknown;
	sentMs?: number;
	firstContentMs?: number;
	firstThinkingMs?: number;
	firstTextMs?: number;
	lastChunkMs?: number;
	endedMs?: number;
	state: CallState;
	error?: string;
	source: CallSource;
	/** The `on_chat_model_start` event's `data.input.messages` as received (call-labs#D34); absent before schema 3. */
	rawInput?: unknown;
}

export type CallCreation = Omit<CallRecord, "seq">;
export type CallChange = Partial<Omit<CallRecord, "seq" | "kind" | "lcRunId">>;

const columnOf: Record<keyof CallCreation, string> = {
	kind: "kind",
	n: "n",
	lcRunId: "lc_run_id",
	node: "node",
	path: "path",
	step: "step",
	model: "model",
	provider: "provider",
	params: "params",
	context: "context",
	response: "response",
	usage: "usage",
	responseUsage: "response_usage",
	sentMs: "sent_ms",
	firstContentMs: "first_content_ms",
	firstThinkingMs: "first_thinking_ms",
	firstTextMs: "first_text_ms",
	lastChunkMs: "last_chunk_ms",
	endedMs: "ended_ms",
	state: "state",
	error: "error",
	source: "source",
	rawInput: "raw_input",
};
const jsonFields = new Set<keyof CallCreation>([
	"path",
	"params",
	"context",
	"response",
	"usage",
	"responseUsage",
	"rawInput",
]);
/** Kept as frames over blocks (recording-storage#1241): one block per message, shared across calls. */
const framedFields = new Set<keyof CallCreation>(["context", "rawInput"]);
const fieldOfColumn = new Map(
	Object.entries(columnOf).map(([field, column]) => [column, field]),
);

type StoredValue = string | number | null;

const storedOf = (
	blocks: Blocks,
	field: keyof CallCreation,
	value: unknown,
): StoredValue => {
	if (value === undefined || value === null) return null;
	if (framedFields.has(field)) return blocks.store(value);
	if (jsonFields.has(field)) return JSON.stringify(value);
	return value as StoredValue;
};

function recordOf(
	blocks: Blocks,
	row: Record<string, StoredValue>,
): CallRecord {
	const record: Record<string, unknown> = { seq: row.seq };
	for (const [column, value] of Object.entries(row)) {
		const field = fieldOfColumn.get(column) as keyof CallCreation | undefined;
		if (!field || value === null) continue;
		record[field] = framedFields.has(field)
			? blocks.load(value as string)
			: jsonFields.has(field)
				? (JSON.parse(value as string) as unknown)
				: value;
	}
	return record as unknown as CallRecord;
}

/** What the project's calls, runs and captured calls stand at: the newest row of each and how many it holds. */
export interface ProjectMarks {
	calls: { last: number; held: number; ended: number };
	runs: { last: number; held: number };
	captured: { last: number; held: number };
}

export function callReadsOf(database: Database) {
	const blocks = blocksOf(database);
	return {
		/** In run order. */
		of: (run: RunRef): CallRecord[] =>
			database
				.query<Record<string, StoredValue>, [string, string]>(
					"SELECT * FROM calls WHERE graph_id = ? AND run_name = ? ORDER BY seq",
				)
				.all(run.graphId, run.name)
				.map((row) => recordOf(blocks, row)),
		/** The `seq` of each of its calls, in run order, their bodies unread: for a reader that takes them one at a time. */
		seqsOf: (run: RunRef): number[] =>
			database
				.query<{ seq: number }, [string, string]>(
					"SELECT seq FROM calls WHERE graph_id = ? AND run_name = ? ORDER BY seq",
				)
				.all(run.graphId, run.name)
				.map(({ seq }) => seq),
		at: (run: RunRef, seq: number): CallRecord | undefined => {
			const row = database
				.query<Record<string, StoredValue>, [string, string, number]>(
					"SELECT * FROM calls WHERE graph_id = ? AND run_name = ? AND seq = ?",
				)
				.get(run.graphId, run.name, seq);
			return row ? recordOf(blocks, row) : undefined;
		},
		/** Model call `n`. */
		get: (run: RunRef, n: number): CallRecord | undefined => {
			const row = database
				.query<Record<string, StoredValue>, [string, string, number]>(
					"SELECT * FROM calls WHERE graph_id = ? AND run_name = ? AND kind = 'model' AND n = ?",
				)
				.get(run.graphId, run.name, n);
			return row ? recordOf(blocks, row) : undefined;
		},
		/**
		 * What changed in the run's calls, as one string, read from the index and the state column alone: the highest
		 * rowid and the count (a call added or removed), and how many ended (a call completed in place).
		 */
		changeStampOf: (run: RunRef): string => {
			const stamp = database
				.query<
					{ last: number | null; held: number; ended: number | null },
					[string, string]
				>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held, SUM(state = 'ended') AS ended FROM calls WHERE graph_id = ? AND run_name = ?",
				)
				.get(run.graphId, run.name);
			return `${stamp?.last ?? 0}:${stamp?.held ?? 0}:${stamp?.ended ?? 0}`;
		},
		/**
		 * What changed in the project's calls and runs, as one string, from the indexes alone: a call or run added or
		 * removed, a call ended in place. The project's calls are read again only when it moves (the cache's facts).
		 */
		/** G-2: the runs whose calls rows were added after the rowid given, by `<graph>/<run>`. */
		runsWithCallsAfter: (rowid: number): Set<string> =>
			new Set(
				database
					.query<{ run: string }, [number]>(
						"SELECT DISTINCT graph_id || '/' || run_name AS run FROM calls WHERE rowid > ?",
					)
					.all(rowid)
					.map((row) => row.run),
			),
		/** The newest calls, runs and captured calls rows and how many each holds: what `changeStampOfProject` says, by part. */
		projectMarks: (): ProjectMarks => {
			const calls = database
				.query<{ last: number | null; held: number; ended: number | null }, []>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held, SUM(state = 'ended') AS ended FROM calls",
				)
				.get();
			const runs = database
				.query<{ last: number | null; held: number }, []>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held FROM runs",
				)
				.get();
			const captured = database
				.query<{ last: number | null; held: number }, []>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held FROM captured_calls",
				)
				.get();
			return {
				calls: {
					last: calls?.last ?? 0,
					held: calls?.held ?? 0,
					ended: calls?.ended ?? 0,
				},
				runs: { last: runs?.last ?? 0, held: runs?.held ?? 0 },
				captured: { last: captured?.last ?? 0, held: captured?.held ?? 0 },
			};
		},
		changeStampOfProject: (): string => {
			const calls = database
				.query<{ last: number | null; held: number; ended: number | null }, []>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held, SUM(state = 'ended') AS ended FROM calls",
				)
				.get();
			const runs = database
				.query<{ last: number | null; held: number }, []>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held FROM runs",
				)
				.get();
			// an app run's calls live in captured_calls alone: they move the stamp too
			const captured = database
				.query<{ last: number | null; held: number }, []>(
					"SELECT MAX(rowid) AS last, COUNT(*) AS held FROM captured_calls",
				)
				.get();
			return `${calls?.last ?? 0}:${calls?.held ?? 0}:${calls?.ended ?? 0}|${runs?.last ?? 0}:${runs?.held ?? 0}|${captured?.last ?? 0}:${captured?.held ?? 0}`;
		},
		/** The run's model calls and tools, counted (calls#D23). */
		countsOf: (run: RunRef): { calls: number; tools: number } => {
			const counts = database
				.query<
					{ calls: number | null; tools: number | null },
					[string, string]
				>(
					"SELECT SUM(kind = 'model') AS calls, SUM(kind = 'tool') AS tools FROM calls WHERE graph_id = ? AND run_name = ?",
				)
				.get(run.graphId, run.name);
			return { calls: counts?.calls ?? 0, tools: counts?.tools ?? 0 };
		},
		/** grades#1252: a graph's model calls, their run, number and top-level node (the path's first segment), no context read. */
		modelNodesOf: (
			graphId: string,
		): { run: string; n: number; node: string }[] =>
			database
				.query<
					{ run_name: string; n: number; path: string; node: string },
					[string]
				>(
					"SELECT run_name, n, path, node FROM calls WHERE graph_id = ? AND kind = 'model' AND n IS NOT NULL",
				)
				.all(graphId)
				.map((row) => {
					const first = (JSON.parse(row.path) as string[])[0] ?? row.node;
					return {
						run: row.run_name,
						n: row.n,
						node: first.split(":")[0] ?? first,
					};
				}),
	};
}

export function callWritesOf(database: Database) {
	const blocks = blocksOf(database);
	return {
		...callReadsOf(database),
		/** A row at its start; the same LangChain run id again returns the row it already has (calls#D12). Returns its seq. */
		add: (run: RunRef, call: CallCreation): number => {
			if (call.lcRunId !== undefined) {
				const held = database
					.query<{ seq: number }, [string, string, string]>(
						"SELECT seq FROM calls WHERE graph_id = ? AND run_name = ? AND lc_run_id = ?",
					)
					.get(run.graphId, run.name, call.lcRunId);
				if (held) return held.seq;
			}
			const seq =
				(database
					.query<{ seq: number | null }, [string, string]>(
						"SELECT MAX(seq) AS seq FROM calls WHERE graph_id = ? AND run_name = ?",
					)
					.get(run.graphId, run.name)?.seq ?? 0) + 1;
			const fields = (Object.keys(call) as (keyof CallCreation)[]).filter(
				(field) => field in columnOf,
			);
			database.run(
				`INSERT INTO calls (graph_id, run_name, seq, ${fields.map((field) => columnOf[field]).join(", ")})
				VALUES (?, ?, ?, ${fields.map(() => "?").join(", ")})`,
				[
					run.graphId,
					run.name,
					seq,
					...fields.map((field) => storedOf(blocks, field, call[field])),
				],
			);
			return seq;
		},
		/** Its chunks' times, its end, its state. */
		update: (run: RunRef, seq: number, change: CallChange) => {
			const fields = (Object.keys(change) as (keyof CallChange)[]).filter(
				(field) => field in columnOf,
			);
			if (fields.length === 0) return;
			database.run(
				`UPDATE calls SET ${fields.map((field) => `${columnOf[field]} = ?`).join(", ")} WHERE graph_id = ? AND run_name = ? AND seq = ?`,
				[
					...fields.map((field) => storedOf(blocks, field, change[field])),
					run.graphId,
					run.name,
					seq,
				],
			);
		},
	};
}
