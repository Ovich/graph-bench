// The page's server list says each server's capture state (field-017#D8), the words `doctor` prints (capture-hook#D29).
import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { folderWith } from "../calls/capture-fixture-files";
import { stateOf } from "./read-api";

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
