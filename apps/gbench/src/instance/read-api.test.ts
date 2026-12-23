// The page's server list says each server's capture state (field-017#D8), the words `doctor` prints (capture-hook#D29).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StoreView } from "@graph-bench/contracts";
import { Calls } from "../calls";
import { folderWith } from "../calls/capture-fixture-files";
import { setupOf } from "../records/recorded-fixture";
import { Runs } from "../runs";
import {
	runDetailResponse,
	runsResponse,
	stateOf,
	storeResponse,
} from "./read-api";

const line = (fields: Record<string, unknown>) =>
	JSON.stringify({ t: 1, pid: process.pid, ...fields });

/** A folder with a langgraph.json declaring `agent`, served by one attached server whose assistant is `asst-agent`. */
function attachedFolder() {
	const { records, folder, file } = folderWith();
	writeFileSync(
		join(folder, "langgraph.json"),
		JSON.stringify({ graphs: { agent: "./agent.py:graph" } }),
	);
	records.servers.upsert({
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "up",
	});
	records.graphs.upsert({
		graphId: "agent",
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "up",
	});
	const discovery = { assistantOf: () => "asst-agent" };
	const hookWrote = (...lines: string[]) =>
		writeFileSync(file(process.pid), `${lines.join("\n")}\n`);
	const stateNow = () =>
		stateOf({
			records,
			discovery,
			instance: { port: 0, startedAt: "", version: "" },
		});
	const captureOf = () => {
		const [server] = stateNow().servers;
		return [server?.capture, server?.captureReason];
	};
	const loaded = line({ type: "status", phase: "load", cwd: folder });
	return { records, stateNow, hookWrote, captureOf, loaded };
}

test("the graphs with recorded runs that no attached server gives are named, with their runs; those it gives are not", () => {
	const { records, stateNow } = attachedFolder();
	const ran = (graphId: string, name: string) =>
		records.runs.create({
			graphId,
			name,
			runId: `${graphId}-${name}`,
			threadId: "t",
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
		});
	ran("agent", "r1");
	ran("review", "r1");
	ran("review", "r2");
	expect(stateNow().notAttached).toMatchObject([
		{ graph_id: "review", state: "not-attached", runCount: 2 },
	]);
	records.graphs.remove("agent");
	records.servers.remove("http://127.0.0.1:2170");
	expect(stateNow().servers).toEqual([]);
	expect(
		stateNow().notAttached.map(({ graph_id, runCount }) => [
			graph_id,
			runCount,
		]),
	).toEqual([
		["agent", 1],
		["review", 2],
	]);
});

test("a server's capture is off with no hook, loaded before a call, active after one, bypass with its reason", () => {
	const { hookWrote, captureOf, loaded } = attachedFolder();
	expect(captureOf()).toEqual(["off", null]);
	hookWrote(loaded);
	expect(captureOf()).toEqual(["loaded", null]);
	hookWrote(loaded, line({ type: "status", phase: "bypass", reason: "proxy" }));
	expect(captureOf()).toEqual(["bypass", "proxy"]);
	hookWrote(
		loaded,
		line({ type: "start", id: "1", assistant_id: "asst-agent" }),
	);
	expect(captureOf()).toEqual(["active", null]);
	hookWrote(
		loaded,
		line({ type: "start", id: "1", assistant_id: "asst-agent" }),
		line({ type: "status", phase: "bypass", reason: "proxy" }),
	);
	expect(captureOf()).toEqual(["active", "proxy"]);
});

test("T51: a stopped server says no capture state, as doctor says none: never 'no graph call yet' beside its runs", () => {
	const { records, hookWrote, captureOf, loaded } = attachedFolder();
	hookWrote(loaded);
	records.servers.upsert({
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "cant-reach",
	});
	expect(captureOf()).toEqual([undefined, undefined]);
});

test("a server's attach source is served as the page reads it (field-019#D7); the instance serves no sends (key-per-send#1251)", () => {
	const { records } = folderWith();
	records.servers.upsert({
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "up",
		attachedBy: "probe",
	});
	records.graphs.upsert({
		graphId: "agent",
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "up",
	});
	const state = stateOf({
		records,
		discovery: { assistantOf: () => undefined },
		instance: {
			port: 0,
			startedAt: "",
			version: "",
		},
	});
	expect(state.servers[0]).toMatchObject({ attachedBy: "probe" });
	expect(state.servers[0]?.attachedAt).toBeTypeOf("string");
	expect(state.instance).not.toHaveProperty("sends");
});

