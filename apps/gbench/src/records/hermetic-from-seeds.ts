// T115, once per records, after T101's seeds from reads: a case flagged not hermetic only because its hook took no seed
// (a store with no search: what the read found differed from an empty seed it assumed) is hermetic again once its seed
// holds what that read found. Only a root the rebuild seeded is looked at, and only a read of a key its own call tree
// had not written yet (T117b): what it found then is the seed's or another writer's. Any other read stays flagged.
import type { Database } from "bun:sqlite";
import type { NotHermeticLine } from "@graph-bench/contracts";
import { rootsSeededFromReads } from "./seeds-from-reads";

/** The meta mark that the flags were held against the rebuilt seeds. */
const HERMETIC_FROM_SEEDS_KEY = "hermetic_from_seeds";

type Flag = Omit<NotHermeticLine, "type" | "t" | "pid">;

/** How many cases were found hermetic after all; 0 after the first call. */
export function hermeticFromSeedsOnce(database: Database): number {
	const isDone = database
		.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?")
		.get(HERMETIC_FROM_SEEDS_KEY);
	if (isDone) return 0;
	const seededRoots = rootsSeededFromReads(database);
	const flagged = database
		.query<{ entry: string; root: string; not_hermetic: string }, []>(
			"SELECT entry, root, not_hermetic FROM entries WHERE not_hermetic IS NOT NULL AND replay IS NULL",
		)
		.all()
		.filter(({ root }) => seededRoots.has(root));
	const readOf = database.query<
		{ seq: number; call: string },
		[string, string, number, string, string]
	>(
		"SELECT seq, call FROM store_ops WHERE entry = ? AND node = ? AND step = ? AND op = ? AND namespace = ? ORDER BY seq",
	);
	// seq counts per root call: a put or delete of the key anywhere in the tree before the read
	const wroteBefore = database.query<
		{ wrote: number },
		[string, string, string, number]
	>(
		`SELECT 1 AS wrote FROM store_ops o JOIN entries e ON e.entry = o.entry
		WHERE e.root = ? AND o.op IN ('put', 'delete') AND o.namespace = ? AND o.key = ? AND o.seq < ? LIMIT 1`,
	);
	const seededValuesOf = database.query<
		{ value: string | null },
		[string, string, string]
	>(
		`SELECT i.value FROM snapshots s JOIN entries x ON x.entry = s.entry, json_each(s.items) h
		JOIN items i ON i.hash = h.value WHERE x.root = ? AND s.namespace = ? AND i.key = ?`,
	);
	const clear = database.query(
		"UPDATE entries SET not_hermetic = NULL WHERE entry = ?",
	);
	let cleared = 0;
	database.transaction(() => {
		for (const { entry, root, not_hermetic } of flagged) {
			const flag = JSON.parse(not_hermetic) as Flag;
			const namespace = JSON.stringify(flag.namespace);
			const found = readOf
				.all(entry, flag.node, flag.step, flag.op, namespace)
				.filter(({ seq }) => !wroteBefore.get(root, namespace, flag.key, seq))
				.map(({ call }) => valueRead(flag, call));
			const seeded = seededValuesOf
				.all(root, namespace, flag.key)
				.map(({ value }) => value ?? "null");
			if (
				found.some((value) => value !== undefined && seeded.includes(value))
			) {
				clear.run(entry);
				cleared++;
			}
		}
		database.run("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)", [
			HERMETIC_FROM_SEEDS_KEY,
			"1",
		]);
	})();
	return cleared;
}

/** The value the flagged read found at its key, as JSON; undefined where its recorded result does not hold it. */
function valueRead(flag: Flag, call: string): string | undefined {
	const { result } = JSON.parse(call) as { result?: unknown };
	const items =
		flag.op === "get"
			? result
				? [result]
				: []
			: Array.isArray(result)
				? result
				: [];
	const item = (items as { key?: string; value?: unknown }[]).find(
		(each) => each.key === flag.key,
	);
	return item ? JSON.stringify(item.value ?? null) : undefined;
}
