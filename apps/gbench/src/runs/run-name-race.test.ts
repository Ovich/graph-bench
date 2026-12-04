// T4: a bench run's name is given before its row exists; an outside run observed meanwhile takes the next one.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { FolderRuns } from "./folder-runs";

test("a bench start and an observed run racing on one graph get distinct names", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-names-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-04T10:00:00Z");
	const records = Records.open(folder, { home, clock });
	const runs = new FolderRuns(records, {
		folder,
		clock,
		authHeader: undefined,
		records,
	});
	const benchName = runs.newRunName("agent_py");
	// the observer names its run while the bench's still waits on its stream, unrecorded
	const observedName = runs.newRunName("agent_py");
	records.runs.create({
		graphId: "agent_py",
		name: observedName,
		threadId: "t-out",
		runId: "run-out",
		startedBy: "the developer's app",
		byBench: false,
		worktree: "",
		commit: "",
	});
	expect(benchName).toBe("r1");
	expect(observedName).toBe("r2");
	expect(runs.newRunName("agent_py")).toBe("r3");
	records.close();
});
