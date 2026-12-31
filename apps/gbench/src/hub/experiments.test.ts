// The index's experiments: every home's read as its records are, with no bench started and nothing written; what it cannot
// read is said, never shown as none (F8).
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Usage } from "@graph-bench/contracts";
import { callLines, tagsOf } from "../calls/capture-fixture-files";
import { CaptureIntake } from "../calls/capture-intake";
import { spendingOf, startKeepingDollars } from "../cost";
import { setDailyBudget } from "../cost/daily-budget";
import { MODEL, shopWith } from "../experiment/shop.fixture";
import { localDayOf } from "../lib/local-time";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { projectsExperiments, runningExperimentOf } from "./experiments";
import { projectsFolder } from "./projects";
import { testHome } from "./test-homes";

/** Records that did not open: neither half is said to be none. */
const UNOPENED = {
	experiments: [],
	unreadable: { budget: expect.any(String), experiments: expect.any(String) },
};

test("each project's experiments and budget, its bench off or its folder gone; records of a newer gbench, and of an older one, are said unread", () => {
	const home = testHome();
	const off = home.project("alpha");
	const gone = home.project("gamma", { gone: true });
	const newer = home.project("delta", { newer: true });
	// an older build's: what experiments it holds are not read, and go once its bench opens them
	const older = home.project("beta");
	const its = Records.open(older.folder, {
		home: home.userHome,
		clock: () => new Date(),
	});
	its.experiments.add("Kinder?", setupOf());
	its.close();
	const raw = new Database(
		join(projectsFolder(home.benchHome), older.key, "records.sqlite"),
	);
	raw.run("UPDATE schema_version SET version = 9");
	raw.close();
	const records = Records.open(off.folder, {
		home: home.userHome,
		clock: () => new Date("2026-12-02T00:00:00Z"),
	});
	setDailyBudget(records, 5, "five", "2026-12-01T00:00:00Z");
	records.experiments.add("Warmer?", setupOf());
	records.close();
	const file = join(projectsFolder(home.benchHome), off.key, "records.sqlite");
	const before = readFileSync(file);
	const shown = projectsExperiments(home.benchHome);
	expect(shown).toEqual({
		[off.key]: {
			experiments: [
				{
					n: 1,
					question: "Warmer?",
					phase: "running",
					at: "2026-12-02T00:00:00.000Z",
					// T50: where it stands, on the index too
					stage: { at: 1, words: "no version tried yet" },
				},
			],
			budget: { spent: 0, aDay: 5, extension: 0 },
		},
		[gone.key]: { experiments: [] },
		[newer.key]: UNOPENED,
		[older.key]: UNOPENED,
	});
	expect(readFileSync(file).equals(before)).toBe(true);
	// asked again, the same is given back without being worked out
	expect(projectsExperiments(home.benchHome)[off.key]).toBe(
		shown[off.key] as (typeof shown)[string],
	); // written by another process (an upgrade that drops them, a bench at work): read anew, never the figure kept (V2-14)
	const writer = new Database(file);
	writer.run("DELETE FROM experiments");
	writer.close();
	expect(projectsExperiments(home.benchHome)[off.key]?.experiments).toEqual([]);
});

/** Today, as the index reads the day off this machine's clock. */
const AFTER_THE_CAP = localDayOf(new Date()).startedAt;

/**
 * A stopped project as real use leaves it: a cap, runs ended since with calls streamed and captured, an experiment whose
 * version was judged against the original, and a replay's call that had no price yet.
 */
