// Blocks (recording-storage#1241): each item of a JSON array value is stored once, as a block named by the sha256 of
// its bytes; the value is kept as a frame, its skeleton with each item replaced by `{"$b": id}`. Recorded calls, run
// values, state and lab variants reference the same blocks, so a block is one identity across them. Generic: arrays are
// split into their items wherever they sit, with no knowledge of a project's channels. Internal to records/.
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";

/** A block's identity: the sha256 of its bytes, lowercase hex. */
export type BlockId = string;

const REF = "$b";
const LITERAL = "$o";
/** The most bytes of recent blocks one reader or writer keeps (memory stays bounded, field-019's lesson). */
const RECENT_BYTES_MOST = 8_000_000;
/** Ids per `IN (…)` query, under SQLite's variable limit. */
const IN_CHUNK = 500;

const idOf = (bytes: string): BlockId =>
	createHash("sha256").update(bytes).digest("hex");

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** An object whose only key is a marker would read back as one: it is kept as a literal instead. */
const looksLikeMarker = (value: Record<string, unknown>) => {
	const keys = Object.keys(value);
	return keys.length === 1 && (keys[0] === REF || keys[0] === LITERAL);
};

/** The block ids a frame's skeleton references, in order: the same walk `load` makes, so a literal kept as `{"$o": …}` is never read as a reference, whatever it holds. */
function refsIn(skeleton: unknown, into: BlockId[] = []): BlockId[] {
	if (Array.isArray(skeleton)) {
		for (const item of skeleton) refsIn(item, into);
		return into;
	}
	if (!isObject(skeleton)) return into;
	if (looksLikeMarker(skeleton)) {
		if (REF in skeleton && typeof skeleton[REF] === "string")
			into.push(skeleton[REF]);
		return into;
	}
	for (const field of Object.values(skeleton)) refsIn(field, into);
	return into;
}

const recentByDatabase = new WeakMap<
	Database,
	{ blocks: Map<BlockId, string>; bytes: number }
>();
const recentOf = (database: Database) => {
	let memory = recentByDatabase.get(database);
	if (!memory) {
		memory = { blocks: new Map(), bytes: 0 };
		recentByDatabase.set(database, memory);
	}
	return memory;
};
/** Forgets the recent blocks of a database (after a sweep or a clear, a block held there may be gone). */
export function forgetRecentBlocks(database: Database) {
	recentByDatabase.delete(database);
}

