// `GET /api/range/<view>`: a range's rows and totals are the per-run answers', a run called by another is its outer
// run's, a part ends at a whole run, and a range asked again sends what moved.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { join } from "node:path";
import type {
	CacheRun,
	CallRow,
	RangeAnswerOf,
	RangeView,
	RunCost,
	RunStateView,
	StateViewRun,
	StoreView,
} from "@graph-bench/contracts";
import { folderWith, NOW } from "../calls/capture-fixture-files";
import type { Records } from "../records";
import { nestedProject } from "../runs/nested-run.fixture";
import {
	cacheResponse,
	callsResponse,
	clientResponse,
	costResponse,
	rangeResponse,
	stateViewResponse,
	storeResponse,
} from "./run-answers";

const DAY = Date.parse("2026-12-24T08:00:00.000Z");
const isoAt = (minute: number) => new Date(DAY + minute * 60_000).toISOString();
const USAGE = {
	input_tokens: 5_000,
	output_tokens: 20,
	input_token_details: { cache_read: 0, cache_creation: 4_000 },
};

/** A run of the bench begun at that minute, one minute long, its calls each writing the same marked prompt. */
function addRun(
	records: Records,
	name: string,
	minute: number,
	{ graphId = "agent", calls = 1, isRunning = false, error = "" } = {},
) {
	const run = { graphId, name };
	records.runs.create({
		...run,
		threadId: `thread-${name}`,
		runId: `lg-${graphId}-${name}`,
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: isoAt(minute),
	});
	for (let n = 1; n <= calls; n++) addCall(records, run, n);
	if (!isRunning)
		records.runs.update(run, {
			status: error ? "error" : "success",
			endedAt: isoAt(minute + 1),
			...(error ? { error } : {}),
		});
	return run;
}

const addCall = (
	records: Records,
	run: { graphId: string; name: string },
	n: number,
	sentMs = n * 100,
) =>
	records.calls.add(run, {
		kind: "model",
		n,
		node: "think",
		path: ["think"],
		step: n,
		model: "claude-haiku-5-5",
		context: [
			{
				role: "system",
				parts: [
					{ type: "text", text: "Rules.", cacheControl: { type: "ephemeral" } },
				],
			},
			{ role: "user", parts: [{ type: "text", text: `question ${n}` }] },
		],
		usage: USAGE,
		sentMs,
		firstContentMs: sentMs + 50,
		endedMs: sentMs + 90,
		state: "ended",
		source: "live",
	});

async function ask<View extends RangeView>(
	records: Records,
	view: View,
	query: Record<string, string> = {},
): Promise<RangeAnswerOf<View>> {
	const url = new URL(`http://bench/api/range/${view}`);
	for (const [key, value] of Object.entries(query))
		url.searchParams.append(key, value);
	const response = await rangeResponse(records, view, url);
	expect(response.status).toBe(200);
	return (await response.json()) as RangeAnswerOf<View>;
}

const storeLine = (entry: string, seq: number, call: object) => ({
	t: NOW - 500 + seq,
	pid: 5,
	type: "store",
	entry,
	node: "save",
	step: 1,
	seq,
	namespace: ["notes"],
	...call,
});

const rowsOf = async (
	records: Records,
	params: { graphId: string; run: string },
) => (await callsResponse(records, params).json()) as CallRow[];

const ofDay = { from: isoAt(0), to: isoAt(600) };
const namesOf = (answer: { runs: { address: string }[] }) =>
	answer.runs.map((run) => run.address);