test("a graph's runs list prices a settled run and leaves a running run's price to its own answer (field-019#D19); the poll prices none (recording#D7)", async () => {
	const { records } = folderWith();
	const create = (name: string, status: "running" | "success") =>
		records.runs.create({
			graphId: "agent",
			name,
			threadId: `t-${name}`,
			runId: `run-${name}`,
			startedBy: "bench",
			byBench: true,
			worktree: "",
			commit: "",
			status,
		});
	create("r1", "success");
	create("r2", "running");
	const polled = stateOf({
		records,
		discovery: { assistantOf: () => undefined },
		instance: { port: 0, startedAt: "", version: "" },
	}).runs;
	expect(polled.every((run) => !("cost" in run))).toBe(true);
	const listed = (await runsResponse(
		records,
		new URL("http://bench/api/runs?graph=agent"),
	).json()) as { name: string }[];
	const byName = (name: string) => listed.find((run) => run.name === name);
	expect(byName("r1")).toHaveProperty("readShare");
	expect(byName("r2")).not.toHaveProperty("cost");
	expect(byName("r2")).not.toHaveProperty("readShare");
	const own = (await runDetailResponse(records, "agent", "r2").json()) as {
		cost: unknown;
		readShare: unknown;
	};
	expect(own).toHaveProperty("cost");
	expect(own).toHaveProperty("readShare");
});

test("doc 1374: the poll gives a run's dollars once its captures settled, kept in the records; none just ended, none running", () => {
	const { records } = folderWith();
	const ended = (name: string, endedMsAgo: number | undefined) => {
		records.runs.create({
			graphId: "application",
			name,
			threadId: "t",
			runId: `run-${name}`,
			startedBy: "app",
			byBench: false,
			worktree: "",
			commit: "",
			status: endedMsAgo === undefined ? "running" : "success",
		});
		if (endedMsAgo !== undefined)
			records.runs.update(
				{ graphId: "application", name },
				{ endedAt: new Date(Date.now() - endedMsAgo).toISOString() },
			);
	};
	ended("r1", 10 * 60_000);
	ended("r2", 5_000);
	ended("r3", undefined);
	const costOf = (name: string) =>
		stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 0, startedAt: "", version: "" },
		}).runs.find((run) => run.name === name)?.cost;
	expect(costOf("r1")).toBe(0);
	expect(costOf("r2")).toBeUndefined();
	expect(costOf("r3")).toBeUndefined();
});

test("the poll counts the experiments for the rail, and says nothing while there is none (GP1 GUI-14)", () => {
	const { records } = folderWith();
	const poll = () =>
		stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 0, startedAt: "", version: "" },
		}).experiments;
	expect(poll()).toBeUndefined();
	records.experiments.add("one", setupOf());
	expect(poll()).toEqual({ count: 1 });
	records.experiments.add("two", setupOf());
	expect(poll()).toEqual({ count: 2 });
});

test("a run's store answers as show --store reads it: its seed, its writes against it; a run without store calls an empty view, so the page's read never fails; only an unknown run is a 404 (store-capture §5, T32, T65)", async () => {
	const made = folderWith();
	const hook = (fields: Record<string, unknown>) =>
		JSON.stringify({ t: Date.now() - 1000, pid: 5, ...fields });
	const namespace = ["profile_writes", "u1"];
	writeFileSync(
		made.file(5),
		`${[
			hook({
				type: "invoke",
				entry: "e1",
				root_run_id: "e1",
				graph: "intake",
				input: { userId: "u1" },
				configurable: {},
			}),
			hook({
				type: "item",
				hash: "h-w0",
				namespace,
				key: "w-0",
				value: { text: "old" },
			}),
			hook({ type: "snapshot", entry: "e1", namespace, items: ["h-w0"] }),
			hook({
				type: "store",
				entry: "e1",
				node: "write",
				step: 2,
				seq: 1,
				op: "put",
				namespace,
				key: "w-0",
				value: { text: "new" },
			}),
		].join("\n")}\n`,
	);
	Calls.captured.readNow(made.records, {
		...made.intake,
		rootsClosed: (closings: Parameters<typeof Runs.closeEntryRuns>[1]) =>
			Runs.closeEntryRuns(made.records, closings),
		keptEntry: (invoked) => Runs.keepEntry(made.records, made.folder, invoked),
	});
	const run = made.records.runs.ofRunId("e1");
	const answer = storeResponse(made.records, {
		graphId: "intake",
		run: run?.name ?? "",
	});
	expect(answer.status).toBe(200);
	const view = (await answer.json()) as StoreView;
	expect(view.seedNamespaces).toEqual([{ namespace, size: 1 }]);
	expect(view.changes).toEqual([
		{
			namespace,
			key: "w-0",
			change: "edit",
			before: { text: "old" },
			after: { text: "new" },
		},
	]);
	expect(view.ops.map(({ op }) => op)).toEqual(["put"]);
	expect(
		storeResponse(made.records, { graphId: "intake", run: "r404" }).status,
	).toBe(404);
	made.records.runs.create({
		graphId: "intake",
		name: "r9",
		threadId: "t-r9",
		runId: "run-r9",
		startedBy: "bench",
		byBench: true,
		worktree: "",
		commit: "",
		status: "success",
	});
	const plain = storeResponse(made.records, { graphId: "intake", run: "r9" });
	expect(plain.status).toBe(200);
	expect(((await plain.json()) as StoreView).ops).toEqual([]);
});

