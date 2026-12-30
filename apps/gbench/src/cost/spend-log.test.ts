// What today's money went on, line by line: a stretch of the same work is one line, nothing at $0, and the lines come to
// the day's spend whatever was deleted.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { countUnkept, daysBeforeOf, spendingOf, spendLogOf } from ".";
import { budgetVerb } from "./budget-verb";
import { setDailyBudget } from "./daily-budget";

const at = (hour: number, minute: number, day = 30) =>
	new Date(2026, 11, day, hour, minute);

test("the newest first, ten minutes apart another line, a name as it is now, the rest said apart; $0 and yesterday are not there", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-log-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	let now = at(18, 0);
	const clock = () => now;
	const records = Records.open(folder, { home, clock });
	setDailyBudget(records, 15, "fifteen", clock().toISOString());
	const { n } = records.experiments.add("a long name", {
		rubric: { criteria: [] },
	} as never);
	const raw = new Database(
		join(records.project.recordsFolder, "records.sqlite"),
	);
	const sample = (id: string, version: string, when: Date, cost: number) => {
		raw.run(
			"INSERT INTO samples (id, case_name, version, commit_sha, nodes, sources, cost, cache_read, cache_write, ms, at) VALUES (?, 'c', ?, 's', '[]', '[]', ?, 0, 0, 1, ?)",
			[id, version, cost, when.toISOString()],
		);
		raw.run("INSERT INTO experiment_samples VALUES (?, ?, ?, 1, ?)", [
			n,
			id,
			version,
			id,
		]);
	};
	sample("yesterday", "original", at(23, 50, 29), 9);
	sample("a", "original", at(9, 0), 0.2);
	sample("b", "original", at(9, 8), 0.3);
	sample("c", "v1", at(9, 9), 0.5);
	sample("d", "original", at(9, 30), 0.1);
	raw.close();
	records.labs.create({ name: "w", source: { from: "new" }, folder });
	records.variants.add({ name: "w", lab: "w", snapshot: "s", changes: [] });
	for (const [k, cost] of [0.04, 0].entries())
		records.tries.add({
			variant: "w",
			round: 1,
			n: k + 1,
			kind: "try",
			status: "answered",
			cost,
			sentMs: at(17, k).getTime(),
		});
	countUnkept(records, "experiments", 0.25);
	records.experiments.question(n, "Shorter answers");

	const spending = spendingOf(records);
	if (!spending) throw new Error("no budget");
	const log = spendLogOf(records, spending.spent);
	expect(
		log.map(({ at: when, name, what, dollars }) => [
			when && new Date(when).toTimeString().slice(0, 5),
			name,
			what,
			Number(dollars.toFixed(2)),
		]),
	).toEqual([
		["17:00", "w", "lab:w · 1 send", 0.04],
		["09:30", "Shorter answers", "exp:1 · original · 1 replay", 0.1],
		["09:09", "Shorter answers", "exp:1 · v1 · 1 replay", 0.5],
		["09:08", "Shorter answers", "exp:1 · original · 2 replays", 0.5],
		[
			undefined,
			"No longer in the records",
			"deleted since, or never answered",
			0.25,
		],
	]);
	expect(log.reduce((sum, { dollars }) => sum + dollars, 0)).toBeCloseTo(
		spending.spent.total,
	);
	const { text } = await budgetVerb(
		{ folder, clock, authHeader: undefined, records },
		{ verb: "budget", args: [], flags: {}, folder },
	);
	expect(text).toContain(
		"what it went on, the newest first:\n  17:00  $0.040  w · lab:w · 1 send",
	);
	const nineDollars = { day: at(0, 0, 29).toISOString(), dollars: 9 };
	expect(daysBeforeOf(records)).toEqual([nineDollars]);
	expect(text).toContain("the days before: 2026-12-29 $9.00");

	// opened again three days on: nothing spent, no line, and what each day cost still told
	now = new Date(2027, 0, 2, 10, 0);
	const later = spendingOf(records);
	expect(later?.spent.total).toBe(0);
	expect(later && spendLogOf(records, later.spent)).toEqual([]);
	expect(daysBeforeOf(records)).toEqual([
		{ day: at(0, 0).toISOString(), dollars: expect.closeTo(1.14) },
		nineDollars,
	]);
	records.close();
});
