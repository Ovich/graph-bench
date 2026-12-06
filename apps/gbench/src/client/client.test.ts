// The Client reading (one-design#D3, #D4, #D15): text joined, summaries, change ↔ state write matching.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { readClient } from "./client-reading";

const RUN = { graphId: "agent", name: "r1" };

function recordedRun(options: {
	events: { namespace?: string; step: number; value: unknown }[];
	writes?: { step: number; result: Record<string, unknown> }[];
	input?: unknown;
	values?: unknown;
	outputChannels?: string[];
}) {
	const home = mkdtempSync(join(tmpdir(), "gbench-client-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date(0) });
	records.runs.create({
		...RUN,
		threadId: "t1",
		runId: "lg-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		input: options.input,
		values: options.values,
	});
	for (const event of options.events)
		records.state.addCustomEvent(RUN, {
			namespace: event.namespace ?? "writer:1",
			step: event.step,
			value: event.value,
		});
	for (const [index, write] of (options.writes ?? []).entries())
		records.state.setTaskResult(RUN, {
			taskId: `task-${index}`,
			namespace: "writer:1",
			node: "writer",
			step: write.step,
			result: write.result,
		});
	if (options.outputChannels)
		records.state.setSchemas(RUN.graphId, {
			outputSchema: {
				properties: Object.fromEntries(
					options.outputChannels.map((name) => [name, {}]),
				),
			},
		});
	return { records };
}

const rowsOf = (options: Parameters<typeof recordedRun>[0]) =>
	readClient(recordedRun(options), RUN)?.out ?? [];

test("a run not recorded has no reading", () => {
	expect(readClient(recordedRun({ events: [] }), { ...RUN, name: "x" })).toBe(
		undefined,
	);
});

test("consecutive text of one node and step is one row with its fragment count", () => {
	const rows = rowsOf({
		events: [
			{ step: 1, value: { kind: "text", text: "Hel" } },
			{ step: 1, value: { kind: "text", text: "lo" } },
			{ step: 2, value: { kind: "text", text: "next step" } },
			{ step: 2, namespace: "other:2", value: { kind: "text", text: "x" } },
		],
	});
	expect(rows.map((row) => [row.n, row.summary, row.fragments])).toEqual([
		[1, "Hello", 2],
		[2, "next step", 1],
		[3, "x", 1],
	]);
	expect(rows[0]?.payload).toEqual({ kind: "text", text: "Hello" });
	expect(rows[0]?.node).toBe("writer");
});

test("step rows summarize label, progress and result; others their first keys; kind falls back to custom", () => {
	const rows = rowsOf({
		events: [
			{
				step: 1,
				value: { kind: "step", label: "fetch", progress: "2/5", result: "ok" },
			},
			{ step: 1, value: { alpha: 1, beta: 2 } },
			{ step: 1, value: "plain" },
		],
	});
	expect(rows.map((row) => [row.kind, row.summary])).toEqual([
		["step", "fetch · 2/5 · ok"],
		["custom", "alpha, beta"],
		["custom", "plain"],
	]);
});

test("a change matches the latest write of its channel at a step <= the event's", () => {
	const [row] = rowsOf({
		events: [{ step: 5, value: { offerRead: { x: 1 }, kind: "change" } }],
		writes: [
			{ step: 2, result: { offerRead: 1 } },
			{ step: 4, result: { offerRead: 2 } },
			{ step: 6, result: { offerRead: 3 } },
		],
	});
	expect(row?.match).toEqual({ channel: "offerRead", step: 4 });
	expect(row?.mismatch).toBeUndefined();
});

test("a row carries the time its first event arrived live, none when replayed", () => {
	const { records } = recordedRun({
		events: [
			{ step: 1, value: { kind: "text", text: "a" } },
			{ step: 1, value: { kind: "text", text: "b" } },
			{ step: 2, value: { x: 1 } },
		],
	});
	for (const [index, sentMs] of [1000, 2000, undefined].entries())
		records.calls.add(RUN, {
			kind: "custom",
			node: "writer",
			path: ["writer"],
			step: 0,
			response: index,
			...(sentMs === undefined ? {} : { sentMs }),
			state: "ended",
			source: "live",
		});
	expect(readClient({ records }, RUN)?.out.map((row) => row.at)).toEqual([
		"1970-01-01T00:00:01.000Z",
		undefined,
	]);
});

test("a change names its channel by `channel` over its first key", () => {
	const [row] = rowsOf({
		events: [{ step: 3, value: { kind: "change", channel: "draft" } }],
		writes: [{ step: 3, result: { draft: "v" } }],
	});
	expect(row?.match).toEqual({ channel: "draft", step: 3 });
});

test("a change with no exact channel falls back to the shortest channel containing it, case-insensitively", () => {
	const [change] = rowsOf({
		events: [{ step: 4, value: { kind: "change", channel: "OFFER" } }],
		writes: [
			{ step: 1, result: { offerReadLong: 1 } },
			{ step: 2, result: { offerRead: 1 } },
		],
	});
	expect(change?.match).toEqual({ channel: "offerRead", step: 2 });
});

test("a change with no state write is a mismatch", () => {
	const [row] = rowsOf({
		events: [{ step: 1, value: { kind: "change", channel: "ghost" } }],
		writes: [
			{ step: 2, result: { ghost: 1 } },
			{ step: 1, result: { other: 1 } },
		],
	});
	expect(row?.match).toBeNull();
	expect(row?.mismatch).toBe("no state write");
	expect(row?.looked).toBe("ghost");
});

test("in is the run's input; output is its values on the output schema's channels", () => {
	const reading = readClient(
		recordedRun({
			events: [],
			input: { topic: "x" },
			values: { answer: "a", scratch: "s" },
			outputChannels: ["answer"],
		}),
		RUN,
	);
	expect(reading?.in).toEqual([{ kind: "input", value: { topic: "x" } }]);
	expect(reading?.output).toEqual({ answer: "a" });
});
