// T59a: the disk the bench keeps is bounded: what a start drops, said once with the space freed; what purge names and removes.
import { expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clock, folderWith, NOW } from "../calls/capture-fixture-files";
import { git, scratchRepository } from "../lib/git-fixture";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { Versions } from "../versions";
import { purgeVerb } from "./purge-verb";
import { dropUnusedOnDisk } from "./unused-on-disk";

const DAY_MS = 86_400_000;

/** A file of `bytes` at `path`, last written `days` before NOW. */
function aged(path: string, bytes: number, days: number): void {
	writeFileSync(path, "x".repeat(bytes));
	const at = new Date(NOW - days * DAY_MS);
	utimesSync(path, at, at);
}

test("a gather's copies: kept 29 days, removed at the start past 30, said once with the space freed", () => {
	const { records, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	const copies = Records.checkoutCopiesOf(records.project.recordsFolder);
	mkdirSync(join(copies, "old-1234"), { recursive: true });
	aged(join(copies, "recent-5678.sqlite"), 1_000, 29);
	aged(join(copies, "old-1234.sqlite"), 2_048, 31);
	aged(join(copies, "old-1234", "labs.txt"), 2_048, 31);
	utimesSync(
		join(copies, "old-1234"),
		new Date(NOW - 31 * DAY_MS),
		new Date(NOW - 31 * DAY_MS),
	);
	dropUnusedOnDisk(context);
	expect(existsSync(join(copies, "recent-5678.sqlite"))).toBe(true);
	expect(existsSync(join(copies, "old-1234.sqlite"))).toBe(false);
	expect(existsSync(join(copies, "old-1234"))).toBe(false);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		"freed 4 KB at the bench's start: the copies gathers made 30 days ago and more (4 KB)",
	);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
	// nothing more to drop: nothing said
	dropUnusedOnDisk(context);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
});

test("a gather's copies: a plain purge names them with their size, purge --all removes them", async () => {
	const { records, folder } = folderWith();
	const notes: string[] = [];
	const context = { folder, clock, authHeader: undefined, records, notes };
	const copies = Records.checkoutCopiesOf(records.project.recordsFolder);
	mkdirSync(copies, { recursive: true });
	aged(join(copies, "one-1234.sqlite"), 3_072, 1);
	await purgeVerb(context, { verb: "purge", args: [], flags: {}, folder: "" });
	expect(notes).toContain(
		`not purged: ${copies} (3 KB), the records of each checkout as a gather found them; removed 30 days after it, or by gbench purge --all`,
	);
	const all = await purgeVerb(context, {
		verb: "purge",
		args: [],
		flags: { all: true, ok: "all of it" },
		folder: "",
	});
	expect(all.text).toContain(`removed ${copies}, kept by a gather`);
	expect(existsSync(copies)).toBe(false);
});

