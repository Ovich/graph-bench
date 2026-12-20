// The project's versions in the records (node-replay#D1, #D2): code at a commit, and its server while up.
// What a version does is `versions/`'s; this is only its rows.
import type { Database } from "bun:sqlite";

export interface VersionRecord {
	name: string;
	/** The ref it was named by (a branch, a tag, a commit), or its commit when detached. */
	ref: string;
	commit: string;
	/** The folder it was committed in; the original's, the bench's own worktree it is replayed from. */
	worktree: string;
	why?: string;
	/** The pinned original (node-replay#D2): one per project. */
	original: boolean;
	/** While its server is up. */
	port?: number;
	pid?: number;
	/** The paths copied into the worktree it is served from, relative, deleted at stop. */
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
	"added" | "port" | "pid" | "copied" | "log"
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
			/** Adds it, or replaces the one of that name, its server's state kept. */
			put: (version: VersionAdding) => {
				database.run(
					`INSERT INTO versions (name, ref, commit_sha, worktree, why, original, added)
					 VALUES (?, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT (name) DO UPDATE SET ref = excluded.ref, commit_sha = excluded.commit_sha,
					 worktree = excluded.worktree, why = excluded.why, original = excluded.original`,
					[
						version.name,
						version.ref,
						version.commit,
						version.worktree,
						version.why ?? null,
						version.original ? 1 : 0,
						now(),
					],
				);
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
		},
	};
}
