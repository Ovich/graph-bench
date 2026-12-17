// Pairs judged in the old format (criterion-verdicts T11, v1-F8): grades per side and a whole-pair pick, rewritten once at
// the records' open to a pick per pairwise criterion. The fixture is cut from a live project's compare:42 (exp:25), the
// replies' texts shortened; its setup still says `own: true`, as stored then.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { Records } from ".";
import { pairByCriterion } from "./pairs-by-criterion";

const CRITERIA = [
	{ name: "no BS", asks: "no BS?", own: true },
	{ name: "fits the posting", asks: "fits?" },
	{ name: "plain", asks: "plain?" },
	{ name: "clear", asks: "clear?" },
];
const OWN = {
	a: { "no BS": { grade: 1 } },
	b: { "no BS": { grade: 4 } },
};
const PAIR_1 = {
	case: "wb-title-accountant-group-reporting",
	a: {
		variant: "wb-title-accountant-group-reporting-4",
		n: 1,
		text: "Accountant, Group Consolidation",
	},
	b: {
		variant: "wb-title-accountant-group-reporting",
		n: 1,
		text: "Senior Accountant, Group Reporting",
	},
	n: 1,
	first: "a",
	file: 1,
	blindId: "p-1d2cb721",
	better: "b",
	grades: {
		a: { "fits the posting": 2, plain: 4, clear: 4 },
		b: { "fits the posting": 4, plain: 3, clear: 1 },
	},
	why: "1: drops offer title; 2: offer title, but two titles",
	own: OWN,
};
const PAIR_2 = {
	...PAIR_1,
	n: 2,
	first: "b",
	file: 4,
	blindId: "p-92c668e7",
	grades: {
		a: { "fits the posting": 2, plain: 4, clear: 5 },
		b: { "fits the posting": 5, plain: 4, clear: 2 },
	},
	why: "1: offer's exact title but long; 2: short but drops Senior",
};
const SAME = {
	...PAIR_1,
	n: 3,
	file: undefined,
	grades: undefined,
	own: undefined,
	better: "tie",
	why: "the two replies are the same: not judged",
};

test("compare:42 of before: a pick per pairwise criterion from the grades, the why kept on each, no whole-pair pick left", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-pairs-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const options = { home, clock: () => new Date("2026-12-17T10:00:00.000Z") };
	Records.open(folder, options).close();
	const path = join(
		home,
		".graph-bench",
		"projects",
		folderHash(folder),
		"records.sqlite",
	);
	const before = new Database(path);
	before.run(
		"INSERT INTO comparisons (id, experiment, a, b, at, setup) VALUES (42, 25, 'why:x', 'original', ?, ?)",
		[
			"2026-12-17T19:00:00.000Z",
			JSON.stringify({
				kind: "full",
				criteria: CRITERIA,
				own: [{ criterion: "no BS", files: ["own-no-bs-1.txt"] }],
			}),
		],
	);
	for (const pair of [PAIR_1, PAIR_2, SAME])
		before.run(
			"INSERT INTO comparison_pairs (comparison, n, pair) VALUES (42, ?, ?)",
			[pair.n, JSON.stringify(pair)],
		);
	before.close();

	const records = Records.open(folder, options);
	const migrated = records.comparisons.pairsOf(42);
	const [one, two, same] = migrated;
	expect(one?.criteria).toEqual({
		"fits the posting": { pick: "b", why: PAIR_1.why },
		plain: { pick: "a", why: PAIR_1.why },
		clear: { pick: "a", why: PAIR_1.why },
	});
	expect(two?.criteria).toEqual({
		"fits the posting": { pick: "b", why: PAIR_2.why },
		plain: { pick: "tie", why: PAIR_2.why },
		clear: { pick: "a", why: PAIR_2.why },
	});
	for (const pair of [one, two]) {
		expect(pair && "better" in pair).toBe(false);
		expect(pair && "why" in pair).toBe(false);
		// the single grader's grades and the picking judge's grades stay: bars and calibration read them
		expect(pair?.single).toEqual(OWN);
		expect(pair?.grades).toBeDefined();
	}
	// the setup's single graders, their file named as it was written (T32)
	const setup = records.comparisons.get(42)?.setup;
	expect(setup?.single).toEqual([
		{ criterion: "no BS", files: ["own-no-bs-1.txt"] },
	]);
	expect(setup).not.toHaveProperty("own");
	for (const pair of migrated) expect(pair).not.toHaveProperty("own");
	// two equal replies, never judged: their tie stands as it is written today
	// two equal replies, never judged: their tie stands on every criterion, the why with it (T30)
	const tied = { pick: "tie" as const, why: SAME.why };
	expect(same?.criteria).toEqual({
		"no BS": tied,
		"fits the posting": tied,
		plain: tied,
		clear: tied,
	});
	expect(same && "better" in same).toBe(false);
	records.close();
	// once: a second open finds nothing left to rewrite
	const again = Records.open(folder, options);
	expect(again.comparisons.pairsOf(42)).toEqual(migrated);
	again.close();
});

test("a judge's answer file of before is rewritten on disk once at the open: a pick per pairwise criterion, A shown first", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-lines-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const options = { home, clock: () => new Date("2026-12-17T10:00:00.000Z") };
	Records.open(folder, options).close();
	const judge = join(home, "judge-1.txt");
	const answers = join(home, "picks-1.jsonl");
	writeFileSync(judge, "told");
	const now = JSON.stringify({
		pair: "p-2",
		criteria: { clear: { why: "w", pick: "B" } },
	});
	writeFileSync(
		answers,
		[
			JSON.stringify({
				pair: "p-1",
				why: "1: dates",
				grades_1: { "fits the posting": 2, plain: 4, clear: 4, "no BS": 1 },
				grades_2: { "fits the posting": 4, plain: 4, clear: 1, "no BS": 5 },
				better: "1",
			}),
			now,
		].join("\n"),
	);
	const before = new Database(
		join(
			home,
			".graph-bench",
			"projects",
			folderHash(folder),
			"records.sqlite",
		),
	);
	before.run(
		"INSERT INTO comparisons (id, experiment, a, b, at, setup) VALUES (7, 1, 'why:x', 'original', ?, ?)",
		[
			"2026-12-17T19:00:00.000Z",
			JSON.stringify({ kind: "full", criteria: CRITERIA, files: [judge] }),
		],
	);
	before.close();
	Records.open(folder, options).close();
	const migrated = readFileSync(answers, "utf8");
	// "no BS" has a judge of its own: not the picking judge's
	expect(migrated.split("\n")).toEqual([
		JSON.stringify({
			pair: "p-1",
			criteria: {
				"fits the posting": { why: "1: dates", pick: "B" },
				plain: { why: "1: dates", pick: "tie" },
				clear: { why: "1: dates", pick: "A" },
			},
		}),
		now,
	]);
	// once: a second open leaves it as it is
	Records.open(folder, options).close();
	expect(readFileSync(answers, "utf8")).toBe(migrated);
});

test("an import of before with a whole pick and no criterion: the pick stands as the judge's pick", () => {
	expect(
		pairByCriterion(
			{ case: "c0x", better: "b", why: "2 reads better" },
			new Set(),
		),
	).toEqual({
		case: "c0x",
		criteria: { "the judge's pick": { pick: "b", why: "2 reads better" } },
	});
});