test("a range's rows are each run's own answer, and its totals their sum", async () => {
	const { records } = folderWith();
	addRun(records, "r1", 0, { calls: 2 });
	addRun(records, "r2", 30);
	addRun(records, "r3", 31, { graphId: "other", error: "it broke\nat line 3" });
	addRun(records, "r4", 120, { calls: 0 });
	addRun(records, "late", 700);
	const answer = await ask(records, "calls", ofDay);
	expect(namesOf(answer)).toEqual([
		"agent/r1",
		"agent/r2",
		"other/r3",
		"agent/r4",
	]);
	let cost = 0;
	for (const run of answer.runs) {
		const params = { graphId: run.graphId, run: run.name };
		expect(answer.rows[run.address] ?? []).toEqual(
			await rowsOf(records, params),
		);
		const own = (await costResponse(records, params).json()) as {
			cost: number;
			calls: number;
		};
		expect([run.cost, run.calls]).toEqual([own.cost, own.calls]);
		cost += own.cost;
	}
	expect(cost).toBeGreaterThan(0);
	expect(answer.totals).toMatchObject({
		runs: 4,
		failed: 1,
		calls: 4,
		rows: 4,
		notPriced: 0,
	});
	expect(answer.totals.cost).toBeCloseTo(cost, 12);
	expect(answer.nothing).toEqual({
		"agent/r4": "none",
	});
	expect(answer.runs[2]?.error).toBe("it broke");
	expect(answer.graphs).toEqual([
		{ graphId: "agent", runs: 3, nested: 0 },
		{ graphId: "other", runs: 1, nested: 0 },
	]);
});

test("a run called by another is no run of the range: the outer one names it and holds its calls", async () => {
	const { records } = nestedProject();
	const answer = await ask(records, "calls");
	expect(answer.runs).toHaveLength(1);
	const [run] = answer.runs;
	expect(run?.graphId).toBe("intake");
	expect(run?.nested.map((each) => each.graphId)).toEqual(["profile_reading"]);
	expect(run?.recorded).toEqual({ input: true, output: false, steps: false });
	expect(answer.rows[run?.address ?? ""]?.[0]?.nestedRun).toBe(
		`profile_reading/${run?.nested[0]?.name}`,
	);
	expect(answer.graphs).toEqual([
		{ graphId: "intake", runs: 1, nested: 0 },
		{ graphId: "profile_reading", runs: 1, nested: 1 },
	]);
	const filtered = await ask(records, "runs", { graph: "profile_reading" });
	expect(namesOf(filtered)).toEqual(namesOf(answer));
	expect(namesOf(await ask(records, "runs", { graph: "none" }))).toEqual([]);
	// the figure beside a graph is what the filter then shows, however often a run called it
	addRun(records, "p9", 0, { graphId: "profile_reading" });
	const { graphs } = await ask(records, "runs");
	expect(graphs.find((each) => each.graphId === "profile_reading")).toEqual({
		graphId: "profile_reading",
		runs: 2,
		nested: 1,
	});
	for (const { graphId, runs } of graphs)
		expect((await ask(records, "runs", { graph: graphId })).totals.runs).toBe(
			runs,
		);
});

test("asked again, a range sends only the runs that moved", async () => {
	const { records } = folderWith();
	addRun(records, "r1", 0);
	const live = addRun(records, "r2", 200, { calls: 0, isRunning: true });
	const first = await ask(records, "calls", ofDay);
	const still = await ask(records, "calls", { ...ofDay, changed: first.stamp });
	expect(still.since).toBe(first.stamp);
	expect(still.runs).toEqual([]);

	addCall(records, live, 1);
	const moved = await ask(records, "calls", { ...ofDay, changed: still.stamp });
	expect(namesOf(moved)).toEqual(["agent/r2"]);
	expect(moved.rows["agent/r2"]).toEqual(
		await rowsOf(records, { graphId: "agent", run: "r2" }),
	);
	expect(moved.totals).toMatchObject({ runs: 2, running: 1, calls: 2 });

	const other = await ask(records, "calls", { ...ofDay, changed: "older.7" });
	expect(other.since).toBeUndefined();
	expect(namesOf(other)).toEqual(["agent/r1", "agent/r2"]);
});

