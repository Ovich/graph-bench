// NEW-20: `run --config-file '@last'` takes the configurable of the graph's newest recorded run that had one.
import { expect, test } from "bun:test";
import { folderWith } from "../calls/capture-fixture-files";
import { lastConfigOf } from "./run-verbs";

test("the newest run with a config gives it; a graph with none gives nothing", () => {
	const { records } = folderWith();
	const runOf = (name: string, config?: Record<string, unknown>) =>
		records.runs.create({
			graphId: "agent",
			name,
			threadId: `t-${name}`,
			runId: `lg-${name}`,
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
			startedAt: new Date().toISOString(),
			...(config ? { config } : {}),
		});
	expect(lastConfigOf({ records }, "agent")).toBeUndefined();
	runOf("r1", { user: "a" });
	runOf("r2", { user: "b" });
	runOf("r3");
	expect(lastConfigOf({ records }, "agent")).toEqual({ user: "b" });
	expect(lastConfigOf({ records }, "other")).toBeUndefined();
});