test("L-7: each graph's runs the app's invocations made are counted, on a server's graph and on one no server gives", () => {
	const { records, stateNow } = attachedFolder();
	const ran = (graphId: string, name: string, startedBy: string) =>
		records.runs.create({
			graphId,
			name,
			runId: `${graphId}-${name}`,
			threadId: "t",
			startedBy,
			byBench: startedBy === "graph-bench",
			worktree: "",
			commit: "",
		});
	ran("agent", "r1", "app");
	ran("agent", "r2", "graph-bench");
	ran("review", "r1", "app");
	const [server] = stateNow().servers;
	expect(
		server?.graphs.map(({ graph_id, runCount, appRunCount }) => [
			graph_id,
			runCount,
			appRunCount,
		]),
	).toEqual([["agent", 2, 1]]);
	expect(
		stateNow().notAttached.map(({ graph_id, runCount, appRunCount }) => [
			graph_id,
			runCount,
			appRunCount,
		]),
	).toEqual([["review", 1, 1]]);
});

test("each graph says how many of its runs are nested in another graph's run, by that graph, and when its newest began", async () => {
	const { nestedProject } = await import("../runs/nested-run.fixture");
	const { records } = nestedProject();
	const graphs = stateOf({
		records,
		discovery: { assistantOf: () => undefined },
		instance: { port: 0, startedAt: "", version: "" },
	}).servers.flatMap((server) => server.graphs);
	const nested = graphs.find((graph) => graph.graph_id === "profile_reading");
	const root = graphs.find((graph) => graph.graph_id === "intake");
	expect(nested?.nestedRunCounts).toEqual({ intake: 1 });
	expect(root?.nestedRunCounts).toBeUndefined();
	expect(nested?.lastRunAt).toBe(
		records.runs.list({ graphId: "profile_reading", limit: 1 })[0]?.startedAt,
	);
});

test("L-7: a graph the app captured runs of is never its down server's can't-reach: up while recording, else no server state", () => {
	const { records, stateNow } = attachedFolder();
	records.servers.upsert({
		url: "http://127.0.0.1:2170",
		language: "python",
		state: "cant-reach",
	});
	for (const graphId of ["agent", "settle"])
		records.graphs.upsert({
			graphId,
			url: "http://127.0.0.1:2170",
			language: "python",
			state: "cant-reach",
		});
	const ran = (graphId: string, startedBy: string) =>
		records.runs.create({
			graphId,
			name: "r1",
			runId: `${graphId}-r1`,
			threadId: "t",
			startedBy,
			byBench: startedBy === "graph-bench",
			worktree: "",
			commit: "",
		});
	ran("agent", "app");
	ran("settle", "graph-bench");
	const statesOf = () =>
		stateNow().servers.flatMap((server) =>
			server.graphs.map((graph) => [graph.graph_id, graph.state]),
		);
	records.recordings.start();
	expect(statesOf()).toEqual([
		["agent", "up"],
		["settle", "cant-reach"],
	]);
	records.recordings.stop();
	expect(statesOf()).toEqual([
		["agent", undefined],
		["settle", "cant-reach"],
	]);
});
