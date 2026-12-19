// Which records a folder opens: its repository's; an earlier project's in place when exactly one can be; never one of
// another schema, never one of several, and nothing written by looking.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { scratchRepository } from "../lib/git-fixture";
import { Records } from ".";

const clock = () => new Date("2026-12-01T00:00:00Z");

function scratchHome(scratch: string, name = "home") {
	const home = join(scratch, name);
	const benchHome = join(home, ".graph-bench");
	mkdirSync(join(benchHome, "instances"), { recursive: true });
	const pathOf = (folder: string) =>
		join(benchHome, "projects", folderHash(folder), "records.sqlite");
	return {
		home,
		benchHome,
		pathOf,
		/** A project as a build before this one left it: named by its own folder, its instance recorded. */
		earlier(folder: string, runs: number, schema = 9) {
			const records = Records.open(folder, { home, clock });
			for (let n = 1; n <= runs; n++)
				records.runs.create({
					graphId: "agent",
					name: `r${n}`,
					threadId: "t",
					runId: `${folder}-${n}`,
					startedBy: "graph-bench",
					byBench: true,
					worktree: folder,
					commit: "c",
				});
			writeFileSync(
				join(benchHome, "instances", `${folderHash(folder)}.json`),
				JSON.stringify({ folder, port: 1, secret: "s", pid: null }),
			);
			if (schema !== 9) {
				records.close();
				const raw = new Database(pathOf(folder));
				raw.run("UPDATE schema_version SET version = ?", [schema]);
				raw.close();
			}
			return records;
		},
	};
}

test("every checkout of a repository opens one project", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome } = scratchHome(scratch);
	const one = worktree("one");
	// the config only the branch has: the project is still the main checkout's
	writeFileSync(join(one, "gbench.json"), "{}");
	expect(Records.placeOf(one, benchHome)).toEqual({
		folder: main,
		isEarlier: false,
		notOpened: [],
	});
	expect(Records.placeOf(main, benchHome).folder).toBe(main);
	expect(
		Records.placeOf(join(one, "packages", "graph"), benchHome).folder,
	).toBe(join(main, "packages", "graph"));
});

test("a folder outside git keeps its own project", () => {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-place-"));
	const { benchHome } = scratchHome(scratch);
	expect(Records.placeOf(scratch, benchHome)).toEqual({
		folder: scratch,
		isEarlier: false,
		notOpened: [],
	});
});

test("the one earlier project is opened in place, from any checkout, and stays the choice", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, earlier } = scratchHome(scratch);
	const [one, two] = [worktree("one"), worktree("two")];
	earlier(one, 3);
	for (const folder of [one, two, main])
		expect(Records.placeOf(folder, benchHome)).toMatchObject({
			folder: one,
			isEarlier: true,
		});
	Records.keepPlace(two, benchHome);
	// a second one that could be meant appears later: the choice holds
	earlier(two, 1);
	expect(Records.placeOf(main, benchHome).folder).toBe(one);
	// its worktree removed: the project and its records stay
	rmSync(one, { recursive: true, force: true });
	expect(Records.placeOf(two, benchHome).folder).toBe(one);
	expect(Records.placeOf(one, benchHome).folder).toBe(one);
});

test("a subfolder's earlier project is found; a sibling app's never is", () => {
	const { scratch, main } = scratchRepository();
	const { benchHome, earlier } = scratchHome(scratch);
	const graph = join(main, "packages", "graph");
	earlier(graph, 2);
	expect(Records.placeOf(main, benchHome).folder).toBe(graph);
	const sibling = join(main, "packages", "other");
	mkdirSync(sibling);
	expect(Records.placeOf(sibling, benchHome)).toEqual({
		folder: sibling,
		isEarlier: false,
		notOpened: [],
	});
});

test("of several, none is opened; an empty one never counts", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, earlier } = scratchHome(scratch);
	const [one, two] = [worktree("one"), worktree("two")];
	earlier(one, 0);
	earlier(two, 4);
	expect(Records.placeOf(main, benchHome).folder).toBe(two);
	earlier(join(main, "packages", "graph"), 1);
	const place = Records.placeOf(main, benchHome);
	expect(place).toMatchObject({ folder: main, isEarlier: false });
	expect(place.notOpened.map(({ folder, runs }) => [folder, runs])).toEqual(
		expect.arrayContaining([
			[two, 4],
			[join(main, "packages", "graph"), 1],
		]),
	);
});

test("the project's own records come first", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, earlier } = scratchHome(scratch);
	const one = worktree("one");
	earlier(one, 5);
	earlier(main, 1);
	expect(Records.placeOf(one, benchHome)).toEqual({
		folder: main,
		isEarlier: false,
		notOpened: [],
	});
});

test("the client's default home: an empty project of the worktree, an older schema of the subfolder, both left as they are", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { benchHome, earlier, pathOf } = scratchHome(scratch);
	const drafts = worktree("draft-fixtures");
	writeFileSync(join(drafts, "gbench.json"), "{}");
	const graph = join(main, "packages", "graph");
	earlier(drafts, 0).close();
	earlier(graph, 293, 8);
	const bytes = () => readFileSync(pathOf(graph)).toString("base64");
	const before = bytes();
	expect(Records.placeOf(drafts, benchHome)).toEqual({
		folder: main,
		isEarlier: false,
		notOpened: [{ folder: graph, runs: 293, schema: 8 }],
	});
	Records.keepPlace(drafts, benchHome);
	expect(bytes()).toBe(before);
	expect(existsSync(pathOf(main))).toBe(false);
});

test("the client's other home: the worktree's schema 9 records, with their versions, labs and comparisons, opened where they are", () => {
	const { scratch, main, worktree } = scratchRepository();
	const { home, benchHome, earlier, pathOf } = scratchHome(scratch, "nr");
	const drafts = worktree("draft-fixtures");
	const records = earlier(drafts, 35);
	const held = records.project.recordsFolder;
	const original = join(held, "versions", "original-4013f4750a66");
	records.versions.put({
		name: "original",
		ref: "4013f4750",
		commit: "4013f4750a66",
		worktree: original,
		original: true,
		madeWorktree: true,
		changes: [],
	});
	const raw = new Database(pathOf(drafts));
	raw.run(
		"INSERT INTO comparisons (n, experiment, setup, at) VALUES (1, 1, ?, '2026')",
		[JSON.stringify({ folder: join(benchHome, "judges", "x", "compare-1") })],
	);
	raw.run(
		"INSERT INTO labs (name, source, folder, created) VALUES ('why-two-jobs', '{}', ?, '2026')",
		[join(held, "labs", "why-two-jobs")],
	);
	const setupBefore = raw.query("SELECT setup FROM comparisons").get();
	raw.close();
	records.close();
	for (const folder of [drafts, main]) {
		const place = Records.placeOf(folder, benchHome);
		expect(place).toMatchObject({ folder: drafts, isEarlier: true });
		const opened = Records.open(place.folder, { home, clock });
		expect(opened.project.recordsFolder).toBe(held);
		expect(opened.versions.get("original")?.worktree).toBe(original);
		expect(opened.labs.get("why-two-jobs")?.folder).toBe(
			join(held, "labs", "why-two-jobs"),
		);
		expect(opened.runs.countOf("agent")).toBe(35);
		opened.close();
	}
	const after = new Database(pathOf(drafts), { readonly: true });
	expect(after.query("SELECT setup FROM comparisons").get()).toEqual(
		setupBefore,
	);
	after.close();
});
