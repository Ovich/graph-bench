// The Client reading (one-design#D3, #D4, #D15): text joined, summaries, change ↔ state write matching.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../../records";
import { readClient } from "./client-reading";

const RUN = { graphId: "agent", name: "r1" };

function recordedRun(options: {
	events: { namespace?: string; step: number; value: unknown }[];
	writes?: {
		step: number;
		result: Record<string, unknown>;
		namespace?: string;
		node?: string;
	}[];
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
			namespace: write.namespace ?? "writer:1",
			node: write.node ?? "writer",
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
	expect(readClient({ records }, RUN)?.out.map((row) => row.atSeconds)).toEqual(
		[1, undefined],
	);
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
			{ step: 1, node: "other", result: { other: 1 } },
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

test("desk and change rows say what happened, not their keys", () => {
	const rows = rowsOf({
		events: [
			{
				step: 1,
				value: {
					kind: "desk",
					event: { kind: "phase.entered", phase: "draft" },
				},
			},
			{
				step: 1,
				value: {
					kind: "change",
					change: { kind: "settings", edits: [1, 2, 3, 4, 5] },
				},
			},
			{ step: 1, value: { kind: "change", change: { kind: "verdicts" } } },
			{
				step: 1,
				value: { kind: "change", change: { kind: "draft", edits: [1] } },
			},
		],
	});
	expect(rows.map((row) => [row.kind, row.summary])).toEqual([
		["desk", "phase.entered"],
		["change", "settings (5 edits)"],
		["change", "verdicts"],
		["change", "draft (1 edit)"],
	]);
});

test("a parent-graph event names the root node that ran at its step; a subgraph event keeps its path", () => {
	const rows = rowsOf({
		events: [
			{ namespace: "", step: 16, value: { kind: "text", text: "a" } },
			{ namespace: "", step: 99, value: { kind: "text", text: "b" } },
			{ namespace: "gatherer:7|inner:8", step: 16, value: { kind: "notice" } },
		],
		writes: [
			{ namespace: "", node: "inbox", step: 16, result: { x: 1 } },
			{ namespace: "", node: "other", step: 17, result: { y: 1 } },
		],
	});
	expect(rows.map((row) => `${row.node}@${row.step}`)).toEqual([
		"inbox@16",
		"—@99",
		"inner@16",
	]);
});

test("step progress reads at/of · item, and identical consecutive progress rows fold with a count", () => {
	const progress = {
		kind: "step",
		label: "scan",
		progress: { at: 0, of: 37, item: "offer.pdf" },
	};
	const rows = rowsOf({
		events: [
			{ step: 2, value: progress },
			{ step: 2, value: progress },
			{ step: 2, value: progress },
			{ step: 2, value: { ...progress, progress: { at: 1, of: 37 } } },
		],
	});
	expect(rows.map((row) => [row.summary, row.repeats])).toEqual([
		["scan · 0/37 · offer.pdf", 3],
		["scan · 1/37", undefined],
	]);
});

test("a change names its inner kind: `question.bank` is the channel `questionBank`", () => {
	const [row] = rowsOf({
		events: [
			{
				namespace: "",
				step: 18,
				value: {
					kind: "change",
					change: { kind: "question.bank", questions: [{ id: "q" }] },
				},
			},
		],
		writes: [
			{
				namespace: "",
				node: "gatherer",
				step: 18,
				result: { questionBank: {} },
			},
		],
	});
	expect(row?.match).toEqual({ channel: "questionBank", step: 18 });
	expect(row?.summary).toBe("question.bank (1 question)");
});

test("failing every name, a change matches a channel its node wrote at its step; a write of another node is a mismatch naming what was looked for", () => {
	const events = [
		{
			namespace: "",
			step: 20,
			value: { kind: "change", change: { kind: "brief" } },
		},
	];
	const [byNode] = rowsOf({
		events,
		writes: [{ namespace: "", node: "agent", step: 20, result: { notes: 1 } }],
	});
	expect(byNode?.match).toEqual({ channel: "notes", step: 20 });
	const [elsewhere] = rowsOf({
		events: [
			{
				namespace: "",
				step: 21,
				value: { kind: "change", change: { kind: "brief" } },
			},
		],
		writes: [{ namespace: "", node: "agent", step: 20, result: { notes: 1 } }],
	});
	expect(elsewhere?.match).toBeNull();
	expect(elsewhere?.looked).toBe("brief");
});

test("a payload from another app is summarised by the same rule: no kind, a status, a list", () => {
	const rows = rowsOf({
		events: [
			{ step: 1, value: { type: "progress", pct: 40 } },
			{ step: 1, value: { status: "queued" } },
			{
				step: 1,
				value: { event: { kind: "job.done", id: 1 }, tags: ["a", "b"] },
			},
			{ step: 1, value: { kind: "batch", rows: [1, 2, 3] } },
		],
	});
	expect(rows.map((row) => [row.kind, row.summary])).toEqual([
		["custom", "type, pct"],
		["custom", "status"],
		["custom", "job.done (2 tags)"],
		["batch", "batch (3 rows)"],
	]);
});

test("a change from another app matches its channel by normalised name, then by the node that wrote at its step", () => {
	const [named, byNode] = rowsOf({
		events: [
			{
				namespace: "",
				step: 4,
				value: { kind: "change", channel: "user-prefs" },
			},
			{
				namespace: "",
				step: 5,
				value: { kind: "change", detail: { kind: "x.y" } },
			},
		],
		writes: [
			{ namespace: "", node: "a", step: 4, result: { user_prefs: 1 } },
			{ namespace: "", node: "b", step: 5, result: { other: 1 } },
		],
	});
	expect(named?.match).toEqual({ channel: "user_prefs", step: 4 });
	expect(byNode?.match).toEqual({ channel: "other", step: 5 });
});

test("rows 20 seconds apart carry different offsets from the run start", () => {
	const { records } = recordedRun({
		events: [
			{ step: 1, value: { kind: "notice", n: 1 } },
			{ step: 2, value: { kind: "notice", n: 2 } },
			{ step: 3, value: { kind: "notice", n: 3 } },
		],
	});
	for (const sentMs of [4090, 24090, undefined])
		records.calls.add(RUN, {
			kind: "custom",
			node: "writer",
			path: ["writer"],
			step: 0,
			response: sentMs,
			...(sentMs === undefined ? {} : { sentMs }),
			state: "ended",
			source: "live",
		});
	expect(readClient({ records }, RUN)?.out.map((row) => row.atSeconds)).toEqual(
		[4.09, 24.09, undefined],
	);
});
