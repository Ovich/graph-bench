import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import { ENTRIES_TABLES, entryReadsOf } from "./entries-records";

/** Records on disk and a second connection to them: the writes below are another process's to the reader. */
function opened() {
	const home = mkdtempSync(join(tmpdir(), "gbench-hashes-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const records = Records.open(folder, { home, clock: () => new Date() });
	const writer = new Database(
		join(records.project.captureFolder, "..", "records.sqlite"),
	);
	const entry = (id: string, root: string, rootSeq: number | null) =>
		writer.run(
			`INSERT INTO entries (entry, root, parent_entry, run_id, graph_id, origin, input, configurable, started_at, root_seq)
			VALUES (?, ?, ?, ?, 'g', 'app', '{"a":1}', '{}', '2026-12-23T10:00:00.000Z', ?)`,
			[id, root, id === root ? null : root, id, rootSeq],
		);
	return { records, writer, entry };
}

test("the hashes kept always equal those worked out afresh, whatever another connection writes", () => {
	const { records, writer, entry } = opened();
	entry("root", "root", null);
	entry("nested", "root", 5);
	entry("other", "other", null);
	/** Every entry's hashes as kept, checked against a reader that keeps none yet. */
	const hashes = () => {
		const fresh = entryReadsOf(writer).entries;
		return ["root", "nested", "other"].map((id) => {
			const held = records.entries.get(id);
			const read = fresh.get(id);
			if (!held || !read) return "gone";
			const kept = records.entries.hashesOf(held);
			expect(kept).toEqual(fresh.hashesOf(read));
			return `${kept.inputHash}/${kept.snapshotHash}`;
		});
	};
	const item = (hash: string, value: string) =>
		writer.run(
			`INSERT INTO items (hash, namespace, key, value) VALUES (?, '["n"]', 'k', ?)`,
			[hash, value],
		);
	const steps: [string, () => void, moves: boolean[]][] = [
		[
			"a snapshot naming an item not written yet",
			() =>
				writer.run(
					`INSERT INTO snapshots (entry, namespace, items, taken_at) VALUES ('root', '["n"]', '["h1"]', '2026-12-23T10:00:01.000Z')`,
				),
			[true, true, false],
		],
		[
			"the item, after its snapshot",
			() => item("h1", '"one"'),
			[true, true, false],
		],
		[
			"the snapshot's items grown",
			() => {
				item("h2", '"two"');
				writer.run(
					`UPDATE snapshots SET items = '["h1","h2"]' WHERE entry = 'root'`,
				);
			},
			[true, true, false],
		],
		[
			"a put before the nested entry",
			() =>
				writer.run(
					`INSERT INTO store_ops (entry, seq, node, step, op, namespace, key, call, at)
					VALUES ('root', 3, 'x', 1, 'put', '["n"]', 'k', '{"value":"three"}', '2026-12-23T10:00:02.000Z')`,
				),
			[false, true, false],
		],
		[
			"a read, which writes nothing",
			() =>
				writer.run(
					`INSERT INTO store_ops (entry, seq, node, step, op, namespace, key, call, at)
					VALUES ('root', 4, 'x', 1, 'get', '["n"]', 'k', '{}', '2026-12-23T10:00:02.000Z')`,
				),
			[false, false, false],
		],
		[
			"an entry's input",
			() =>
				writer.run(
					`UPDATE entries SET input = '{"a":2}' WHERE entry = 'other'`,
				),
			[false, false, true],
		],
		[
			"an item purged",
			() => writer.run("DELETE FROM items WHERE hash = 'h2'"),
			[true, false, false],
		],
	];
	let before = hashes();
	for (const [name, write, moves] of steps) {
		write();
		const after = hashes();
		expect([name, ...after.map((each, at) => each !== before[at])]).toEqual([
			name,
			...moves,
		]);
		before = after;
	}
	writer.close();
	records.close();
});

test("a recording's writes to one call tree have no other tree's hashes worked out again", () => {
	const { records, writer, entry } = opened();
	for (let n = 0; n < 50; n++) entry(`e${n}`, `e${n}`, null);
	const all = Array.from({ length: 50 }, (_, n) =>
		records.entries.get(`e${n}`),
	);
	const hashAll = () => {
		for (const each of all) if (each) records.entries.hashesOf(each);
	};
	hashAll();
	writer.run(
		`INSERT INTO snapshots (entry, namespace, items, taken_at) VALUES ('e7', '["n"]', '[]', '2026-12-23T10:00:01.000Z')`,
	);
	let read = 0;
	const query = JSON.stringify;
	JSON.stringify = ((...args: Parameters<typeof query>) => {
		read++;
		return query(...args);
	}) as typeof query;
	try {
		hashAll();
	} finally {
		JSON.stringify = query;
	}
	// one entry's: its input, and its seed's namespaces and items
	expect(read).toBeGreaterThan(0);
	expect(read).toBeLessThan(10);
	writer.close();
	records.close();
});

test("records opened before the counts were made are read each time, never kept", () => {
	const database = new Database(":memory:");
	database.run(ENTRIES_TABLES);
	database.run("ALTER TABLE snapshots ADD COLUMN partial INTEGER");
	database.run(
		`INSERT INTO entries (entry, root, run_id, graph_id, origin, input, configurable, started_at)
		VALUES ('e', 'e', 'e', 'g', 'app', '1', '{}', '2026-12-23T10:00:00.000Z')`,
	);
	const { entries } = entryReadsOf(database);
	const read = () => {
		const entry = entries.get("e");
		return entry && entries.hashesOf(entry).inputHash;
	};
	const before = read();
	database.run("UPDATE entries SET input = '2'");
	expect(read()).not.toBe(before);
});
