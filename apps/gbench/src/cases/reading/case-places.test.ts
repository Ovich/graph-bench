// A thread's opening words are read once, until the runs are purged: a name is given again then.
import { expect, test } from "bun:test";
import { folderWith } from "../../calls/capture-fixture-files";
import { casesRecorded } from "./case-places";

test("the opening of a run made after a purge under the same name is its own", () => {
	const { records } = folderWith();
	const run = (runId: string, content: string) =>
		records.runs.create({
			graphId: "agent",
			name: "r1",
			threadId: runId,
			runId,
			startedBy: "graph-bench",
			byBench: true,
			input: { messages: [{ role: "user", content }] },
			worktree: "",
			commit: "",
			startedAt: "2026-12-31T10:00:00.000Z",
		});
	const opens = () =>
		casesRecorded(records, [
			{
				name: "late",
				graph: "agent",
				sourceRun: "r1",
				startedAt: "2026-12-31T10:00:00.000Z",
				said: "",
			},
		]).get("late")?.opens;
	run("run-1", "Where is my parcel?");
	expect(opens()).toBe("Where is my parcel?");
	records.purgeEverything();
	run("run-2", "Cancel my order");
	expect(opens()).toBe("Cancel my order");
});