test("a run whose cache another run's new call explains has moved too, and a deleted one is said gone", async () => {
	const { records } = folderWith();
	addRun(records, "r1", 0);
	const live = addRun(records, "r2", 0, { calls: 0, isRunning: true });
	const first = await ask(records, "calls", ofDay);
	expect(first.rows["agent/r1"]?.[0]?.outcome).toBe("written");
	// sent before r1's, still unanswered when r1's was: both write the same prefix
	addCall(records, live, 1, 60);
	const moved = await ask(records, "calls", { ...ofDay, changed: first.stamp });
	expect(namesOf(moved)).toEqual(["agent/r1", "agent/r2"]);
	expect(moved.rows["agent/r1"]?.[0]?.outcome).toBe("double write");

	const database = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
	);
	database.run("DELETE FROM calls WHERE run_name = 'r2'");
	database.run("DELETE FROM runs WHERE name = 'r2'");
	database.close();
	const left = await ask(records, "calls", { ...ofDay, changed: moved.stamp });
	expect(left.gone).toEqual(["agent/r2"]);
	expect(namesOf(left)).toEqual(["agent/r1"]);
	expect(left.rows["agent/r1"]?.[0]?.outcome).toBe("written");
});

test("a long range comes in parts of whole runs, the newest first, its totals the whole range's", async () => {
	const { records } = folderWith();
	for (const [at, name] of ["r1", "r2", "r3", "r4"].entries())
		addRun(records, name, at * 120, { calls: 1_100 });
	const newest = await ask(records, "calls", ofDay);
	expect(namesOf(newest)).toEqual(["agent/r3", "agent/r4"]);
	expect(newest.totals).toMatchObject({ runs: 4, rows: 4_400 });
	expect(newest.earlier?.runs).toBe(2);
	const before = await ask(records, "calls", {
		...ofDay,
		before: newest.earlier?.before ?? "",
	});
	expect(namesOf(before)).toEqual(["agent/r1", "agent/r2"]);
	expect(before.earlier).toBeUndefined();
	expect(before.totals).toEqual(newest.totals);
});

test("runs begun at one instant are all sent, once, whatever the parts' edges cut between", async () => {
	const { records } = folderWith();
	// written in an order that is not their addresses'
	for (const name of ["r4", "r1", "r5", "r3", "r2"])
		addRun(records, name, 0, { calls: 1_100 });
	const sent: string[] = [];
	let before: string | undefined;
	do {
		const part = await ask(records, "calls", {
			...ofDay,
			...(before ? { before } : {}),
		});
		sent.unshift(...namesOf(part));
		before = part.earlier?.before;
	} while (before);
	expect(sent).toEqual(["r1", "r2", "r3", "r4", "r5"].map((n) => `agent/${n}`));
});

test("a run whose calls were not kept is told from one that made none: no cost is known of it", async () => {
	const { records } = folderWith();
	addRun(records, "r1", 0, { calls: 0 });
	const outside = { graphId: "agent", name: "r2" };
	records.runs.create({
		...outside,
		threadId: "t2",
		runId: "lg-r2",
		startedBy: "another client",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: isoAt(5),
	});
	const both = await ask(records, "calls");
	expect(both.runs.map((run) => [run.callsFrom, run.cost])).toEqual([
		["stream", 0],
		["pending", null],
	]);
	expect(both.nothing).toEqual({
		"agent/r1": "none",
		"agent/r2": "calls-not-kept",
	});
	expect(both.totals).toMatchObject({
		calls: 0,
		withoutCalls: 1,
		unseen: 1,
		cost: null,
	});
	const alone = await ask(records, "calls", { from: isoAt(0), to: isoAt(1) });
	expect(alone.totals).toMatchObject({ withoutCalls: 0, cost: 0 });
	addRun(records, "r3", 6);
	const { cost } = (await ask(records, "calls")).totals;
	expect(cost).toBeGreaterThan(0);
});

