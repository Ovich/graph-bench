// What runs now, kept (page-apart#D4): written only when it differs, by its own mark, moving no overview; and a purge counted
// once its rows are gone.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import { RECORDS_SCHEMA_VERSION } from "./consts";
import { openReader } from "./reader";

function recordsMade() {
	const home = mkdtempSync(join(tmpdir(), "gbench-now-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const path = join(records.project.recordsFolder, "records.sqlite");
	return { records, path, folder };
}

test("a row is written when it differs alone, moves its own mark and no overview's, and no schema is bumped", () => {
	const { records, path } = recordsMade();
	const overview = () => [
		records.markOf("experiments"),
		records.markOf("spend"),
	];
	const before = overview();
	const line = { doing: "v1: 1 of 18 replays", out: [], before: 0 };
	records.now.keepLine("", line);
	const [mark, written] = [records.now.mark(), records.changeMark()];
	records.now.keepLine("", { ...line });
	records.now.keepLab("pace", undefined);
	expect(records.now.mark()).toBe(mark);
	expect(records.changeMark()).toBe(written);
	records.now.keepLine("", { ...line, doing: "v1: 2 of 18 replays" });
	expect(records.now.mark()).not.toBe(mark);
	expect(records.now.line("")?.doing).toBe("v1: 2 of 18 replays");
	records.now.keepLine("", undefined);
	expect(records.now.line("")).toBeUndefined();
	expect(overview()).toEqual(before);
	const raw = new Database(path, { readonly: true });
	expect(raw.query("SELECT version FROM schema_version").get()).toEqual({
		version: RECORDS_SCHEMA_VERSION,
	});
	raw.close();
	records.close();
});

test("a purge moves `forgotten` once its rows are gone, never before; one that takes nothing moves nothing", () => {
	const { records, path, folder } = recordsMade();
	const of = { checkout: folder, project: folder };
	const reader = openReader(path, of) as NonNullable<
		ReturnType<typeof openReader>
	>;
	const key = { graphId: "agent", name: "r1" };
	const runMade = () =>
		records.runs.create({
			...key,
			threadId: "t",
			runId: "run-1",
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
		});
	records.captured.removeAll();
	records.captured.removeOf({ assistantIds: [], runIds: ["run-1"] });
	records.runDollars.forget();
	expect(reader.forgotten()).toBe(0);
	runMade();
	records.deleteRuns([{ ...key, runId: "run-1" }]);
	expect(reader.forgotten()).toBe(1);
	records.runDollars.keep("run-1", 1, "prices");
	records.runDollars.forget();
	expect(reader.forgotten()).toBe(2);
	runMade();
	// a delete that fails takes nothing with it: the count and the rows go together, or neither
	expect(() =>
		records.transaction(() => {
			records.deleteRuns([{ ...key, runId: "run-1" }]);
			expect([reader.forgotten(), reader.runs.get(key)?.runId]).toEqual([
				2,
				"run-1",
			]);
			throw new Error("the disk is full");
		}),
	).toThrow("the disk is full");
	expect([reader.forgotten(), reader.runs.get(key)?.runId]).toEqual([
		2,
		"run-1",
	]);
	records.purgeEverything();
	expect([reader.forgotten(), reader.runs.get(key)]).toEqual([3, undefined]);
	reader.close();
	records.close();
});
