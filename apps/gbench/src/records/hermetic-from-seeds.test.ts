// T115's pass after T101's rebuilt seeds, as T117b bounds it: only a root the rebuild seeded, and only a read of a key the
// call tree had not written yet, can find its flag raised by a missing seed alone.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import { ENTRIES_TABLES } from "./entries-records";
import { hermeticFromSeedsOnce } from "./hermetic-from-seeds";
import { seedsFromReadsOnce } from "./seeds-from-reads";

const NAMESPACE = '["profile","p1"]';
const noteItem = (text: string) =>
	JSON.stringify({
		namespace: ["profile", "p1"],
		key: "note",
		value: { text },
	});

/** Records with one root call `e1`, flagged not hermetic at its read at `step`, and its store ops as given. */
function flaggedRoot(
	ops: { step: number; op: string; call: string }[],
	readStep: number,
) {
	const database = new Database(":memory:");
	database.run(ENTRIES_TABLES);
	database.run("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)");
	database.run("ALTER TABLE snapshots ADD COLUMN partial INTEGER");
	database.run(
		`INSERT INTO entries (entry, root, run_id, graph_id, origin, configurable, started_at, not_hermetic)
		VALUES ('e1', 'e1', 'r1', 'g', 'app', '{}', '2026-12-22T00:00:00.000Z', ?)`,
		[
			JSON.stringify({
				entry: "e1",
				node: "n",
				step: readStep,
				op: "get",
				namespace: ["profile", "p1"],
				key: "note",
			}),
		],
	);
	for (const [index, { step, op, call }] of ops.entries())
		database.run(
			`INSERT INTO store_ops (entry, seq, node, step, op, namespace, key, call, at)
			VALUES ('e1', ?, 'n', ?, ?, ?, 'note', ?, ?)`,
			[
				index + 1,
				step,
				op,
				NAMESPACE,
				call,
				`2026-12-22T00:00:0${index + 1}.000Z`,
			],
		);
	const flagged = () =>
		database
			.query<{ n: number }, []>(
				"SELECT COUNT(*) AS n FROM entries WHERE not_hermetic IS NOT NULL",
			)
			.get()?.n;
	return { database, flagged };
}

test("T115: a read that found what the rebuilt seed holds, no write before it, is hermetic again", () => {
	const { database, flagged } = flaggedRoot(
		[
			{
				step: 1,
				op: "get",
				call: JSON.stringify({ result: JSON.parse(noteItem("v0")) }),
			},
		],
		1,
	);
	expect(seedsFromReadsOnce(database)).toBe(1);
	expect(hermeticFromSeedsOnce(database)).toBe(1);
	expect(flagged()).toBe(0);
});

test("T117b: seeded V0, the tree puts V1, another writer resets V0, the read finds V0: still not hermetic", () => {
	const { database, flagged } = flaggedRoot(
		[
			{
				step: 1,
				op: "get",
				call: JSON.stringify({ result: JSON.parse(noteItem("v0")) }),
			},
			{ step: 2, op: "put", call: JSON.stringify({ value: { text: "v1" } }) },
			{
				step: 3,
				op: "get",
				call: JSON.stringify({ result: JSON.parse(noteItem("v0")) }),
			},
		],
		3,
	);
	expect(seedsFromReadsOnce(database)).toBe(1);
	expect(hermeticFromSeedsOnce(database)).toBe(0);
	expect(flagged()).toBe(1);
});

test("T117b: a root the rebuild did not seed (its hook took a seed) is never cleared, its read matching or not", () => {
	const { database, flagged } = flaggedRoot(
		[
			{
				step: 1,
				op: "get",
				call: JSON.stringify({ result: JSON.parse(noteItem("v0")) }),
			},
		],
		1,
	);
	// the hook's own snapshot, holding what the read found: the rebuild leaves the root alone
	database.run(
		"INSERT INTO items (hash, namespace, key, value) VALUES ('h0', ?, 'note', '{\"text\":\"v0\"}')",
		[NAMESPACE],
	);
	database.run(
		`INSERT INTO snapshots (entry, namespace, items, taken_at) VALUES ('e1', ?, '["h0"]', '2026-12-22T00:00:00.500Z')`,
		[NAMESPACE],
	);
	expect(seedsFromReadsOnce(database)).toBe(0);
	expect(hermeticFromSeedsOnce(database)).toBe(0);
	expect(flagged()).toBe(1);
});

test("T117b: the untagged entries are read by their partial index, never a scan of every entry", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-untagged-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const path = join(records.project.recordsFolder, "records.sqlite");
	records.close();
	const database = new Database(path, { readonly: true });
	const plan = database
		.query<{ detail: string }, []>(
			"EXPLAIN QUERY PLAN SELECT * FROM entries WHERE replay IS NULL AND tags_hash IS NULL ORDER BY started_at",
		)
		.all()
		.map(({ detail }) => detail)
		.join("\n");
	database.close();
	expect(plan).toContain("entries_untagged");
});