test("Calls' totals are the whole range's, whatever part is sent: steps, tools, what failed, what was cut, the longest", async () => {
	const { records } = nestedProject();
	const first = addRun(records, "r1", 0, { calls: 2_000 });
	const base = { node: "think", path: ["think"], step: 1, sentMs: 5 };
	records.calls.add(first, {
		...base,
		kind: "tool",
		endedMs: 9_000,
		state: "failed",
		source: "live",
	});
	records.calls.add(first, {
		...base,
		kind: "model",
		n: 2_001,
		model: "claude-opus-5-5",
		endedMs: 4_005,
		state: "failed",
		source: "live",
	});
	addRun(records, "r2", 30, { calls: 1_500 });
	const answer = await ask(records, "calls");
	expect(namesOf(answer)).not.toContain("agent/r1");
	expect(answer.totals).toMatchObject({
		tools: 1,
		failedCalls: 2,
		cut: { calls: 0, reasons: [] },
		live: 0,
		longest: { address: "agent/r1/2001", node: "think", tookMs: 4_000 },
		customEvents: 0,
	});
	expect(answer.totals.models).toEqual(
		expect.arrayContaining(["claude-haiku-5-5", "claude-opus-5-5"]),
	);
	expect(answer.totals.steps).toEqual([
		{ graphId: "intake", path: ["profile_reading", "profile_read"], calls: 1 },
		{ graphId: "agent", path: ["think"], calls: 3_501 },
	]);
	const one = await ask(records, "calls", { graph: "intake" });
	expect(one.totals).toMatchObject({ failedCalls: 0, tools: 0 });
	expect(one.totals.steps).toHaveLength(1);
});

test("Client's, Store's and State's totals count every run's own", async () => {
	const { records } = nestedProject(
		[{}],
		[
			storeLine("e1", 0, { op: "get", key: "k1", result: null }),
			storeLine("e1", 1, { op: "put", key: "k1", value: { n: 1 } }),
			storeLine("e1", 2, { op: "put", key: "k1", value: { n: 2 } }),
			storeLine("e2", 3, { op: "delete", key: "k1" }),
			storeLine("e2", 4, { op: "delete", key: "k1" }),
			storeLine("e2", 5, {
				op: "put",
				key: "k2",
				value: 1,
				beforeNotRead: true,
			}),
		],
	);
	const run = addRun(records, "r1", 0, { calls: 0 });
	for (const [at, value] of [
		{ kind: "step", label: "one" },
		{ kind: "change", channel: "nowhere", value: 1 },
		{ kind: "note", text: "x" },
	].entries()) {
		records.state.addCustomEvent(run, { namespace: "", step: 1, value });
		records.calls.add(run, {
			kind: "custom",
			node: "write",
			path: ["write"],
			step: 1,
			response: value,
			sentMs: [500, 700, 3_700][at] ?? 0,
			state: "ended",
			source: "live",
		});
	}
	const client = (await ask(records, "client")).totals;
	expect(client).toMatchObject({
		events: 3,
		kinds: [
			{ kind: "step", rows: 1 },
			{ kind: "change", rows: 1 },
			{ kind: "note", rows: 1 },
		],
		changes: 1,
		mismatches: 1,
		slowestFirst: { address: "agent/r1/client/out/1", seconds: 0.5 },
		longestSilence: { address: "agent/r1/client/out/3", n: 3, seconds: 3 },
	});
	const store = (await ask(records, "store")).totals;
	expect(store.ops).toEqual({ get: 1, search: 0, put: 3, delete: 2 });
	// a put again is an edit, a delete of nothing no removal, a put of an item it had not seen no new one
	expect(store.kinds).toEqual({
		added: 1,
		edited: 1,
		removed: 1,
		written: 2,
		read: 1,
		missed: 0,
	});
	expect(store).toMatchObject({ misses: 0, searchedOutside: 0 });
	records.state.setSchemas("agent", {
		stateSchema: { properties: { topic: { type: "string" } } },
	});
	records.state.addCheckpoint(run, {
		checkpointId: "c1",
		namespace: "",
		step: 1,
		next: [],
		values: { topic: 7 },
		createdAt: isoAt(0),
	});
	expect((await ask(records, "state")).totals.mismatches).toBe(1);
});

test("a range with no run names the newest day that has some", async () => {
	const { records } = folderWith();
	addRun(records, "r1", 0);
	addRun(records, "r2", 1);
	const empty = await ask(records, "runs", {
		from: isoAt(60 * 24 * 3),
		to: isoAt(60 * 24 * 4),
	});
	expect(empty.runs).toEqual([]);
	expect(empty.totals).toMatchObject({ runs: 0, calls: 0, cost: 0 });
	expect(empty.newest?.runs).toBe(2);
	const day = new Date(empty.newest?.from ?? "");
	expect([day.getHours(), day.getMinutes()]).toEqual([0, 0]);
	const there = await ask(records, "runs", {
		from: empty.newest?.from ?? "",
		to: empty.newest?.to ?? "",
	});
	expect(there.runs).toHaveLength(2);
});

