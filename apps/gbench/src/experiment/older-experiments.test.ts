// Experiments an older build made are none of this one's: its upgrade drops them, with all that hangs on them, after a copy.
// What was recorded stays, its cases are made anew, and an experiment starts there from 1, beside what git and the disk still hold of theirs.

import { Database } from "bun:sqlite";
import { expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { spendingOf } from "../cost";
import { gitEnvironment } from "../lib/git-environment";
import { CONFIG, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(20_000);

/** The records as schema 9 left them: what it held of a case, a replay and an experiment, and its grades. */
function asSchema9(file: string): void {
	const raw = new Database(file);
	for (const change of [
		"ALTER TABLE cases ADD COLUMN tag TEXT NOT NULL DEFAULT 'shop/write'",
		"ALTER TABLE cases ADD COLUMN set_name TEXT NOT NULL DEFAULT 'tuning'",
		// as builds before the config was read whole kept them
		"UPDATE cases SET configurable = '{}'",
		"ALTER TABLE samples ADD COLUMN aside TEXT",
		"ALTER TABLE experiments ADD COLUMN why TEXT",
		"ALTER TABLE decisions ADD COLUMN words TEXT",
		"ALTER TABLE versions ADD COLUMN made_worktree INTEGER NOT NULL DEFAULT 0",
		"ALTER TABLE runs ADD COLUMN experiment INTEGER",
		"CREATE TABLE grades (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, ok INTEGER NOT NULL)",
		"INSERT INTO grades (kind, ok) VALUES ('run', 1)",
		// one from before an experiment was a file
		`INSERT INTO experiments (question, state, setup, opened) VALUES ('Warmer?', 'paused', '{"cases":{"tuning":"t"}}', '')`,
		"UPDATE schema_version SET version = 9",
	])
		raw.run(change);
	raw.close();
}

test("records of schema 9: the runs and labs stay, no experiment is left, and one starts from 1, its cases made anew, beside the dropped one's refs", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	shop.records.labs.create({
		name: "warm",
		source: { from: "new" },
		folder: join(shop.folder, "labs", "warm"),
	});
	const refs = () =>
		spawnSync(
			"git",
			[
				"-C",
				shop.folder,
				"for-each-ref",
				"--format=%(refname) %(objectname)",
				"refs/gbench",
			],
			{ encoding: "utf8", env: gitEnvironment(), windowsHide: true },
		)
			.stdout.trim()
			.split("\n");
	const held = refs();
	expect(held).toEqual([expect.stringMatching(/\/v1 [0-9a-f]{40}$/)]);
	const kept = () => ({
		runs: shop.records.runs.list({ limit: 100 }),
		labs: shop.records.labs.list(),
		recordings: shop.records.recordings.list(),
		// the project's cap counts what they cost still
		spent: spendingOf(shop.records)?.spent,
	});
	const before = kept();
	const cases = shop.records.cases.list().map(({ name }) => name);
	expect(before.spent?.experiments).toBeGreaterThan(0);
	const compared = shop.records.comparisons.newest(1)[0];
	shop.reopened(asSchema9);
	// cut off before its end, it runs again and loses nothing more
	shop.reopened((file) => {
		const raw = new Database(file);
		raw.run("UPDATE schema_version SET version = 9");
		raw.close();
	});
	const { recordsFolder } = shop.records.project;
	expect(existsSync(join(recordsFolder, "records-schema9.sqlite"))).toBe(true);
	expect(kept()).toEqual(before);
	expect(shop.records.experiments.list()).toEqual([]);
	expect(shop.records.cases.list()).toEqual([]);
	expect(shop.records.versions.list()).toEqual([]);
	expect(shop.records.samples.headsOf("r1", "original")).toEqual([]);
	expect(refs()).toEqual(held);

	const sent = shop.sent.length;
	const started = await shop.judged(shop.start());
	expect(started.text).toStartWith("exp:1 started");
	expect(shop.sent.length - sent).toBe(18);
	const made = shop.records.cases.list();
	expect(made.map(({ name }) => name)).toEqual(cases);
	expect(made.every((each) => Bun.deepEquals(each.configurable, CONFIG))).toBe(
		true,
	);
	const tried = await shop.judged(
		shop.tryIt(shop.worktree("b", "it comes Monday, thank you")),
	);
	expect(tried.exit).toBe(0);
	expect(tried.text).toStartWith("v1 · it says: it comes Monday, thank you");
	// theirs is left as it was, ours is beside it
	expect(refs()).toHaveLength(2);
	expect(refs()).toEqual(expect.arrayContaining(held));
	// a comparison's judge files stand under its number: none is one of theirs
	const own = shop.records.comparisons.of(1).map(({ n }) => n);
	expect(Math.min(...own)).toBeGreaterThan(compared?.n ?? 0);
	shop.reopened(() => {});
	expect(shop.records.experiments.list()).toHaveLength(1);
	expect(shop.records.cases.list()).toEqual(made);
});