async function stoppedShop() {
	const shop = shopWith({ clockFrom: Date.parse(AFTER_THE_CAP) });
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("monday", "it comes Monday, thank you")),
	);
	expect(shop.records.comparisons.newest(1)[0]?.setup.files.length).toBe(4);
	const { records } = shop;
	const { captureFolder, recordsFolder } = records.project;
	for (const name of ["streamed", "captured"])
		records.runs.create({
			graphId: "shop",
			name,
			threadId: name,
			runId: name,
			startedBy: "graph-bench",
			byBench: true,
			worktree: "",
			commit: "",
			status: "success",
			startedAt: AFTER_THE_CAP,
			endedAt: AFTER_THE_CAP,
		});
	records.calls.add(
		{ graphId: "shop", name: "streamed" },
		{
			kind: "model",
			n: 1,
			node: "write",
			path: ["write"],
			step: 1,
			model: MODEL,
			usage: { input_tokens: 9000, output_tokens: 50, total_tokens: 9050 },
			state: "ended",
			source: "live",
		},
	);
	mkdirSync(captureFolder, { recursive: true });
	writeFileSync(
		join(captureFolder, "7.jsonl"),
		`${callLines(
			7,
			1,
			Date.parse(AFTER_THE_CAP),
			tagsOf("write", { run_id: "captured", thread_id: "captured" }),
			{ request: JSON.stringify({ model: MODEL }) },
		).join("\n")}\n`,
	);
	CaptureIntake.readNow(records, { folder: captureFolder });
	expect(records.captured.count()).toBe(1);
	const file = join(recordsFolder, "records.sqlite");
	const written = (sql: string) => {
		const raw = new Database(file);
		expect(raw.run(sql).changes).toBeGreaterThan(0);
		raw.close();
	};
	shop.records.close();
	const usage: Usage = {
		input: 70_000,
		read: 0,
		written: 0,
		plain: 70_000,
		output: 10,
		split: "not reported",
		inferenceGeo: null,
		reported: "whole",
		outputFrom: "usage",
	};
	written(
		`INSERT INTO sample_calls (sample_id, n, node, step, model, usage, cost, cache_read, cache_write)
		 SELECT MIN(id), 9, 'write', 'write', '${MODEL}', '${JSON.stringify(usage)}', NULL, 0, 0 FROM samples`,
	);
	return {
		shop,
		file,
		written,
		benchHome: dirname(dirname(recordsFolder)),
		key: basename(recordsFolder),
	};
}

test("F8: a stopped project with a cap, ended runs and a judged experiment: its budget is the figure its own page shows, kept yet or not, and nothing is written", async () => {
	const { shop, file, benchHome, key } = await stoppedShop();
	const before = readFileSync(file);
	const shown = projectsExperiments(benchHome)[key];
	expect(shown?.unreadable).toBeUndefined();
	expect(shown?.experiments).toMatchObject([{ n: 1, phase: "running" }]);
	expect(runningExperimentOf(benchHome, key)).toBe(1);
	expect(readFileSync(file).equals(before)).toBe(true);
	// its own bench, which prices what had none and keeps each run's dollars
	shop.reopened(() => {});
	expect(shop.records.samples.unpricedCalls()).toHaveLength(1);
	startKeepingDollars(shop.records).stop();
	expect(shop.records.samples.unpricedCalls()).toHaveLength(0);
	const own = spendingOf(shop.records);
	expect(own?.spent.recordings).toBeGreaterThan(0);
	const budget = { spent: own?.spent.total, aDay: own?.aDay };
	shop.records.close();
	expect(shown?.budget?.spent).toBeCloseTo(budget.spent as number, 10);
	expect(shown?.budget?.aDay).toBe(budget.aDay as number);
	expect(projectsExperiments(benchHome)[key]?.budget?.spent).toBeCloseTo(
		budget.spent as number,
		10,
	);
});

test("F8: a budget that can't be read is said so, its experiments still shown", async () => {
	const { benchHome, key, written } = await stoppedShop();
	written("UPDATE meta SET value = '{' WHERE key = 'daily_budget'");
	const shown = projectsExperiments(benchHome)[key];
	expect(shown?.unreadable).toEqual({ budget: expect.any(String) });
	expect(shown?.budget).toBeUndefined();
	expect(shown?.experiments).toMatchObject([{ n: 1, phase: "running" }]);
});

test("F8: experiments that can't be read are said so, the budget still shown, and the project opens on its plain page", async () => {
	const { benchHome, key, written } = await stoppedShop();
	written("UPDATE experiments SET setup = '{'");
	const shown = projectsExperiments(benchHome)[key];
	expect(shown?.unreadable).toEqual({ experiments: expect.any(String) });
	expect(shown?.budget?.aDay).toBe(50);
	expect(runningExperimentOf(benchHome, key)).toBeUndefined();
});

test("F8: records damaged on disk are said unread, never none", () => {
	const home = testHome();
	const { key } = home.project("alpha");
	writeFileSync(
		join(projectsFolder(home.benchHome), key, "records.sqlite"),
		"not a database, though a file of that name".repeat(40),
	);
	expect(projectsExperiments(home.benchHome)[key]).toEqual(UNOPENED);
	expect(runningExperimentOf(home.benchHome, key)).toBeUndefined();
});
