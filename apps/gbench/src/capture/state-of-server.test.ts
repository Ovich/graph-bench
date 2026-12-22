// capture-hook#D29: doctor reads capture only for a server serving a graph of this folder's langgraph.json.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureFolderOf } from "./hook-location";
import { Capture, captureStateText } from "./index";

test("a foreign server reads off whatever the folder's hooks wrote; the folder's own server reads its state", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	const project = realpathSync(
		mkdtempSync(join(tmpdir(), "gbench-state-project-")),
	);
	const folder = captureFolderOf(project, home);
	mkdirSync(folder, { recursive: true });
	writeFileSync(
		join(folder, `${process.pid}.jsonl`),
		`${JSON.stringify({ t: 1, pid: process.pid, type: "status", phase: "load", cwd: project })}\n`,
	);
	const declared = {
		configFile: join(project, "langgraph.json"),
		folder: project,
		language: "js" as const,
		graphs: [
			{
				id: "agent",
				file: "agent.ts",
				exportName: "graph",
				language: "js" as const,
			},
		],
	};
	const own = [{ graph_id: "agent", assistant_id: "a-1" }];
	const foreign = [{ graph_id: "application", assistant_id: "a-2" }];
	expect(Capture.stateOf(project, declared, own, home)).toEqual({
		kind: "loaded",
	});
	expect(Capture.stateOf(project, declared, foreign, home)).toEqual({
		kind: "off",
	});
	expect(Capture.stateOf(project, declared, [], home)).toEqual({ kind: "off" });
});

test("before a server's first graph call: on when its env file names the capture, off when it does not", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-state-home-"));
	const project = realpathSync(
		mkdtempSync(join(tmpdir(), "gbench-state-project-")),
	);
	const declared = {
		configFile: join(project, "langgraph.json"),
		folder: project,
		language: "js" as const,
		graphs: [
			{
				id: "agent",
				file: "agent.ts",
				exportName: "graph",
				language: "js" as const,
			},
		],
	};
	const own = [{ graph_id: "agent", assistant_id: "a-1" }];
	// no capture file yet: the hook makes it at the first graph call
	expect(Capture.stateOf(project, declared, own, home)).toEqual({
		kind: "off",
	});
	writeFileSync(
		join(project, ".env"),
		`NODE_OPTIONS=--import "file:///home/capture/0.1.8/node/capture.mjs"\nGBENCH_CAPTURE_DIR=${captureFolderOf(project, home)}\n`,
	);
	expect(Capture.stateOf(project, declared, own, home)).toEqual({
		kind: "loaded",
	});
	expect(captureStateText(Capture.stateOf(project, declared, own, home))).toBe(
		"capture on · no graph call since it started",
	);
});