test("Client: each run's own reading, long text cut, an app's input as the hook kept it, a called run named", async () => {
	const { records } = nestedProject();
	const long = "word ".repeat(400);
	const run = addRun(records, "r1", 0, { calls: 0 });
	records.runs.update(run, { values: { reply: long, items: [1, 2, 3] } });
	records.state.addCustomEvent(run, {
		namespace: "writer:1",
		step: 1,
		value: { kind: "text", text: long },
	});
	const answer = await ask(records, "client");
	const app = answer.runs.find((each) => each.graphId === "intake");
	const given = { kind: "input", value: { userId: "u1" } } as const;
	expect(
		answer.rows[app?.address ?? ""]?.map((row) => [
			row.in,
			row.output,
			row.nestedRun,
		]),
	).toEqual([
		[[given], null, undefined],
		[[given], null, `profile_reading/${app?.nested[0]?.name}`],
	]);
	const own = (await clientResponse(records, {
		graphId: "agent",
		run: "r1",
	}).json()) as { out: { payload: { text: string } }[] };
	expect(own.out[0]?.payload.text).toBe(long);
	const [row] = answer.rows["agent/r1"] ?? [];
	expect(row?.out.map((each) => [each.n, each.kind, each.node])).toEqual([
		[1, "text", "writer"],
	]);
	expect(JSON.stringify(row).length).toBeLessThan(1_800);
	expect(row?.output).toEqual({ reply: expect.any(String), items: [1, 2, 3] });
	expect(answer.totals.rows).toBe(4);
});

test("Cost: the sums of each run's own answer, a node by the graph whose node it is", async () => {
	const { records } = nestedProject();
	addRun(records, "r1", 0, { calls: 2 });
	addRun(records, "r2", 30, { graphId: "other" });
	const answer = await ask(records, "cost");
	const own = await Promise.all(
		answer.runs.map(
			async (run) =>
				(await costResponse(records, {
					graphId: run.graphId,
					run: run.name,
				}).json()) as RunCost,
		),
	);
	const sum = (of: (cost: RunCost) => number) =>
		own.reduce((total, each) => total + of(each), 0);
	const { totals } = answer;
	expect(totals.cost).toBeCloseTo(
		sum((each) => each.cost ?? 0),
		12,
	);
	expect([totals.calls, totals.input, totals.output, totals.rows]).toEqual([
		4,
		sum((each) => each.input),
		sum((each) => each.output),
		4,
	]);
	expect(totals.dollars?.written).toBeCloseTo(
		sum((each) => each.dollars?.written ?? 0),
		12,
	);
	expect(
		totals.perNode.map((node) => [node.graphId, node.path, node.calls]),
	).toEqual(
		expect.arrayContaining([
			["agent", ["think"], 2],
			["other", ["think"], 1],
			["profile_reading", ["profile_read"], 1],
		]),
	);
});

test("Cache: each run's own reading, its blocks joined between the markers; what could have been read, by node", async () => {
	const { records } = nestedProject();
	const first = addRun(records, "r1", 0, { calls: 0 });
	const second = addRun(records, "r2", 0, { calls: 0 });
	// each before the other's answer: the second writes what the first writes
	addCall(records, first, 1, 100);
	addCall(records, second, 1, 110);
	const answer = await ask(records, "cache");
	const own = (await cacheResponse(
		records,
		{ graphId: "agent", run: "r2" },
		new URL("http://bench/"),
	).json()) as CacheRun;
	const [row] = answer.rows["agent/r2"] ?? [];
	expect(row?.doubleWrites).toEqual(own.doubleWrites);
	expect(row?.doubleWrites[0]?.addresses).toEqual([
		"agent/r1/0001",
		"agent/r2/0001",
	]);
	expect(row?.calls[0]).toMatchObject({
		outcome: "double write",
		missed: 4_000,
		blocks: [{ address: "system[0]" }, { address: "messages[0].content[0]" }],
		markers: [{ block: 0 }],
	});
	const app = answer.runs.find((each) => each.graphId === "intake");
	expect(answer.rows[app?.address ?? ""]?.[0]?.calls[0]?.nestedRun).toBe(
		`profile_reading/${app?.nested[0]?.name}`,
	);
	expect(answer.totals).toMatchObject({ rows: 3 });
	const [worst, ...rest] = answer.totals.perNode;
	expect(worst).toMatchObject({
		graphId: "agent",
		path: ["think"],
		calls: 2,
		missed: 4_000,
		written: 8_000,
	});
	expect(rest.map((node) => [node.graphId, node.missed])).toEqual([
		["profile_reading", 0],
	]);
});

