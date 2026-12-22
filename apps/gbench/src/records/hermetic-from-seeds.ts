// T115, once per records, after T101's seeds from reads: a case flagged not hermetic only because its hook took no seed
// (a store with no search: what the read found differed from an empty seed it assumed) is hermetic again once its seed
// holds what that read found. A read that found something else than its seed, or than its own call tree wrote, stays
// flagged: another writer touched the store.
import type { Database } from "bun:sqlite";
import type { NotHermeticLine } from "@graph-bench/contracts";

/** The meta mark that the flags were held against the rebuilt seeds. */
const HERMETIC_FROM_SEEDS_KEY = "hermetic_from_seeds";

type Flag = Omit<NotHermeticLine, "type" | "t" | "pid">;

/** How many cases were found hermetic after all; 0 after the first call. */
export function hermeticFromSeedsOnce(database: Database): number {
	const isDone = database
		.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?")
		.get(HERMETIC_FROM_SEEDS_KEY);
	if (isDone) return 0;
	const flagged = database
		.query<{ entry: string; root: string; not_hermetic: string }, []>(
			"SELECT entry, root, not_hermetic FROM entries WHERE not_hermetic IS NOT NULL AND replay IS NULL",
		)
		.all();
	const readOf = database.query<
		{ call: string },
		[string, string, number, string, string]
	>(
		"SELECT call FROM store_ops WHERE entry = ? AND node = ? AND step = ? AND op = ? AND namespace = ? ORDER BY seq",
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
