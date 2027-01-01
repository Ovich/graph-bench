// The page's server list says each server's capture state (field-017#D8), the words `doctor` prints (capture-hook#D29).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderWith } from "../calls/capture-fixture-files";
import { stateOf } from "./polled-state.fixture";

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

test("L-7: a graph the app captured runs of is never its down server's can't-reach: up, as the bench always records", () => {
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
});
