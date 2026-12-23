// runs-cases-waves#D12: an upgrade to schema 12 removes the experiments of earlier versions, their drafts and what a line at
// work left, after a copy; what was recorded, the budget and the settings stay, and the numbers go on.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spendingOf } from "../cost";
import { setCap } from "../cost/spending-cap";
import { LINE_MARKS, Records } from ".";
import { setupOf } from "./recorded-fixture";

const clock = () => new Date("2026-12-23T20:00:00Z");

test("schema 11 with an experiment at work and a draft: none of them on 12, the runs, the budget and the settings as they were, a next experiment after the last", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-schema-12-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const before = Records.open(folder, { home, clock });
	before.recordings.start();
	before.runs.create({
		graphId: "agent",
		name: "r1",
		threadId: "t",
		runId: "run-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	setCap(before, 20, "go on", clock().toISOString());
	before.meta.set("a setting", "kept");
	before.experiments.add("Warmer?", setupOf([]));
	const atWork = before.experiments.add("Sooner?", setupOf([]));
	before.setups.put({
		path: join(folder, "draft.yaml"),
		file: "draft.yaml",
		graph: "agent",
		at: clock().toISOString(),
		done: 1,
		drafted: { at: clock().toISOString(), kept: 1, models: [] },
		questions: { written: 0, of: 1, better: 0, mustNotWorsen: 0 },
		budget: {},
	});
	for (const mark of Object.values(LINE_MARKS)) before.meta.set(mark, "[]");
	const kept = (records: Records) => ({
		runs: records.runs.list({ limit: 100 }),
		recordings: records.recordings.list(),
		budget: spendingOf(records),
		setting: records.meta.get("a setting"),
	});
	const was = kept(before);
	const { recordsFolder } = before.project;
	before.close();
	const raw = new Database(join(recordsFolder, "records.sqlite"));
	raw.run("UPDATE schema_version SET version = 11");
	raw.close();

	const records = Records.open(folder, { home, clock });
	expect(records.experiments.list()).toEqual([]);
	expect(records.setups.list()).toEqual([]);
	for (const mark of Object.values(LINE_MARKS))
		expect(records.meta.get(mark)).toBeUndefined();
	expect(was.runs).toHaveLength(1);
	expect(kept(records)).toEqual(was);
	expect(records.experiments.add("Again?", setupOf([])).n).toBe(atWork.n + 1);
	records.close();
	const copy = join(recordsFolder, "records-schema11.sqlite");
	expect(existsSync(copy)).toBe(true);
	const copied = new Database(copy, { readonly: true });
	expect(copied.query("SELECT COUNT(*) AS n FROM experiments").get()).toEqual({
		n: 2,
	});
	copied.close();
});
