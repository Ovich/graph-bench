// A run that can't be replayed says why, with what to type.
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { runAsCase } from "./run-as-case";

test("a whole graph's run kept without the hook gives the command that runs the app with it", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-no-hook-"));
	const records = Records.open(folder, {
		home: folder,
		clock: () => new Date(0),
	});
	records.runs.create({
		graphId: "orders",
		name: "r1",
		runId: "run-1",
		threadId: "t",
		startedBy: "unknown",
		byBench: false,
		worktree: "",
		commit: "",
	});
	const run = records.runs.get({ graphId: "orders", name: "r1" });
	if (!run) throw new Error("not recorded");
	expect(
		runAsCase(
			records,
			folder,
			{ graph: "orders" },
			{ ...run, status: "success" },
		),
	).toEqual({
		why: "it was recorded without the capture hook, so its store was not kept: run it again with it, gbench record -- <your app's start command>",
	});
	records.close();
});
