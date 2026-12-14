// A records database written by a newer gbench is refused, not read or migrated (see-graph#D10).
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records, RecordsTooNew } from ".";
import { RECORDS_SCHEMA_VERSION } from "./consts";

test("records from a newer schema are refused, by the writer and the reader", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	records.activity.add({ kind: "verb", act: false, text: "ran" });
	records.close();

	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const newer = new Database(path);
	newer.run("UPDATE schema_version SET version = version + 1");
	newer.close();

	expect(() => Records.open(folder, { home, clock: () => new Date() })).toThrow(
		RecordsTooNew,
	);
	expect(() => Records.read(folder, { home })).toThrow(
		"written by a newer gbench",
	);
});

// A v2 database (sprint 4's) is upgraded in place when the instance opens it (call-labs#D13, as G3-D10); since schema 8 its
// recorded rows are cleared (one format, recording-storage#1241).
test("v2 records are upgraded in place: the calls cleared, raw_input and the labs' tables there", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	Records.open(folder, { home, clock: () => new Date() }).close();
	const v2 = new Database(path);
	for (const table of ["labs", "variants", "tries", "reads"])
		v2.run(`DROP TABLE ${table}`);
	v2.run("ALTER TABLE calls DROP COLUMN raw_input");
	v2.run("UPDATE schema_version SET version = 2");
	v2.run(
		`INSERT INTO calls (graph_id, run_name, seq, kind, n, node, path, step, state, source) VALUES ('agent', 'r1', 1, 'model', 1, 'think', '["think"]', 1, 'ended', 'live')`,
	);
	v2.close();

	const records = Records.open(folder, { home, clock: () => new Date() });
	const run = { graphId: "agent", name: "r1" };
	expect(records.calls.get(run, 1)).toBeUndefined();
	records.calls.add(run, {
		kind: "model",
		n: 1,
		node: "think",
		path: ["think"],
		step: 1,
		state: "ended",
		source: "live",
	});
	records.calls.update(run, 1, { rawInput: [[{ role: "user" }]] });
	expect(records.calls.get(run, 1)?.rawInput).toEqual([[{ role: "user" }]]);
	records.labs.create({
		name: "warm",
		source: { from: "new" },
		folder: join(home, "labs", "warm"),
	});
	expect(records.labs.list().map((lab) => lab.name)).toEqual(["warm"]);
	records.close();

	const reopened = new Database(path);
	expect(
		reopened
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version,
	).toBe(RECORDS_SCHEMA_VERSION);
	reopened.close();
});

// A v3 database (sprint 5's) is upgraded in place (experiments#D13): its tries cleared since schema 8 (recording-storage#1241), the experiments' tables exist, the spend sums per question.
test("v3 records are upgraded in place: old tries cleared, the question's spend summed across its experiments", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	Records.open(folder, { home, clock: () => new Date() }).close();
	const v3 = new Database(path);
	for (const table of ["experiments", "experiment_events", "verdicts"])
		v3.run(`DROP TABLE ${table}`);
	v3.run("DROP INDEX tries_by_experiment; DROP INDEX tries_by_spend");
	v3.run("ALTER TABLE tries DROP COLUMN experiment");
	v3.run("ALTER TABLE activity DROP COLUMN experiment");
	v3.run("UPDATE schema_version SET version = 3");
	v3.run(
		"INSERT INTO tries (variant, round, n, kind, status, cost) VALUES ('base', 1, 1, 'try', 'answered', 0.01)",
	);
	v3.close();

	const records = Records.open(folder, { home, clock: () => new Date() });
	expect(records.tries.ofVariant("base")).toEqual([]);
	const mandate = {
		question: "Shorter?",
		good: "every fact",
		read: [],
		budget: 0.05,
		involve: { mode: "together" as const },
		peers: [],
	};
	const first = records.experiments.open({ question: "Shorter?", mandate });
	const second = records.experiments.open({
		question: " Shorter? ",
		mandate,
	});
	records.experiments.open({ question: "Other", mandate });
	for (const [variant, experiment, cost] of [
		["a", first, 0.02],
		["b", second, 0.03],
	] as const)
		records.tries.add({
			variant,
			round: 1,
			n: 1,
			kind: "try",
			status: "answered",
			cost,
			experiment,
		});
	expect(records.experiments.questionSpendOf("Shorter?")).toBeCloseTo(0.05);
	expect(records.experiments.spendOf(second)).toBeCloseTo(0.03);
	expect(records.experiments.current()?.question).toBe("Other");
	records.close();

	const reopened = new Database(path);
	expect(
		reopened
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version,
	).toBe(RECORDS_SCHEMA_VERSION);
	reopened.close();
});

// exp-spend (#1248): a v8 store from before `runs.experiment` gains the column in place; its runs read untagged.
test("a store without runs.experiment gains it in place; old runs read untagged", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date();
	const records = Records.open(folder, { home, clock });
	records.runs.create({
		graphId: "g",
		name: "r1",
		threadId: "t1",
		runId: "lg-1",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	records.close();
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const older = new Database(path);
	older.run("ALTER TABLE runs DROP COLUMN experiment");
	older.close();

	const reopened = Records.open(folder, { home, clock });
	expect(
		reopened.runs.get({ graphId: "g", name: "r1" })?.experiment,
	).toBeUndefined();
	expect(reopened.runs.ofQuestion("q")).toEqual([]);
	reopened.close();
});

// ideas-and-judge#1265: the columns a released bench (0.1.10) does not write are added in place, its rows kept and empty there.
test("0.1.10's records gain the new columns in place: the same version, every verdict and grade kept", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-records-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const open = () => Records.open(folder, { home, clock: () => new Date() });
	open().close();
	const before = new Database(path);
	for (const [table, column] of [
		["verdicts", "next_move"],
		["verdicts", "proposed"],
		["grades", "check_name"],
		["grades", "blind"],
	])
		before.run(`ALTER TABLE ${table} DROP COLUMN ${column}`);
	before.run(
		"INSERT INTO verdicts (experiment, variant, kind, what, by, state, at) VALUES (1, 'a-2', 'next', 'w', 'agent', 'held', '2026-12-11T10:00:00Z')",
	);
	before.run(
		"INSERT INTO grades (kind, variant, n, ok, why, by, at) VALUES ('try', 'a-2', 1, 1, 'w', 'ids', '2026-12-11T10:00:00Z')",
	);
	before.close();
	const records = open();
	expect(records.verdicts.of(1)).toEqual([
		expect.objectContaining({ kind: "next", nextMove: undefined }),
	]);
	const [grade] = records.grades.list({ variant: "a-2" });
	expect(grade).toMatchObject({ by: "ids", ok: true });
	expect(grade?.check).toBeUndefined();
	records.close();
	const after = new Database(path);
	expect(
		after
			.query<{ version: number }, []>("SELECT version FROM schema_version")
			.get()?.version,
	).toBe(8);
	after.close();
});
