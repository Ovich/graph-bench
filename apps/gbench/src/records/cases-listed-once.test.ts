// An experiment opened before its cases were named gets its list once, as the bench opens (runs-page, Cases are named):
// the cases its versions ran on or were asked for, each with its run, in the order they were recorded; no other run's.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import { setupOf } from "./recorded-fixture";

const clock = () => new Date("2026-12-25T10:00:00Z");

test("a file that took a recording's runs is given the list of those its versions ran on, a later run not among them", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-listed-once-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const before = Records.open(folder, { home, clock });
	const setup = setupOf([]);
	const { graph, step = graph } = setup.file.read.workOn;
	const { n } = before.experiments.add("Warmer?", {
		...setup,
		asked: { original: { waves: [{ cases: ["r2"], replays: 3, at: "" }] } },
	});
	for (const [at, name] of ["r3", "r2", "r1"].entries())
		before.cases.fill({
			name,
			graph,
			node: step,
			namespace: "",
			sourceRun: name,
			thread: `thread-${name}`,
			taskId: `task-${name}`,
			step: 1,
			input: {},
			asNode: "__start__",
			configurable: {},
			startedAt: new Date(clock().getTime() - at * 60_000).toISOString(),
			calls: 1,
		});
	const sampleId = `exp:${n}/r1/original/1`;
	before.samples.add({
		id: sampleId,
		caseName: "r1",
		version: "original",
		commit: "abc1234",
		nodes: [],
		sources: {},
		calls: [],
		cost: 0,
		cache: { read: 0, write: 0 },
		ms: 1,
	});
	before.experiments.hold(n, {
		caseName: "r1",
		version: "original",
		k: 1,
		sampleId,
	});
	const { recordsFolder } = before.project;
	before.close();
	const raw = new Database(join(recordsFolder, "records.sqlite"));
	raw.run(
		`UPDATE experiments SET setup = json_set(setup, '$.file.read.cases', json('{"from":"recording:1"}'))`,
	);
	raw.close();

	const records = Records.open(folder, { home, clock });
	expect(
		Object.entries(records.experiments.get(n)?.setup.file.read.cases ?? {}),
	).toEqual([
		["r1", { run: `${graph}/r1` }],
		["r2", { run: `${graph}/r2` }],
	]);
	records.close();
});
