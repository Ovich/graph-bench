// T101, once per records: the app cases kept with no snapshot (a hook that took seeds by `search` on a store with none, its
// error swallowed) seeded from their recorded reads, as the hook now takes them: in each root call, the first get or
// search result of each key before the call tree wrote it is a partial snapshot; a key written first was absent.
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type { StoreItem } from "@graph-bench/contracts";

/** The meta mark that the seeds were rebuilt from the reads: the roots it seeded, as JSON (T117b; `1` before). */
const SEEDS_FROM_READS_KEY = "seeds_from_reads";

/** T117b: the root calls the rebuild seeded; none where it ran before it kept them, or not yet. */
export function rootsSeededFromReads(database: Database): Set<string> {
	const row = database
		.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?")
		.get(SEEDS_FROM_READS_KEY);
	try {
		const roots = JSON.parse(row?.value ?? "[]") as unknown;
		return new Set(Array.isArray(roots) ? (roots as string[]) : []);
	} catch {
		return new Set();
	}
}

/** The hook's item hash (store-capture.mjs `writtenItem`), so a rebuilt item is the one a hook would have written. */
const itemHashOf = ({ namespace, key, value }: StoreItem) =>
	createHash("sha256")
		.update(JSON.stringify([namespace, key, value]))
		.digest("hex")
		.slice(0, 32);

interface OpRow {
	entry: string;
	op: string;
	namespace: string;
	key: string | null;
	call: string;
	at: string;
}

/** How many root calls were seeded from their reads; 0 after the first call. */
export function seedsFromReadsOnce(database: Database): number {
	// the mark and the seeds commit together: a throw leaves neither, and the next start tries again (T111)
	return database.transaction(() => {
		const isFirst =
			database.run("INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)", [
				SEEDS_FROM_READS_KEY,
				"[]",
			]).changes > 0;
		if (!isFirst) return 0;
		const seeded = seededFromReads(database);
		database.run("UPDATE meta SET value = ? WHERE key = ?", [
			JSON.stringify([...seeded]),
			SEEDS_FROM_READS_KEY,
		]);
		return seeded.size;
	})();
}

/** Each root call kept with no snapshot seeded from its reads: those seeded. */
function seededFromReads(database: Database): Set<string> {
	const roots = database
		.query<{ root: string }, []>(
			`SELECT DISTINCT e.root FROM entries e JOIN store_ops o ON o.entry = e.entry
			WHERE e.replay IS NULL AND o.op IN ('get', 'search')
			AND NOT EXISTS (SELECT 1 FROM snapshots s JOIN entries x ON x.entry = s.entry WHERE x.root = e.root)`,
		)
		.all();
	const opsOf = database.query<OpRow, [string]>(
		`SELECT o.entry, o.op, o.namespace, o.key, o.call, o.at FROM store_ops o JOIN entries e ON e.entry = o.entry
		WHERE e.root = ? ORDER BY o.seq`,
	);
	const addItem = database.query(
		"INSERT OR IGNORE INTO items (hash, namespace, key, value) VALUES (?, ?, ?, ?)",
	);
	const addSnapshot = database.query(
		`INSERT INTO snapshots (entry, namespace, items, partial, taken_at) VALUES (?, ?, ?, 1, ?)
		ON CONFLICT (entry, namespace) DO UPDATE SET items = json_insert(items, '$[#]', json_extract(excluded.items, '$[0]'))`,
	);
	const takenEmpty = database.query(
		"INSERT OR IGNORE INTO snapshots (entry, namespace, items, partial, taken_at) VALUES (?, ?, '[]', 1, ?)",
	);
	const seeded = new Set<string>();
	for (const { root } of roots) {
		const seen = new Set<string>();
		for (const op of opsOf.all(root)) {
			const call = JSON.parse(op.call) as { result?: unknown };
			const touched: {
				namespace: string[];
				key: string;
				item?: StoreItem;
			}[] =
				op.op === "get" || op.op === "put" || op.op === "delete"
					? [
							{
								namespace: JSON.parse(op.namespace),
								key: op.key ?? "",
								...(op.op === "get" && call.result
									? { item: call.result as StoreItem }
									: {}),
							},
						]
					: ((call.result ?? []) as StoreItem[]).map((item) => ({
							namespace: item.namespace,
							key: item.key,
							item,
						}));
			for (const { namespace, key, item } of touched) {
				const address = JSON.stringify([namespace, key]);
				if (seen.has(address)) continue;
				seen.add(address);
				// a write first: the key was absent, as far as the call tree knew
				if (!item && op.op !== "get") continue;
				if (!item) {
					// a get that found nothing: its namespace taken in part, empty, the key read as absent (T111)
					takenEmpty.run(op.entry, JSON.stringify(namespace), op.at);
					seeded.add(root);
					continue;
				}
				const hash = itemHashOf(item);
				addItem.run(
					hash,
					JSON.stringify(item.namespace),
					item.key,
					JSON.stringify(item.value ?? null),
				);
				addSnapshot.run(
					op.entry,
					JSON.stringify(namespace),
					JSON.stringify([hash]),
					op.at,
				);
				seeded.add(root);
			}
		}
	}
	return seeded;
}