test("Store: a run's own store in one row, each operation with its time and the called run that made it", async () => {
	const lines = [
		storeLine("e1", 1, { op: "put", key: "k1", value: { n: 1 } }),
		storeLine("e2", 2, { op: "get", key: "k1", result: null }),
	];
	const { records } = nestedProject([{}], lines);
	addRun(records, "r1", 0);
	const answer = await ask(records, "store");
	const app = answer.runs.find((each) => each.graphId === "intake");
	const params = { graphId: "intake", run: app?.name ?? "" };
	const own = (await storeResponse(records, params).json()) as StoreView;
	expect(own.ops).toHaveLength(2);
	const [row, ...more] = answer.rows[app?.address ?? ""] ?? [];
	expect(more).toEqual([]);
	expect(row).toEqual({
		...own,
		ops: own.ops.map((op, at) => ({
			...op,
			at: new Date(lines[at]?.t ?? 0).toISOString(),
			atMs: (lines[at]?.t ?? 0) - Date.parse(app?.startedAt ?? ""),
			...(at === 1
				? { nestedRun: `profile_reading/${app?.nested[0]?.name}` }
				: {}),
		})),
	});
	// the bench's own run, with no hook: that it made none is not known
	expect(answer.nothing).toEqual({ "agent/r1": "no-store-hook" });
	expect(answer.totals).toMatchObject({ rows: 2, unseen: 1 });

	records.purgeStore({ every: true });
	const purged = await ask(records, "store", { changed: answer.stamp });
	expect(purged.since).toBeUndefined();
	expect(purged.totals.rows).toBe(0);
});