export function blocksOf(database: Database) {
	// Prepared on first use: a reader of records not yet upgraded never touches the table.
	const put = {
		run: (id: string, bytes: string) =>
			database
				.query<unknown, [string, string]>(
					"INSERT OR IGNORE INTO blocks (id, bytes) VALUES (?, ?)",
				)
				.run(id, bytes),
	};
	// Blocks never change under their id: the recently read or written ones are kept, bounded, so a run's calls that
	// share their messages read each block once and a write skips the ones already stored.
	// One memory per database, shared by every reader and writer of it, so a sweep forgets for all of them.
	const memory = recentOf(database);
	const recent = memory.blocks;
	const remember = (id: BlockId, bytes: string) => {
		if (recent.has(id)) return;
		recent.set(id, bytes);
		memory.bytes += bytes.length;
		for (const [oldest, held] of recent) {
			if (memory.bytes <= RECENT_BYTES_MOST) break;
			recent.delete(oldest);
			memory.bytes -= held.length;
		}
	};
	/** The blocks' bytes for these ids, read in one query per chunk for those not held. */
	const bytesOf = (ids: Iterable<BlockId>): Map<BlockId, string> => {
		const found = new Map<BlockId, string>();
		const missing: BlockId[] = [];
		for (const id of ids) {
			const held = recent.get(id);
			if (held === undefined) missing.push(id);
			else found.set(id, held);
		}
		for (let at = 0; at < missing.length; at += IN_CHUNK) {
			const chunk = missing.slice(at, at + IN_CHUNK);
			for (const row of database
				.query<{ id: string; bytes: string }, string[]>(
					`SELECT id, bytes FROM blocks WHERE id IN (${chunk.map(() => "?").join(", ")})`,
				)
				.all(...chunk)) {
				found.set(row.id, row.bytes);
				remember(row.id, row.bytes);
			}
		}
		return found;
	};

	/** An array's item becomes a block, a nested array is walked, a scalar stays inline. */
	const itemOf = (item: unknown): unknown => {
		if (Array.isArray(item)) return item.map(itemOf);
		if (item === null || (typeof item !== "object" && typeof item !== "string"))
			return item;
		const bytes = JSON.stringify(item);
		const id = idOf(bytes);
		if (!recent.has(id)) {
			put.run(id, bytes);
			remember(id, bytes);
		}
		return { [REF]: id };
	};

	const skeletonOf = (value: unknown): unknown => {
		if (Array.isArray(value)) return value.map(itemOf);
		if (!isObject(value)) return value;
		if (looksLikeMarker(value)) return { [LITERAL]: value };
		return Object.fromEntries(
			Object.entries(value).map(([key, field]) => [key, skeletonOf(field)]),
		);
	};

	const wholeOf = (skeleton: unknown, found: Map<BlockId, string>): unknown => {
		if (Array.isArray(skeleton))
			return skeleton.map((item) => wholeOf(item, found));
		if (!isObject(skeleton)) return skeleton;
		if (looksLikeMarker(skeleton)) {
			if (LITERAL in skeleton) return skeleton[LITERAL];
			const id = skeleton[REF] as string;
			const bytes = found.get(id);
			if (bytes === undefined)
				throw new Error(`records: block ${id} is missing`);
			return JSON.parse(bytes) as unknown;
		}
		return Object.fromEntries(
			Object.entries(skeleton).map(([key, field]) => [
				key,
				wholeOf(field, found),
			]),
		);
	};

	return {
		/** The frame to keep for a value, its blocks stored; null for none. */
		store: (value: unknown): string | null =>
			value === undefined || value === null
				? null
				: JSON.stringify(skeletonOf(value)),
		/** The value a frame stands for, whole; undefined for none. */
		load: (frame: string | null): unknown => {
			if (frame === null) return undefined;
			const skeleton = JSON.parse(frame) as unknown;
			return wholeOf(skeleton, bytesOf(refsIn(skeleton)));
		},
		/** The block ids a frame references, in order. */
		idsOf: (frame: string | null): BlockId[] =>
			frame === null ? [] : refsIn(JSON.parse(frame)),
		/**
		 * Deletes the blocks no frame references (a purge's sweep); returns how many went. One write transaction from the
		 * scan of the frames to the delete, taken at once (`BEGIN IMMEDIATE`), so no frame written between them loses its
		 * blocks; inside a caller's transaction it is that transaction's part.
		 */
		sweep: (): number => {
			const swept = () => {
				database.run(
					"CREATE TEMP TABLE IF NOT EXISTS held_blocks (id TEXT PRIMARY KEY)",
				);
				database.run("DELETE FROM held_blocks");
				const hold = database.query<unknown, [string]>(
					"INSERT OR IGNORE INTO held_blocks (id) VALUES (?)",
				);
				for (const { frame } of database
					.query<{ frame: string }, []>(FRAMES_QUERY)
					.iterate())
					for (const id of refsIn(JSON.parse(frame))) hold.run(id);
				const removed = database.run(
					"DELETE FROM blocks WHERE id NOT IN (SELECT id FROM held_blocks)",
				).changes;
				database.run("DELETE FROM held_blocks");
				return removed;
			};
			const removed = database.inTransaction
				? swept()
				: database.transaction(swept).immediate();
			memory.blocks.clear();
			memory.bytes = 0;
			return removed;
		},
	};
}

export type Blocks = ReturnType<typeof blocksOf>;

/** Every column that holds a frame. */
const FRAMES_QUERY = [
	"SELECT context AS frame FROM calls WHERE context IS NOT NULL",
	"SELECT raw_input FROM calls WHERE raw_input IS NOT NULL",
	"SELECT input FROM runs WHERE input IS NOT NULL",
	"SELECT run_values FROM runs WHERE run_values IS NOT NULL",
	"SELECT value FROM state_blobs",
	"SELECT request FROM variants WHERE request IS NOT NULL",
].join(" UNION ALL ");
