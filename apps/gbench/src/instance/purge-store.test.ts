// T95: the store the hook kept (entries, store calls, snapshots, items, outside reads) under every purge form and under
// retention; its lines out of the capture files; a kept case's and an experiment's store kept, and said.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { Calls } from "../calls";
import {
	callLines,
	clock,
	folderWith,
	NOW,
	runWithModelCalls,
	tagsOf,
} from "../calls/capture-fixture-files";
import { CaptureIntake } from "../calls/capture-intake";
import type { Records } from "../records";
import { fileListing, setupOf } from "../records/recorded-fixture";
import { purgeVerb } from "./purge-verb";

/** A pid no live process has. */
const DEAD_PID = 999_999_980;

const purgeRequest = (
	args: string[],
	flags: Record<string, string | boolean> = {},
) => ({ verb: "purge" as const, args, flags, folder: "" });

/** One invocation's store lines (FORMAT.md): its invoke, its items, the snapshot holding them, a store call, an outside read. */
function storeLines(
	pid: number,
	entry: string,
	keys: string[],
	invoked: object = {},
): string[] {
	const line = (fields: object) =>
		JSON.stringify({ t: NOW - 1000, pid, ...fields });
	const namespace = ["documents", "u1"];
	return [
		line({
			type: "invoke",
			entry,
			root_run_id: entry,
			graph: "agent",
			input: { secret: `input of ${entry}` },
			configurable: { user: `config of ${entry}` },
			...invoked,
		}),
		...keys.map((key) =>
			line({ type: "item", hash: `h-${key}`, namespace, key, value: key }),
		),
		line({
			type: "snapshot",
			entry,
			namespace,
			items: keys.map((key) => `h-${key}`),
		}),
		line({
			type: "store",
			entry,
			node: "read",
			step: 1,
			seq: 1,
			op: "get",
			namespace,
			key: keys[0],
			result: null,
		}),
		line({
			type: "outside_read",
			entry,
			node: "read",
			step: 1,
			kind: "http",
			host: "api.example",
			path: "/x",
		}),
	];
}

