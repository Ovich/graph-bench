// The page's server list says each server's capture state (field-017#D8), the words `doctor` prints (capture-hook#D29).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderWith } from "../calls/capture-fixture-files";
import { setupOf } from "../records/recorded-fixture";
import { runDetailResponse, runsResponse, stateOf } from "./read-api";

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
