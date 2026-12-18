// The project's versions in the records (node-replay#D1, #D2): code at a commit, its worktree, and its server while up.
// What a version does is `versions/`'s; this is only its rows.
import type { Database } from "bun:sqlite";

/** One file a version changes against the original, as `git diff --numstat` counts it. */
export interface VersionFileChange {
	path: string;
	added: number;
	removed: number;
}

export interface VersionRecord {
	name: string;
	/** The ref it was named by (a branch, a tag, a commit), or its commit when detached. */
	ref: string;
	commit: string;
	worktree: string;
	why?: string;
	/** The pinned original (node-replay#D2): one per project. */
	original: boolean;
	/** gbench made its worktree (a pinned original), so gbench removes it. */
	madeWorktree: boolean;
	/** Its files against the original's commit; empty for the original. */
	changes: VersionFileChange[];
	/** The lockfile hash its worktree was last installed at. */
	installedLock?: string;
	/** While its server is up. */
	port?: number;
	pid?: number;
	/** The paths copied into its worktree, relative, deleted at stop. */
	copied: string[];
	/** Its server's log. */
	log?: string;
	added: string;
}

interface Row {
	name: string;
	ref: string;
	commit_sha: string;
	worktree: string;
	why: string | null;
	original: number;
	made_worktree: number;
	changes: string;
	installed_lock: string | null;
	port: number | null;
	pid: number | null;
	copied: string | null;
	log: string | null;
	added: string;
}

const versionOf = (row: Row): VersionRecord => ({
	name: row.name,
	ref: row.ref,
	commit: row.commit_sha,
	worktree: row.worktree,
	...(row.why === null ? {} : { why: row.why }),
	original: row.original === 1,
	madeWorktree: row.made_worktree === 1,
	changes: JSON.parse(row.changes) as VersionFileChange[],
	...(row.installed_lock === null ? {} : { installedLock: row.installed_lock }),
	...(row.port === null ? {} : { port: row.port }),
	...(row.pid === null ? {} : { pid: row.pid }),
	copied: row.copied === null ? [] : (JSON.parse(row.copied) as string[]),
	...(row.log === null ? {} : { log: row.log }),
	added: row.added,
});

export function versionReadsOf(database: Database) {
	return {
		versions: {
			get: (name: string): VersionRecord | undefined => {
				const row = database
					.query<Row, [string]>("SELECT * FROM versions WHERE name = ?")
					.get(name);
				return row ? versionOf(row) : undefined;
			},
			/** The original first, then by when they were added. */
			list: (): VersionRecord[] =>
				database
					.query<Row, []>(
						"SELECT * FROM versions ORDER BY original DESC, added, name",
					)
					.all()
					.map(versionOf),
		},
	};
}

/** What a version is when it is added or pinned; its server's state comes later. */
export type VersionAdding = Omit<
	VersionRecord,
	"added" | "installedLock" | "port" | "pid" | "copied" | "log"
>;

/** Its server's state: set while up, every field cleared at stop. */
export interface VersionServing {
	port?: number;
	pid?: number;
	copied: string[];
	log?: string;
}

export function versionWritesOf(database: Database, now: () => string) {
	const reads = versionReadsOf(database);
	return {
		versions: {
			...reads.versions,
			/** Adds it, or replaces the one of that name (its server state and install kept only when the worktree is the same: a
			 * re-pinned original's new worktree is installed again, SH-MJ1). */
			put: (version: VersionAdding) => {
				database.run(
					`INSERT INTO versions (name, ref, commit_sha, worktree, why, original, made_worktree, changes, added)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT (name) DO UPDATE SET ref = excluded.ref, commit_sha = excluded.commit_sha,
					 installed_lock = CASE WHEN versions.worktree = excluded.worktree THEN versions.installed_lock END,
					 worktree = excluded.worktree, why = excluded.why, original = excluded.original,
					 made_worktree = excluded.made_worktree, changes = excluded.changes`,
					[
						version.name,
						version.ref,
						version.commit,
						version.worktree,
						version.why ?? null,
						version.original ? 1 : 0,
						version.madeWorktree ? 1 : 0,
						JSON.stringify(version.changes),
						now(),
					],
				);
			},
			installed: (name: string, lock: string) => {
				database.run("UPDATE versions SET installed_lock = ? WHERE name = ?", [
					lock,
					name,
				]);
			},
			serving: (name: string, serving: VersionServing) => {
				database.run(
					"UPDATE versions SET port = ?, pid = ?, copied = ?, log = ? WHERE name = ?",
					[
						serving.port ?? null,
						serving.pid ?? null,
						JSON.stringify(serving.copied),
						serving.log ?? null,
						name,
					],
				);
			},
			remove: (name: string) => {
				database.run("DELETE FROM versions WHERE name = ?", [name]);
			},
		},
	};
}