/** Two runs of graph `agent`: r1 (lg-run-1, thread t1) holding e1, r2 (lg-run-2, thread t2) holding e2; e1 alone holds item `secret`. */
function twoRunsWithStore(pid = DEAD_PID) {
	const made = folderWith();
	const { records, file } = made;
	runWithModelCalls(records, []);
	records.runs.create({
		graphId: "agent",
		name: "r2",
		threadId: "t2",
		runId: "lg-run-2",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
		startedAt: clock().toISOString(),
	});
	writeFileSync(
		file(pid),
		`${[
			...storeLines(pid, "e1", ["secret", "shared"], { run_id: "lg-run-1" }),
			...storeLines(pid, "e2", ["shared"], { run_id: "lg-run-2" }),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, made.intake);
	const raw = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
		{ strict: true },
	);
	const context = {
		folder: made.folder,
		clock,
		authHeader: undefined,
		records,
	};
	return { ...made, raw, context };
}

/** What each store table holds: the entries by id, the item hashes, the other rows counted. */
function storeHeld(raw: Database) {
	const all = (sql: string) =>
		(raw.query(sql).all() as { v: string | number }[]).map((row) => row.v);
	return {
		entries: all("SELECT entry AS v FROM entries ORDER BY entry"),
		items: all("SELECT hash AS v FROM items ORDER BY hash"),
		storeOps: all("SELECT entry AS v FROM store_ops ORDER BY entry"),
		snapshots: all("SELECT entry AS v FROM snapshots ORDER BY entry"),
		outsideReads: all("SELECT entry AS v FROM outside_reads ORDER BY entry"),
	};
}

const onlyE2 = {
	entries: ["e2"],
	items: ["h-shared"],
	storeOps: ["e2"],
	snapshots: ["e2"],
	outsideReads: ["e2"],
};

test("T95 purge <graph>/<run>: its store rows go, an item another holds stays; its lines leave the ended file and never come back", async () => {
	const { records, raw, context, file, intake } = twoRunsWithStore();
	expect(storeHeld(raw).entries).toEqual(["e1", "e2"]);
	const purged = await purgeVerb(context, purgeRequest(["agent/r1"]));
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.text).toContain(
		"purged the store of 1 invocation (inputs, configurables, store calls, snapshots) and 1 store item no other one holds",
	);
	expect(purged.text).toContain(
		"rewrote 1 capture file without their store lines",
	);
	expect(storeHeld(raw)).toEqual(onlyE2);
	const text = readFileSync(file(DEAD_PID), "utf8");
	expect(text).not.toContain('"entry":"e1"');
	expect(text).not.toContain("h-secret");
	expect(text).toContain('"entry":"e2"');
	records.captured.setFileOffset(`${DEAD_PID}.jsonl`, 0);
	Calls.captured.readNow(records, intake);
	expect(storeHeld(raw)).toEqual(onlyE2);
});

test("T95 purge <graph>/thread:<id>: the store of that thread's runs goes, another thread's stays", async () => {
	const { raw, context } = twoRunsWithStore();
	const purged = await purgeVerb(context, purgeRequest(["agent/thread:t1"]));
	expect(purged.exit).toBe(EXIT.done);
	expect(storeHeld(raw)).toEqual(onlyE2);
});

test("T95 purge <graph>: its store goes, but a kept case's, said with the case it fills", async () => {
	const { raw, context } = twoRunsWithStore();
	raw.run(
		`INSERT INTO cases (name, graph_id, node, namespace, source_run, task_id, step, input, as_node, configurable, started_at, calls, added)
			VALUES ('kept-one', 'agent', 'agent', '', 'r2', 'e2', 0, '{}', 'agent', '{}', ?, 0, ?)`,
		[clock().toISOString(), clock().toISOString()],
	);
	const purged = await purgeVerb(context, purgeRequest(["agent"]));
	expect(purged.exit).toBe(EXIT.done);
	expect(storeHeld(raw)).toEqual(onlyE2);
	expect(purged.text).toContain(
		"kept agent/r2 whole: it fills the case kept-one;",
	);
});

test("final-walk: a thread's purge names what it kept by its run's address, beside the case it fills", async () => {
	const { raw, context } = twoRunsWithStore();
	raw.run(
		`INSERT INTO cases (name, graph_id, node, namespace, source_run, task_id, step, input, as_node, configurable, started_at, calls, added)
			VALUES ('r5', 'agent', 'agent', '', 'r2', 'e2', 0, '{}', 'agent', '{}', ?, 0, ?)`,
		[clock().toISOString(), clock().toISOString()],
	);
	const purged = await purgeVerb(context, purgeRequest(["agent/thread:t2"]));
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.text).toContain("kept agent/r2 whole: it fills the case r5;");
});

test("T95 purge (every graph's): every store goes", async () => {
	const { raw, context } = twoRunsWithStore();
	const purged = await purgeVerb(context, purgeRequest([]));
	expect(purged.text).toContain("purged the store of 2 invocations");
	expect(storeHeld(raw).entries).toEqual([]);
	expect(storeHeld(raw).items).toEqual([]);
});

test("T95 purge --all: every store table empty, said", async () => {
	const { raw, context } = twoRunsWithStore();
	const purged = await purgeVerb(
		context,
		purgeRequest([], { all: true, ok: "delete it all" }),
	);
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.text).toContain("the store of 2 invocations");
	expect(storeHeld(raw)).toEqual({
		entries: [],
		items: [],
		storeOps: [],
		snapshots: [],
		outsideReads: [],
	});
});

test("T95 purge --older-than: the store of the old runs goes with them", async () => {
	const { raw, context } = twoRunsWithStore();
	const day = 86_400_000;
	raw.run(
		"UPDATE runs SET status = 'success', started_at = ?, ended_at = ? WHERE name = 'r1'",
		[
			new Date(NOW - 3 * day).toISOString(),
			new Date(NOW - 2 * day).toISOString(),
		],
	);
	const purged = await purgeVerb(
		context,
		purgeRequest([], { "older-than": "1d" }),
	);
	expect(purged.exit).toBe(EXIT.done);
	expect(purged.text).toContain("purged the store of 1 invocation");
	expect(storeHeld(raw)).toEqual(onlyE2);
});

test("T95 purge exp:<n>: its own replays' store goes, a replay another experiment holds stays, said", async () => {
	const { records, raw, context, intake } = twoRunsWithStore();
	const experimentOf = (name: string) => {
		const setup = setupOf();
		const { n } = records.experiments.add(name, {
			...setup,
			file: { ...setup.file, path: join(context.folder, `${name}.yaml`) },
		});
		records.experiments.state(n, "ended");
		return n;
	};
	const [first, second] = [experimentOf("first"), experimentOf("second")];
	const replay = (k: number) => `exp:${first}/c/v1/${k}`;
	for (const k of [0, 1]) {
		records.samples.add({
			id: replay(k),
			caseName: "c",
			version: "v1",
			commit: "abc1234",
			nodes: [],
			sources: {},
			calls: [],
			cost: 0,
			cache: { read: 0, write: 0 },
			ms: 1,
		});
		records.experiments.hold(first, {
			caseName: "c",
			version: "v1",
			k,
			sampleId: replay(k),
		});
	}
	records.experiments.hold(second, {
		caseName: "c",
		version: "v1",
		k: 1,
		sampleId: replay(1),
	});
	const versions = join(records.project.captureFolder, "versions", "v1");
	mkdirSync(versions, { recursive: true });
	writeFileSync(
		join(versions, `${DEAD_PID}.jsonl`),
		`${[
			...storeLines(DEAD_PID, "x0", ["replayed"], { replay: replay(0) }),
			...storeLines(DEAD_PID, "x1", ["shared"], { replay: replay(1) }),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(storeHeld(raw).entries).toEqual(["e1", "e2", "x0", "x1"]);
	const purged = await purgeVerb(context, purgeRequest([`exp:${first}`]));
	expect(purged.exit).toBe(EXIT.done);
	expect(storeHeld(raw).entries).toEqual(["e1", "e2", "x1"]);
	expect(storeHeld(raw).items).not.toContain("h-replayed");
	expect(purged.text).toContain(
		`kept the store of 1 invocation: exp:${second} still needs it`,
	);
	expect(
		readFileSync(join(versions, `${DEAD_PID}.jsonl`), "utf8"),
	).not.toContain('"entry":"x0"');
});

test("T95 retention: the store of a root with no run in its tree goes after the days; a kept run's stays", () => {
	const { records, raw, file, intake } = twoRunsWithStore();
	writeFileSync(
		file(DEAD_PID + 1),
		`${storeLines(DEAD_PID + 1, "o1", ["orphan"], { run_id: "dropped-run" }).join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(storeHeld(raw).entries).toEqual(["e1", "e2", "o1"]);
	CaptureIntake.applyRetention(records, {
		...intake,
		clock: () => new Date(NOW + 30 * 86_400_000),
		isGone: () => true,
	});
	expect(storeHeld(raw).entries).toEqual(["e1", "e2"]);
	expect(storeHeld(raw).items).toEqual(["h-secret", "h-shared"]);
});

test("T95 a running server's file of today keeps the purged store's lines, said; they never come back, and its items stay for its later snapshots", async () => {
	const { records, raw, context, file, intake } = twoRunsWithStore(process.pid);
	const before = readFileSync(file(process.pid), "utf8");
	const purged = await purgeVerb(context, purgeRequest(["agent/r1"]));
	expect(purged.text).toContain(
		`1 invocation's store lines stay in a running server's file of today (${file(process.pid)})`,
	);
	expect(readFileSync(file(process.pid), "utf8")).toBe(before);
	expect(storeHeld(raw).entries).toEqual(["e2"]);
	expect(storeHeld(raw).items).toEqual(["h-secret", "h-shared"]);
	records.captured.setFileOffset(`${process.pid}.jsonl`, 0);
	Calls.captured.readNow(records, intake);
	expect(storeHeld(raw).entries).toEqual(["e2"]);
});

/** An app's run of `outer`, and the run of `agent` it called with a model call in it; then a graph no langgraph.json names,
 * called on its own: a call and a store with no run. All two days old. */
function callerAndCalled() {
	const { records, raw, context, file, intake } = twoRunsWithStore();
	const pid = DEAD_PID + 2;
	const callIn = (n: number, entry: string) =>
		callLines(pid, n, NOW - 900, tagsOf("think", { run_id: entry, entry }));
	writeFileSync(
		file(pid),
		`${[
			...storeLines(pid, "o1", ["outer"], { graph: "outer" }),
			...storeLines(pid, "n1", ["inner"], {
				root_run_id: "o1",
				parentEntry: "o1",
			}),
			...callIn(1, "n1"),
			...storeLines(pid, "x1", ["unnamed"], { graph: "LangGraph" }),
			...callIn(2, "x1"),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	for (const [graphId, runId] of [
		["outer", "o1"],
		["agent", "n1"],
	] as const)
		records.runs.create({
			graphId,
			name: "r9",
			threadId: "t9",
			runId,
			startedBy: "app",
			byBench: false,
			worktree: "",
			commit: "",
			startedAt: clock().toISOString(),
		});
	const before = (days: number) =>
		new Date(NOW - days * 86_400_000).toISOString();
	raw.run(
		"UPDATE runs SET status = 'success', started_at = ?1, ended_at = ?1 WHERE name = 'r9'",
		[before(2)],
	);
	for (const table of ["entries", "captured_calls"])
		raw.run(
			`UPDATE ${table} SET started_at = ? WHERE entry IN ('o1', 'n1', 'x1')`,
			[before(2)],
		);
	const purge = () =>
		purgeVerb(context, purgeRequest([], { "older-than": "1d" }));
	return { records, raw, context, purge, before, path: file(pid) };
}

const filledBy = (records: Records, graph: string) =>
	records.cases.fill({
		name: "refund",
		graph,
		node: graph,
		namespace: "",
		sourceRun: "r9",
		thread: "t9",
		taskId: "",
		step: 0,
		input: {},
		asNode: "__start__",
		configurable: {},
		startedAt: clock().toISOString(),
		calls: 1,
	});

test.each(["outer", "agent"])(
	"purge --older-than: a run of %s that fills a case keeps the run it called and the one that called it, their calls and store, and says how many",
	async (graph) => {
		const { records, raw, purge } = callerAndCalled();
		filledBy(records, graph);
		const purged = await purge();
		expect(purged.text).toContain(
			"kept 2 runs as old: 1 fills a case, 1 is called by a run that stays, or calls one",
		);
		expect(purged.data).toMatchObject({ runs: 0, kept: 2 });
		expect(records.runs.countOf("outer")).toBe(1);
		// r9, with r1 and r2 of today
		expect(records.runs.countOf("agent")).toBe(3);
		expect(records.captured.ofRun("o1")).toHaveLength(1);
		expect(storeHeld(raw).entries).toEqual(["e1", "e2", "n1", "o1"]);
	},
);

test("purge --older-than: a run that is not as old keeps the older one it called", async () => {
	const { records, raw, purge, before } = callerAndCalled();
	raw.run("UPDATE runs SET ended_at = ? WHERE run_id = 'o1'", [before(0)]);
	expect((await purge()).text).toContain(
		"kept 1 run as old: it is called by a run that stays, or calls one",
	);
	expect(records.runs.countOf("agent")).toBe(3);
	expect(records.captured.ofRun("o1")).toHaveLength(1);
});

test("purge --older-than: the calls and store of no run go by their own age, said, their lines too; what a kept run holds stays", async () => {
	const { records, raw, purge, path } = callerAndCalled();
	filledBy(records, "outer");
	const purged = await purge();
	expect(purged.text).toContain(
		"removed 1 captured call of no run kept, older than 1d",
	);
	expect(purged.data).toMatchObject({ callsOfNoRun: 1 });
	expect(records.captured.count()).toBe(1);
	expect(storeHeld(raw).entries).not.toContain("x1");
	expect(readFileSync(path, "utf8")).not.toContain('"entry":"x1"');
	expect(readFileSync(path, "utf8")).toContain('"entry":"n1"');

	// a graph with no name, called inside a kept run: that run's
	raw.run("DELETE FROM runs WHERE run_id = 'n1'");
	expect((await purge()).text).not.toContain("captured call of no run");
});

test("retention: the call of a graph with no name, called inside a kept run, stays with it", () => {
	const { records, raw, before } = callerAndCalled();
	raw.run("DELETE FROM runs WHERE run_id = 'n1'");
	records.captured.removeStartedBefore(before(1));
	expect(records.captured.ofRun("o1")).toHaveLength(1);
	expect(records.captured.count()).toBe(1);
});

const EVERY_TARGET = [
	"",
	"outer",
	"agent",
	"outer/r9",
	"agent/r9",
	"outer/thread:t9",
	"agent/thread:t9",
];

test.each(
	["outer", "agent"].flatMap((filler) =>
		EVERY_TARGET.map((target) => [filler, target] as const),
	),
)(
	"a run of %s that fills a case stays whole under purge %s, with the run it called or that called it, and says so",
	async (filler, target) => {
		const { records, raw, context } = callerAndCalled();
		filledBy(records, filler);
		const beside = filler === "outer" ? "agent" : "outer";
		const purged = await purgeVerb(
			context,
			purgeRequest(target ? [target] : []),
		);
		expect(purged.exit).toBe(EXIT.done);
		expect(purged.text).toContain(
			`kept ${filler}/r9 whole, with ${beside}/r9 (one called the other): it fills the case refund; while it does, only gbench purge --all deletes it`,
		);
		expect(purged.text).not.toContain("still needs it");
		expect(purged.text).not.toContain("nothing captured");
		expect(purged.text).not.toContain("(gbench purge outer)");
		expect(purged.data).toMatchObject({
			keptForCases: [
				{ run: `${filler}/r9`, cases: ["refund"], beside: [`${beside}/r9`] },
			],
		});
		expect(records.captured.ofRun("o1")).toHaveLength(1);
		expect(storeHeld(raw).entries).toEqual(
			expect.arrayContaining(["n1", "o1"]),
		);
		// what fills no case goes as asked
		if (!target) {
			expect(records.captured.count()).toBe(1);
			expect(storeHeld(raw).entries).toEqual(["n1", "o1"]);
		}
	},
);

test("a kept run names the experiment that lists its case, and purge --all takes it as everything else", async () => {
	const { records, context } = callerAndCalled();
	filledBy(records, "agent");
	const { file } = setupOf();
	const { n } = records.experiments.add("warmer?", {
		...setupOf(),
		file: {
			...file,
			read: {
				...fileListing(["refund"]).read,
				workOn: { graph: "agent" },
			},
		},
	});
	records.experiments.state(n, "ended");
	expect((await purgeVerb(context, purgeRequest(["agent/r9"]))).text).toContain(
		`it fills the case refund of exp:${n};`,
	);
	await purgeVerb(context, purgeRequest([], { all: true, ok: "all of it" }));
	expect(records.captured.count()).toBe(0);
	expect(records.runs.countOf("agent")).toBe(0);
});

test("T95 purge <graph>: another graph's invocation that ran it inside stays whole, said", async () => {
	const { records, raw, context, file, intake } = twoRunsWithStore();
	const pid = DEAD_PID + 2;
	writeFileSync(
		file(pid),
		`${[
			...storeLines(pid, "o1", ["outer"], { graph: "outer" }),
			...storeLines(pid, "n1", ["inner"], {
				root_run_id: "o1",
				parentEntry: "o1",
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(records, intake);
	expect(storeHeld(raw).entries).toEqual(["e1", "e2", "n1", "o1"]);
	const purged = await purgeVerb(context, purgeRequest(["agent"]));
	expect(purged.exit).toBe(EXIT.done);
	expect(storeHeld(raw).entries).toEqual(["n1", "o1"]);
	expect(storeHeld(raw).items).toEqual(["h-inner", "h-outer"]);
	expect(purged.text).toContain(
		"kept: the store of 1 invocation of outer that ran agent inside",
	);
	expect(readFileSync(file(pid), "utf8")).toContain('"entry":"n1"');
});
