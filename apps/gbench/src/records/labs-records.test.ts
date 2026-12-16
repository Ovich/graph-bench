// What a project of thousands of labs is asked at every command: one query each, by an index.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

test("a variant's children come newest lab first, and every name held is taken", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-labs-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let hour = 0;
	const records = Records.open(folder, {
		home,
		clock: () => new Date(Date.UTC(2026, 11, 1, hour++)),
	});
	const variant = (name: string, lab: string, parent?: string) =>
		records.variants.add({ name, lab, parent, snapshot: "s", changes: [] });
	for (const lab of ["a", "b", "sent-never"])
		records.labs.create({
			name: lab,
			folder: lab,
			source: { from: "request", file: "r.json" },
		});
	variant("a", "a");
	variant("a-2", "a", "a");
	variant("b", "b", "a");
	variant("a-3", "a", "a");
	expect(records.variants.childrenOf("a")).toEqual(["b", "a-2", "a-3"]);
	expect(records.variants.childrenOf("b")).toEqual([]);
	expect(records.variants.takenNames().sort()).toEqual([
		"a",
		"a-2",
		"a-3",
		"b",
		"sent-never",
	]);
	records.close();

	const path = join(records.project.recordsFolder, "records.sqlite");
	const plan = (sql: string) =>
		JSON.stringify(new Database(path).query(`EXPLAIN QUERY PLAN ${sql}`).all());
	expect(plan("SELECT * FROM variants WHERE lab = 'a'")).toContain(
		"variants_by_lab",
	);
	expect(plan("SELECT * FROM tries WHERE experiment = 1")).toContain(
		"tries_by_experiment",
	);
	expect(plan("SELECT * FROM grades WHERE variant = 'a'")).toContain(
		"grades_by_variant",
	);
});
