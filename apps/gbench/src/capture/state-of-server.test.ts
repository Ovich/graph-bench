// capture-hook#D29: doctor reads capture only for a server serving a graph of this folder's langgraph.json.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captureFolderOf } from "./hook-location";
import { Capture } from "./index";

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
	const declared = { folder: project, graphs: [{ id: "agent" }] };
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
