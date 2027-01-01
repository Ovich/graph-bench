// What each day's money went on, a month at a time: a work once a day, its stretches under it, nothing at $0, and today's
// come to the day's spend whatever was deleted.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { countUnkept, spendingOf, spendMonthOf } from ".";
import { budgetVerb } from "./budget-verb";
import { setDailyBudget } from "./daily-budget";

const at = (hour: number, minute: number, day = 30) =>
	new Date(2026, 11, day, hour, minute);

test("a day's works, the dearest first, ten minutes apart another stretch, a name as it is now, the rest said apart; a month at a time", async () => {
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
	sample("november", "original", new Date(2026, 10, 30, 23, 59), 2);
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
	const spent = spendMonthOf(records);
	expect(spent).toMatchObject({
		month: "2026-12",
		months: ["2026-11", "2026-12"],
		dollars: expect.closeTo(10.39),
	});
	const shown = spent.days.map(({ day, dollars, works }) => ({
		day,
		dollars: Number(dollars.toFixed(2)),
		works: works.map(({ kind, name, what, dollars, log }) => [
			kind,
			name,
			what,
			Number(dollars.toFixed(2)),
			log.map((each) =>
				[
					new Date(each.at).toTimeString().slice(0, 5),
					each.what,
					each.dollars.toFixed(2),
				].join(" "),
			),
		]),
	}));
	const yesterday = {
		day: at(0, 0, 29).toISOString(),
		dollars: 9,
		works: [
			[
				"experiment",
				"Shorter answers",
				"exp:1 · original · 1 replay",
				9,
				["23:50 original · 1 replay 9.00"],
			],
		],
	};
	expect(shown).toEqual([
		{
			day: at(0, 0).toISOString(),
			dollars: 1.39,
			works: [
				[
					"experiment",
					"Shorter answers",
					"exp:1 · original, v1 · 4 replays",
					1.1,
					[
						"09:30 original · 1 replay 0.10",
						"09:09 v1 · 1 replay 0.50",
						"09:08 original · 2 replays 0.50",
					],
				],
				[
					"unkept",
					"No longer in the records",
					"deleted since, or never answered",
					0.25,
					[],
				],
				["lab", "w", "lab:w · 1 send", 0.04, ["17:00 1 send 0.04"]],
			],
		},
		yesterday,
	]);
	expect(spent.days[0]?.dollars).toBeCloseTo(spending.spent.total);

	const typed = async (flags: Record<string, string>, ...args: string[]) =>
		budgetVerb(
			{ folder, clock, authHeader: undefined, records },
			{ verb: "budget", args, flags, folder },
		);
	const { text } = await typed({});
	expect(text).toContain(
		"what it went on, the dearest first:\n  $1.10  Shorter answers · exp:1 · original, v1 · 4 replays",
	);
	expect(text).toContain(
		"this month $10.39, the days before: 2026-12-29 $9.00",
	);
	expect(text).toContain("gbench budget --month <yyyy-mm>, from 2026-11");
	expect((await typed({ month: "2026-11" })).text).toContain(
		"2026-11: $2.00, the newest day first\n  2026-11-30  $2.00\n    $2.00  Shorter answers · exp:1 · original · 1 replay",
	);
	expect((await typed({ month: "2026-10" })).text).toContain(
		"2026-10: nothing spent",
	);
	expect((await typed({ month: "nov" })).exit).toBe(2);
	expect((await typed({ month: "2026-11" }, "20")).exit).toBe(2);

	// opened again three days on, in the next month: nothing spent in it, and the month before still told, without the rest
	now = new Date(2027, 0, 2, 10, 0);
	expect(spendMonthOf(records)).toEqual({
		month: "2027-01",
		months: ["2026-11", "2026-12", "2027-01"],
		dollars: 0,
		days: [],
	});
	expect(
		spendMonthOf(records, "2026-12").days.map(({ dollars }) =>
			Number(dollars.toFixed(2)),
		),
	).toEqual([1.14, 9]);
	records.close();
});

test("more than three labs in a day are one work, each a line of it, the dearest first", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-labs-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => at(18, 0) });
	for (const [nth, name] of ["a", "b", "c", "d"].entries()) {
		records.labs.create({ name, source: { from: "new" }, folder });
		records.variants.add({ name, lab: name, snapshot: "s", changes: [] });
		records.tries.add({
			variant: name,
			round: 1,
			n: 1,
			kind: "try",
			status: "answered",
			cost: (nth + 1) / 100,
			sentMs: at(17, nth).getTime(),
		});
		const works = spendMonthOf(records).days[0]?.works;
		expect(works).toHaveLength(nth < 3 ? nth + 1 : 1);
	}
	expect(spendMonthOf(records).days[0]?.works[0]).toMatchObject({
		kind: "lab",
		name: "4 call labs",
		dollars: expect.closeTo(0.1),
		log: ["d", "c", "b", "a"].map((name) => ({
			what: `lab:${name} · 1 send`,
		})),
	});
	records.close();
});
