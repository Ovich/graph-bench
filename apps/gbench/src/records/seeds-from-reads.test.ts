// T101's one-time rebuild of seeds from recorded reads (T111): its mark commits with its seeds, so a throw is tried again.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { ENTRIES_TABLES } from "./entries-records";
import { seedsFromReadsOnce } from "./seeds-from-reads";

test("T111: a rebuild that throws leaves no mark: the next start seeds what it could not", () => {
	const database = new Database(":memory:");
	database.run(ENTRIES_TABLES);
	database.run("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)");
	// as records-schema's ADDED_COLUMNS gives it
	database.run("ALTER TABLE snapshots ADD COLUMN partial INTEGER");
	database.run(
		`INSERT INTO entries (entry, root, run_id, graph_id, origin, configurable, started_at)
		VALUES ('e1', 'e1', 'r1', 'g', 'app', '{}', '2026-12-22T00:00:00.000Z')`,
	);
	const readOf = (call: string) =>
		database.run(
			`INSERT OR REPLACE INTO store_ops (entry, seq, node, step, op, namespace, key, call, at)
			VALUES ('e1', 1, 'n', 1, 'get', '["profile","p1"]', 'note', ?, '2026-12-22T00:00:01.000Z')`,
			[call],
		);
	readOf("{ not json");
	expect(() => seedsFromReadsOnce(database)).toThrow();
	expect(database.query("SELECT * FROM meta").all()).toEqual([]);
	readOf(
		JSON.stringify({
			result: {
				namespace: ["profile", "p1"],
				key: "note",
				value: { text: "n" },
			},
		}),
	);
	expect(seedsFromReadsOnce(database)).toBe(1);
	expect(seedsFromReadsOnce(database)).toBe(0);
});