test("State: a run's channels as its own answer has them; with no step kept, what it ended with against what it was given", async () => {
	const { records } = folderWith();
	records.state.setSchemas("agent", {
		stateSchema: { properties: { topic: { type: "string" }, notes: {} } },
	});
	const stepped = addRun(records, "r1", 0, { calls: 0 });
	for (const [step, notes] of [[], ["a"], ["a", "b"]].entries())
		records.state.addCheckpoint(stepped, {
			namespace: "",
			checkpointId: `c${step}`,
			step,
			source: "loop",
			next: [],
			values: { topic: "trees", notes },
			createdAt: isoAt(0),
		});
	addRun(records, "r2", 1, { calls: 0 });
	records.runs.create({
		graphId: "agent",
		name: "app",
		threadId: "t",
		runId: "lg-app",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: isoAt(2),
		input: {
			topic: "trees",
			draft: "x",
			said: [
				{
					lc: 1,
					type: "constructor",
					id: ["langchain_core", "messages", "HumanMessage"],
					kwargs: { content: "hello", id: "m1" },
				},
			],
		},
		// the same message, as a state gives it back
		values: {
			topic: "forests",
			said: [{ id: "m1", content: "hello", type: "human" }],
		},
	});
	records.runs.create({
		graphId: "agent",
		name: "cut",
		threadId: "t2",
		runId: "lg-cut",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: isoAt(3),
		input: { topic: "trees" },
	});
	records.runs.create({
		graphId: "agent",
		name: "secret",
		threadId: "t3",
		runId: "lg-secret",
		startedBy: "app",
		byBench: false,
		worktree: "",
		commit: "",
		startedAt: isoAt(4),
		input: { topic: "0123", notes: [{ id: "4567", n: 1 }, { id: "89ab" }] },
		values: {
			topic: "<redacted>",
			notes: [{ id: "<redacted>", n: 2 }, { id: "<redacted>" }],
		},
	});
	const answer = await ask(records, "state");
	const view = (await stateViewResponse(records, {
		graphId: "agent",
		run: "r1",
	}).json()) as RunStateView;
	const [own] = view.runs;
	const {
		calls: _,
		costUsd: __,
		readShare: ___,
		input: ____,
		ranked,
		...state
	} = own as StateViewRun;
	const [row] = answer.rows["agent/r1"] ?? [];
	expect(row).toMatchObject({
		...state,
		// a line names what was written, and by which node; of the run, with its value before and after
		steps: state.steps.map((step) => ({
			...step,
			changes: step.changes.map(({ channel, writer }) => ({ channel, writer })),
		})),
		changes: state.changes.map(({ channel, writer, old, new: now }) => ({
			channel,
			writer,
			...(old === undefined ? {} : { old }),
			new: now,
		})),
		stepsRecorded: true,
		endRecorded: true,
		ranked: ranked.map(({ channel, size }) => ({ channel, size })),
	});
	expect(row?.end.map((each) => [each.channel, each.value, each.step])).toEqual(
		[
			["topic", "trees", 0],
			["notes", ["a", "b"], 2],
		],
	);
	const [app] = answer.rows["agent/app"] ?? [];
	expect(app).toMatchObject({
		stepsRecorded: false,
		steps: [],
		mismatches: [],
	});
	expect(
		app?.changes.map((each) => [each.channel, each.old, each.new]),
	).toEqual([["topic", "trees", "forests"]]);
	expect(app?.ranked).toMatchObject([
		{
			channel: "topic",
			first: { path: "", old: "trees", new: "forests" },
			paths: 1,
		},
	]);
	// what it ended with was not kept: what it was given is no "not changed"
	expect(answer.rows["agent/cut"]).toMatchObject([
		{
			stepsRecorded: false,
			endRecorded: false,
			changes: [],
			ranked: [],
			end: [{ channel: "topic", value: "trees" }],
		},
	]);
	expect(app?.end.map((each) => [each.channel, each.value])).toEqual([
		["topic", "forests"],
		["draft", "x"],
		// inside a list, an item is read when it is opened
		["said", [{}]],
	]);
	// what the hook redacted is no change
	expect(answer.rows["agent/secret"]?.[0]?.ranked).toMatchObject([
		{ channel: "notes", first: { old: 1, new: 2 }, paths: 1 },
	]);
	expect(answer.nothing).toEqual({
		"agent/r2": "state-not-kept",
	});
	expect(answer.totals.channels.agent?.map((each) => each.channel)).toEqual([
		"topic",
		"notes",
	]);
	// the declared ones, and `draft` and `said` the app was given beside them
	expect(answer.totals).toMatchObject({
		rows: 10,
		changed: 2,
		declared: 4,
		unseen: 1,
		withoutSteps: 3,
		withoutEnd: 1,
	});
});

