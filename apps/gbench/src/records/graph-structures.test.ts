// A graph's definition kept: a new one only when it is another, each run read by the one of its time; schema 12's records
// take the table without losing a row.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import { setupOf } from "./recorded-fixture";

const clock = () => new Date("2026-12-24T20:00:00Z");
const drawn = (...nodes: string[]) => ({
	nodes: ["__start__", ...nodes].map((id) => ({ id })),
	edges: nodes.map((target) => ({ source: "__start__", target })),
});
const kept = (...nodes: string[]) => ({
	xray: drawn(...nodes),
	flat: drawn(nodes[0] ?? ""),
});
const newProject = () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-structures-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	return { home, folder, open: () => Records.open(folder, { home, clock }) };
};
const at = (hour: number) =>
	`2026-12-24T${String(hour).padStart(2, "0")}:00:00.000Z`;

test("a definition seen again is not another; one that changed, or came back, is; a run has the one of its time", () => {
	const { structures } = newProject().open();
	structures.keep("agent", kept("a"), at(1));
	structures.keep("agent", kept("a"), at(2));
	structures.keep("agent", kept("a", "b"), at(5));
	structures.keep("agent", kept("a"), at(9));
	const nodesAt = (hour?: number) =>
		structures
			.at("agent", {
				xray: true,
				...(hour === undefined ? {} : { at: at(hour) }),
			})
			?.nodes.map(({ id }) => id);
	expect(nodesAt(3)).toEqual(["__start__", "a"]);
	expect(nodesAt(6)).toEqual(["__start__", "a", "b"]);
	expect(nodesAt()).toEqual(["__start__", "a"]);
	// before any was seen, the oldest: the nearest to what ran
	expect(structures.at("agent", { xray: false, at: at(0) })?.since).toBe(at(1));
	expect(structures.changesOf("agent", at(1), at(9))).toEqual([at(5), at(9)]);
	expect(structures.at("other", { xray: true })).toBeUndefined();
});

test("schema 12's records take the table and keep every row, their experiments too, with no copy to make", () => {
	const project = newProject();
	const before = project.open();
	before.experiments.add("Warmer?", setupOf([]));
	const { recordsFolder } = before.project;
	before.close();
	const raw = new Database(join(recordsFolder, "records.sqlite"));
	raw.run("DROP TABLE graph_structures");
	raw.run("UPDATE schema_version SET version = 12");
	raw.close();
	expect(Records.readHome(recordsFolder, project.folder)).not.toBeNull();
	const records = project.open();
	expect(records.experiments.list()).toHaveLength(1);
	records.structures.keep("agent", kept("a"), at(1));
	expect(records.structures.at("agent", { xray: true })?.since).toBe(at(1));
	records.close();
	expect(existsSync(join(recordsFolder, "records-schema12.sqlite"))).toBe(
		false,
	);
});
