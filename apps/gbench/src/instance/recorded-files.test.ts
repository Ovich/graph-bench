// The space a clear or a purge frees (recording-storage#1241): the records file shrinks, and the capture files and lab
// folders of what was removed go with it.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records } from "../records";
import { removeRecordedFiles } from "./recorded-files";

function freshProject() {
	const home = mkdtempSync(join(tmpdir(), "gbench-reclaim-"));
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
	return { open, path };
}

const fileSize = (path: string) =>
	statSync(path).size +
	(existsSync(`${path}-wal`) ? statSync(`${path}-wal`).size : 0);

/** A v7 store holding a few MB of old rows, as the blocks upgrade finds one. */
function oldStore(path: string) {
	const v7 = new Database(path);
	v7.run("DROP TABLE blocks");
	v7.run("ALTER TABLE variants DROP COLUMN request");
	v7.run("UPDATE schema_version SET version = 7");
	const big = JSON.stringify([{ role: "user", content: "x".repeat(50_000) }]);
	for (let n = 1; n <= 100; n++)
		v7.run(
			`INSERT INTO calls (graph_id, run_name, seq, kind, n, node, path, step, state, source, context) VALUES ('g', 'r1', ?, 'model', ?, 'a', '["a"]', 1, 'ended', 'live', ?)`,
			[n, n, big],
		);
	v7.close();
}

test("the blocks upgrade's clear gives the freed space back and its files go at the instance's start", () => {
	const { open, path } = freshProject();
	const first = open();
	const labs = join(first.project.recordsFolder, "labs", "old-lab");
	mkdirSync(labs, { recursive: true });
	writeFileSync(join(labs, "system.txt"), "old");
	mkdirSync(first.project.captureFolder, { recursive: true });
	// a capture file of a process long gone: its pid is far past any live one
	writeFileSync(join(first.project.captureFolder, "999999999.jsonl"), "{}\n");
	first.close();
	oldStore(path);
	const before = fileSize(path);
	expect(before).toBeGreaterThan(4_000_000);

	const upgraded = open();
	expect(upgraded.clearedBeforeBlocks).toBe(true);
	removeRecordedFiles(upgraded);
	expect(fileSize(path)).toBeLessThan(before / 4);
	expect(existsSync(labs)).toBe(false);
	expect(
		existsSync(join(upgraded.project.captureFolder, "999999999.jsonl")),
	).toBe(false);
	upgraded.close();

	const again = open();
	expect(again.clearedBeforeBlocks).toBe(false);
	again.close();
});

test("purge --all gives the freed space back", () => {
	const { open, path } = freshProject();
	const records = open();
	records.close();
	const raw = new Database(path);
	const big = "y".repeat(50_000);
	for (let n = 1; n <= 100; n++)
		raw.run(
			"INSERT INTO activity (at, kind, act, text) VALUES ('2026-12-10T00:00:00Z', 'event', 0, ?)",
			[`${n}${big}`],
		);
	raw.close();
	const before = fileSize(path);
	const reopened = open();
	reopened.purgeEverything();
	expect(fileSize(path)).toBeLessThan(before / 4);
	reopened.close();
});
