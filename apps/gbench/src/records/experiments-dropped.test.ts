// T26: an upgrade that drops the experiments made before it keeps what the page says where one of them was open: when,
// from which format, how many, and the copy of the records as they were.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stateOf } from "../instance/polled-state.fixture";
import { Records } from ".";

test("a drop of older experiments is kept with its copy, and the page's state carries it", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-dropped-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const clock = () => new Date("2026-12-22T00:41:00Z");
	let records = Records.open(folder, { home, clock });
	expect(
		stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 1, startedAt: "", version: "" },
		}).experiments,
	).toBeUndefined();
	const path = join(records.project.recordsFolder, "records.sqlite");
	records.close();
	const raw = new Database(path);
	for (const n of [1, 2, 3])
		raw.run(
			"INSERT INTO experiments (n, question, state, setup, opened) VALUES (?, 'q', 'finished', '{}', '2026-12-20')",
			[n],
		);
	raw.run("UPDATE schema_version SET version = 10");
	raw.close();
	records = Records.open(folder, { home, clock });
	const dropped = stateOf({
		records,
		discovery: { assistantOf: () => undefined },
		instance: { port: 1, startedAt: "", version: "" },
	}).experiments?.dropped;
	expect(dropped).toMatchObject({
		at: "2026-12-22T00:41:00.000Z",
		fromSchema: 10,
		toSchema: 13,
		count: 3,
	});
	expect(existsSync(dropped?.copy ?? "")).toBe(true);
	expect(
		stateOf({
			records,
			discovery: { assistantOf: () => undefined },
			instance: { port: 1, startedAt: "", version: "" },
		}).experiments?.count,
	).toBe(0);
	records.close();
});
