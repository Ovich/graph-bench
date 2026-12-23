// A case's hashes, worked out once while what they are read from stands. They hash an entry's whole input and the store
// its call tree started on: worked out for every entry kept at each read of the pool, they were the largest cost of a
// page followed live. What they are read from moves only with its root's call tree, so each root has a count its rows'
// writes move, by trigger (another process's writes too).
import type { Database } from "bun:sqlite";

export interface CaseHashes {
	inputHash: string;
	snapshotHash: string;
}

/** The mark every root's hashes stand on besides their own: an item deleted may be any root's. */
const ALL_ROOTS = "";

const moved = (root: string): string =>
	`INSERT INTO root_marks (root, n) VALUES (${root}, 1) ON CONFLICT (root) DO UPDATE SET n = n + 1;`;
const movedByEntry = (entry: string): string =>
	`INSERT INTO root_marks (root, n) SELECT root, 1 FROM entries WHERE entry = ${entry} ON CONFLICT (root) DO UPDATE SET n = n + 1;`;
const trigger = (
	name: string,
	on: string,
	when: string,
	then: string,
): string =>
	`CREATE TRIGGER IF NOT EXISTS root_marked_on_${name} AFTER ${on}${when && ` WHEN ${when}`} BEGIN ${then} END;`;
const isWrite = (row: string) => `${row}.op IN ('put', 'delete')`;

/** Made at open (`IF NOT EXISTS`: an existing home gains them in place; a root with no row stands at 0). */
export const ROOT_MARKS = `
CREATE TABLE IF NOT EXISTS root_marks (root TEXT PRIMARY KEY, n INTEGER NOT NULL) WITHOUT ROWID;
${[
	trigger("entry_insert", "INSERT ON entries", "", moved("NEW.root")),
	trigger(
		"entry_update",
		"UPDATE OF input, root, root_seq, thread_id, run_id ON entries",
		"",
		moved("NEW.root"),
	),
	trigger("entry_delete", "DELETE ON entries", "", moved("OLD.root")),
	trigger(
		"snapshot_insert",
		"INSERT ON snapshots",
		"",
		movedByEntry("NEW.entry"),
	),
	trigger(
		"snapshot_update",
		"UPDATE ON snapshots",
		"",
		movedByEntry("NEW.entry"),
	),
	trigger(
		"snapshot_delete",
		"DELETE ON snapshots",
		"",
		movedByEntry("OLD.entry"),
	),
	trigger(
		"write_insert",
		"INSERT ON store_ops",
		isWrite("NEW"),
		movedByEntry("NEW.entry"),
	),
	trigger(
		"write_delete",
		"DELETE ON store_ops",
		isWrite("OLD"),
		movedByEntry("OLD.entry"),
	),
	trigger("item_delete", "DELETE ON items", "", moved(`'${ALL_ROOTS}'`)),
].join("\n")}
`;

/** Past this many entries the hashes kept start again: no cache without a bound. */
const KEPT_MOST = 50_000;

/**
 * `read` once per change of its entry's call tree. A read that says it is not settled (an item its snapshot names not
 * written yet) is made again next time, as is every read of records opened before the counts were made.
 */
export function caseHashesOf(database: Database) {
	const kept = new Map<string, { mark: string; hashes: CaseHashes }>();
	const markOf = (root: string): string | undefined => {
		try {
			return database
				.query<{ mark: string }, [string, string]>(
					"SELECT COALESCE((SELECT n FROM root_marks WHERE root = ?), 0) || '/' || COALESCE((SELECT n FROM root_marks WHERE root = ?), 0) AS mark",
				)
				.get(root, ALL_ROOTS)?.mark;
		} catch {
			return undefined;
		}
	};
	return (
		{ entry, root }: { entry: string; root: string },
		read: () => { hashes: CaseHashes; isSettled: boolean },
	): CaseHashes => {
		const mark = markOf(root);
		const held = kept.get(entry);
		if (held && held.mark === mark) return held.hashes;
		const { hashes, isSettled } = read();
		if (mark !== undefined && isSettled) {
			if (kept.size >= KEPT_MOST) kept.clear();
			kept.set(entry, { mark, hashes });
		}
		return hashes;
	};
}