test("Graph: in how many runs of each graph something was recorded of a node, a called run's apart", async () => {
	const { records } = nestedProject(
		[{}],
		[storeLine("e1", 1, { op: "put", key: "k1", value: 1 })],
	);
	for (const [name, minute] of [
		["r1", 0],
		["r2", 5],
	] as const) {
		const run = addRun(records, name, minute, { calls: 1 });
		const task = { namespace: "", node: "think", taskId: `t-${name}`, step: 1 };
		records.tasks.add(run, { ...task, startedAt: isoAt(minute) });
		records.tasks.end(run, task.taskId, {
			endedAt: new Date(Date.parse(isoAt(minute)) + 400).toISOString(),
			...(name === "r2" ? { error: "it broke" } : {}),
		});
		records.state.setTaskResult(run, {
			...task,
			result: { topic: 1, notes: [] },
		});
	}
	const inner = { namespace: "research:7", node: "write", taskId: "t-in" };
	records.tasks.add(
		{ graphId: "agent", name: "r1" },
		{ ...inner, step: 1, startedAt: isoAt(0) },
	);
	const drawn = (id: string) => ({ nodes: [{ id }], edges: [] });
	for (const [node, at] of [
		["old", -9_000],
		["think", 1],
		["later", 9_000_000],
	] as const)
		records.structures.keep(
			"agent",
			{ xray: drawn(node), flat: drawn(node) },
			isoAt(at),
		);
	const { sums } = (await ask(records, "graph")).totals;
	// only a change between two of its runs is one within the range
	expect(sums.map((sum) => sum.definitionChanged)).toEqual([
		[isoAt(1)],
		[],
		[],
	]);
	expect(
		sums.map((sum) => [sum.graphId, sum.runs, sum.withTasks, sum.calledOnly]),
	).toEqual([
		["agent", 2, 2, false],
		["intake", 1, 0, false],
		["profile_reading", 1, 0, true],
	]);
	const nodeOf = (at: number, id: string) =>
		sums[at]?.nodes.find(({ node }) => node === id);
	expect(nodeOf(0, "think")).toMatchObject({
		runs: 2,
		failed: 1,
		calls: 2,
		ms: 800,
		writes: 4,
	});
	expect(nodeOf(0, "think")).toMatchObject({ untimed: 0 });
	expect(nodeOf(0, "research:write")).toMatchObject({
		runs: 1,
		ms: null,
		untimed: 1,
	});
	// told by its inner node alone
	expect(nodeOf(0, "research")).toMatchObject({ runs: 1, calls: 0 });
	expect(nodeOf(1, "save")).toMatchObject({ runs: 1, storeOps: 1 });
	expect(nodeOf(2, "profile_read")).toMatchObject({ runs: 1, calls: 1 });
});

test("what is no moment and what is no view say so", async () => {
	const { records } = folderWith();
	const statusOf = async (view: string, query: string) =>
		(
			await rangeResponse(
				records,
				view,
				new URL(`http://bench/api/range/${view}?${query}`),
			)
		).status;
	expect(await statusOf("runs", "from=yesterday")).toBe(400);
	expect(await statusOf("nodes", "")).toBe(404);
});

test("the last minutes keep a run under way as they begin, whole, once ended too, from no more than an hour before; a range that begins elsewhere is answered whole", async () => {
	const { records } = folderWith();
	addRun(records, "stuck", -90, { isRunning: true });
	addRun(records, "over", 0);
	addRun(records, "long", 5, { isRunning: true });
	addRun(records, "short", 21);
	const asked = { from: isoAt(20), to: isoAt(80) };
	const names = async (query: Record<string, string>) => {
		const answer = await ask(records, "calls", query);
		return { answer, names: answer.runs.map(({ name }) => name).join() };
	};
	expect((await names(asked)).names).toBe("short");
	const first = await names({ ...asked, underWay: "1" });
	expect(first.names).toBe("long,short");
	records.runs.update(
		{ graphId: "agent", name: "long" },
		{ status: "success", endedAt: isoAt(20.5) },
	);
	const ended = await names({
		...asked,
		underWay: "1",
		changed: first.answer.stamp,
	});
	expect(ended.names).toBe("long");
	expect(ended.answer.since).toBe(first.answer.stamp);
	const later = await names({
		from: isoAt(20.7),
		to: isoAt(80),
		underWay: "1",
		changed: ended.answer.stamp,
	});
	expect(later.names).toBe("short");
	expect(later.answer.since).toBeUndefined();
});

test("the last minutes begin with a run under way of the graph and the thread asked for, never with another's", async () => {
	const { records } = folderWith();
	addRun(records, "before", 10);
	addRun(records, "long", 5, { graphId: "other", isRunning: true });
	addRun(records, "short", 21);
	const names = async (query: Record<string, string>) =>
		(
			await ask(records, "calls", {
				from: isoAt(20),
				to: isoAt(80),
				underWay: "1",
				...query,
			})
		).runs.map(({ name }) => name);
	expect(await names({ graph: "agent" })).toEqual(["short"]);
	expect(await names({ thread: "thread-short" })).toEqual(["short"]);
	expect(await names({ graph: "other" })).toEqual(["long"]);
});