test("versions' worktrees: one an unfinished experiment needs survives 14 days; unused 14 days once its experiments end, it goes; purge --all removes the rest itself", async () => {
	const repository = scratchRepository();
	const home = mkdtempSync(join(tmpdir(), "gbench-unused-"));
	const records = Records.open(repository.main, { home, clock });
	const context = {
		folder: repository.main,
		clock,
		authHeader: undefined,
		records,
	};
	const versions = join(records.project.recordsFolder, "versions");
	const commit = git(repository.main, "rev-parse", "HEAD");
	const [original, replayed] = ["original-abc", "replayed"].map((name) => {
		const path = join(versions, name);
		git(repository.main, "worktree", "add", "-q", "--detach", path, commit);
		return path;
	}) as [string, string];
	records.versions.put({
		name: "original",
		ref: "HEAD",
		commit,
		worktree: original,
		original: true,
	});
	records.versions.put({
		name: "v1",
		ref: "HEAD",
		commit,
		worktree: repository.main,
		original: false,
	});
	const servedDaysAgo = (path: string, days: number) =>
		records.meta.set(
			`used:${path}`,
			new Date(NOW - days * DAY_MS).toISOString(),
		);
	servedDaysAgo(original, 20);
	servedDaysAgo(replayed, 20);
	const ended = records.experiments.add(
		"warmer?",
		setupOf([], { versions: ["original", "v1"] }),
	);
	records.experiments.state(ended.n, "ended");
	const running = records.experiments.add("kinder?", setupOf());
	const seeds = Versions.storeSeedsFolderOf(records);
	mkdirSync(seeds, { recursive: true });
	const seed = (replay: string, days: number) =>
		aged(join(seeds, `${encodeURIComponent(replay)}.json`), 100, days);
	seed(`exp:${ended.n}/c/v1/1`, 15);
	seed(`exp:${running.n}/c/original/1`, 15);
	seed("seeded-run:x", 15);
	seed("seeded-run:y", 1);
	dropUnusedOnDisk(context);
	expect(existsSync(original)).toBe(true);
	expect(existsSync(replayed)).toBe(false);
	expect(git(repository.main, "worktree", "list")).not.toContain("replayed");
	expect(readdirSync(seeds).sort()).toEqual(
		[`exp:${running.n}/c/original/1`, "seeded-run:y"]
			.map((replay) => `${encodeURIComponent(replay)}.json`)
			.sort(),
	);
	const said = Records.takeSaidOnce(records.project.recordsFolder);
	expect(said).toContain(
		"the versions' worktrees unused for 14 days (replayed), made again on their next replay",
	);
	expect(said).toContain("the replays' store seeds older than 14 days (200 B)");
	// its experiment over, the original's worktree unused 13 days stays, 15 days goes
	records.experiments.state(running.n, "ended");
	servedDaysAgo(original, 13);
	dropUnusedOnDisk(context);
	expect(existsSync(original)).toBe(true);
	servedDaysAgo(original, 15);
	dropUnusedOnDisk(context);
	expect(existsSync(original)).toBe(false);
	// purge --all: every worktree the bench made, removed by the bench, never left to the person
	const again = join(versions, "replayed");
	git(repository.main, "worktree", "add", "-q", "--detach", again, commit);
	const all = await purgeVerb(context, {
		verb: "purge",
		args: [],
		flags: { all: true, ok: "all of it" },
		folder: "",
	});
	expect(all.text).toContain(`removed ${again} (`);
	expect(all.text).not.toContain("git worktree remove");
	expect(existsSync(again)).toBe(false);
	expect(git(repository.main, "worktree", "list").split("\n")).toHaveLength(1);
});

test("T63: an upgrade's copies: kept 89 days, removed at the start past 90, said once", () => {
	const { records, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	const { recordsFolder } = records.project;
	aged(join(recordsFolder, "records-schema9.sqlite"), 1_024, 89);
	aged(join(recordsFolder, "records-schema10.sqlite"), 2_048, 91);
	const labsAside = Records.labsBeforeBlocksOf(recordsFolder);
	mkdirSync(labsAside);
	aged(join(labsAside, "lab.json"), 1_024, 91);
	utimesSync(
		labsAside,
		new Date(NOW - 91 * DAY_MS),
		new Date(NOW - 91 * DAY_MS),
	);
	dropUnusedOnDisk(context);
	expect(existsSync(join(recordsFolder, "records-schema9.sqlite"))).toBe(true);
	expect(existsSync(join(recordsFolder, "records-schema10.sqlite"))).toBe(
		false,
	);
	expect(existsSync(labsAside)).toBe(false);
	expect(Records.takeSaidOnce(recordsFolder)).toBe(
		"freed 3 KB at the bench's start: the copies upgrades made 90 days ago and more (3 KB)",
	);
});

test("T63: a gather's copy keeps the records, never the versions' worktrees: they go at the next start, said once, its date kept", () => {
	const { records, folder } = folderWith();
	const context = { folder, clock, authHeader: undefined, records };
	const { recordsFolder } = records.project;
	const copy = join(Records.checkoutCopiesOf(recordsFolder), "app-1234");
	mkdirSync(join(copy, "versions", "replayed", "node_modules"), {
		recursive: true,
	});
	mkdirSync(join(copy, "labs"));
	aged(join(copy, "versions", "replayed", "node_modules", "big.js"), 4_096, 3);
	aged(join(copy, "labs", "lab.json"), 100, 3);
	const madeAt = new Date(NOW - 3 * DAY_MS);
	utimesSync(copy, madeAt, madeAt);
	dropUnusedOnDisk(context);
	expect(existsSync(join(copy, "versions"))).toBe(false);
	expect(existsSync(join(copy, "labs", "lab.json"))).toBe(true);
	expect(statSync(copy).mtimeMs).toBe(madeAt.getTime());
	expect(Records.takeSaidOnce(recordsFolder)).toBe(
		"freed 4 KB at the bench's start: the versions' worktrees and installs in the gathers' copies, made again from git (4 KB)",
	);
	dropUnusedOnDisk(context);
	expect(Records.takeSaidOnce(recordsFolder)).toBeUndefined();
});
