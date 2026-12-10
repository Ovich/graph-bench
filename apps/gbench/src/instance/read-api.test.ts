// The page's server list says each server's capture state (field-017#D8), the words `doctor` prints (capture-hook#D29).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderWith } from "../calls/capture-fixture-files";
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
	const captureOf = () => {
		const [server] = stateOf({
			records,
			discovery,
			instance: { port: 0, startedAt: "", version: "" },
		}).servers;
		return [server?.capture, server?.captureReason];
	};
	const loaded = line({ type: "status", phase: "load", cwd: folder });
	return { hookWrote, captureOf, loaded };
}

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

test("a server's attach source and the instance's sends are served as the page reads them (field-019#D5, #D7)", () => {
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
			sends: { available: false, reason: "no key" },
		},
	});
	expect(state.servers[0]).toMatchObject({ attachedBy: "probe" });
	expect(state.servers[0]?.attachedAt).toBeTypeOf("string");
	expect(state.instance.sends).toEqual({ available: false, reason: "no key" });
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
