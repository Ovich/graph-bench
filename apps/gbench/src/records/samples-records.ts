// The project's samples in the records (node-replay §3 replay): one case replayed on one version, its nodes' outputs and
// every model call it made. What a sample means is `replay/`'s; this is only its rows.
import type { Database } from "bun:sqlite";

export interface SampleCallRecord {
	node: string;
	label?: string;
	model?: string;
	effort?: string;
	usage: unknown;
	/** Dollars; null when the model has no price. */
	cost: number | null;
	cache: { read: number; write: number };
	request?: unknown;
	response?: unknown;
}

export interface SampleRecord {
	/** `scratch/<case>/<version>/<k>`, or an experiment's `exp:<n>/<case>/<version>/<k>`. */
	id: string;
	caseName: string;
	version: string;
	commit: string;
	through?: string;
	/** Each node's output; `at` its start and `ms` its time, from the run's start, when the sample recorded them. */
	nodes: { node: string; output: unknown; at?: number; ms?: number }[];
	/** The case's recorded input, as the sample was replayed from it. */
	sources: unknown;
	calls: SampleCallRecord[];
	cost: number;
	cache: { read: number; write: number };
	ms: number;
	/** The error the version's own run ended on: a failed sample, its outputs those before it. */
	failed?: string;
	/** The person's words that set this failure aside: recorded, sent again, never counted. */
	aside?: string;
	at: string;
}

interface SampleRow {
	id: string;
	case_name: string;
	version: string;
	commit_sha: string;
	through: string | null;
	nodes: string;
	sources: string;
	cost: number;
	cache_read: number;
	cache_write: number;
	ms: number;
	failed: string | null;
	aside: string | null;
	at: string;
}

interface CallRow {
	node: string;
	label: string | null;
	model: string | null;
	effort: string | null;
	usage: string;
	cost: number | null;
	cache_read: number;
	cache_write: number;
	request: string | null;
	response: string | null;
}

const callOf = (row: CallRow): SampleCallRecord => ({
	node: row.node,
	...(row.label === null ? {} : { label: row.label }),
	...(row.model === null ? {} : { model: row.model }),
	...(row.effort === null ? {} : { effort: row.effort }),
	usage: JSON.parse(row.usage),
	cost: row.cost,
	cache: { read: row.cache_read, write: row.cache_write },
	...(row.request === null ? {} : { request: JSON.parse(row.request) }),
	...(row.response === null ? {} : { response: JSON.parse(row.response) }),
});

/** A sample without its outputs and calls: what a round counts and prices. */
export interface SampleHead {
	id: string;
	caseName: string;
	version: string;
	commit: string;
	through?: string;
	cost: number;
	calls: number;
	isFailed: boolean;
	isAside: boolean;
}

interface HeadRow {
	id: string;
	case_name: string;
	version: string;
	commit_sha: string;
	through: string | null;
	cost: number;
	calls: number;
	is_failed: number;
	is_aside: number;
}

const headOf = (row: HeadRow): SampleHead => ({
	id: row.id,
	caseName: row.case_name,
	version: row.version,
	commit: row.commit_sha,
	...(row.through === null ? {} : { through: row.through }),
	cost: row.cost,
	calls: row.calls,
	isFailed: row.is_failed === 1,
	isAside: row.is_aside === 1,
});

const HEADS = `SELECT id, case_name, version, commit_sha, through, cost,
	failed IS NOT NULL AS is_failed, aside IS NOT NULL AS is_aside,
	(SELECT COUNT(*) FROM sample_calls WHERE sample_id = samples.id) AS calls FROM samples`;

export function sampleReadsOf(database: Database) {
	const callsOf = (id: string): SampleCallRecord[] =>
		database
			.query<CallRow, [string]>(
				"SELECT * FROM sample_calls WHERE sample_id = ? ORDER BY n",
			)
			.all(id)
			.map(callOf);
	const sampleOf = (row: SampleRow): SampleRecord => ({
		id: row.id,
		caseName: row.case_name,
		version: row.version,
		commit: row.commit_sha,
		...(row.through === null ? {} : { through: row.through }),
		nodes: JSON.parse(row.nodes),
		sources: JSON.parse(row.sources),
		calls: callsOf(row.id),
		cost: row.cost,
		cache: { read: row.cache_read, write: row.cache_write },
		ms: row.ms,
		...(row.failed === null ? {} : { failed: row.failed }),
		...(row.aside === null ? {} : { aside: row.aside }),
		at: row.at,
	});
	return {
		samples: {
			get: (id: string): SampleRecord | undefined => {
				const row = database
					.query<SampleRow, [string]>("SELECT * FROM samples WHERE id = ?")
					.get(id);
				return row ? sampleOf(row) : undefined;
			},
			/** Every sample of a case on a version, oldest first. */
			headsOf: (caseName: string, version: string): SampleHead[] =>
				database
					.query<HeadRow, [string, string]>(
						`${HEADS} WHERE case_name = ? AND version = ? ORDER BY at, id`,
					)
					.all(caseName, version)
					.map(headOf),
			/** Whether an experiment holds a sample of the version at that commit. */
			isReplayed: (version: string, commit: string): boolean =>
				database
					.query(
						"SELECT 1 FROM samples WHERE version = ? AND commit_sha = ? AND id LIKE 'exp:%' LIMIT 1",
					)
					.get(version, commit) !== null,
			/** The samples named, those found. */
			headsNamed: (ids: string[]): SampleHead[] =>
				ids.length
					? database
							.query<HeadRow, string[]>(
								`${HEADS} WHERE id IN (${ids.map(() => "?").join(", ")})`,
							)
							.all(...ids)
							.map(headOf)
					: [],
			/** The newest samples whose nodes (a name or an output) hold the text, case ignored: their ids and nodes. */
			holding: (
				text: string,
				most: number,
			): { id: string; nodes: SampleRecord["nodes"] }[] =>
				database
					.query<{ id: string; nodes: string }, [string, number]>(
						"SELECT id, nodes FROM samples WHERE instr(lower(nodes), ?) > 0 ORDER BY at DESC LIMIT ?",
					)
					.all(text.toLowerCase(), most)
					.map((row) => ({ id: row.id, nodes: JSON.parse(row.nodes) })),
			/** Dollars the samples whose ids start with the prefix (`exp:`, `scratch/`) cost, made at or after `since`. */
			spentSince: (prefix: string, since: string): number =>
				database
					.query<{ dollars: number }, [string, string]>(
						"SELECT TOTAL(cost) AS dollars FROM samples WHERE substr(id, 1, length(?1)) = ?1 AND at >= ?2",
					)
					.get(prefix, since)?.dollars ?? 0,
			/** How many samples' ids start with the prefix (`scratch/<case>/<version>/`). */
			countWithPrefix: (prefix: string): number =>
				database
					.query<{ count: number }, [string]>(
						"SELECT COUNT(*) AS count FROM samples WHERE substr(id, 1, length(?1)) = ?1",
					)
					.get(prefix)?.count ?? 0,
		},
	};
}

export function sampleWritesOf(database: Database, now: () => string) {
	const reads = sampleReadsOf(database);
	return {
		samples: {
			...reads.samples,
			/** Samples taken while the version's code changed under them: of no commit, so never counted as its own. */
			markEdited: (ids: string[]) => {
				for (const id of ids)
					database.run(
						"UPDATE samples SET commit_sha = 'edited' WHERE id = ?",
						[id],
					);
			},
			/** Failures set aside on the person's words. */
			setAside: (ids: string[], words: string) => {
				for (const id of ids)
					database.run(
						"UPDATE samples SET aside = ? WHERE id = ? AND failed IS NOT NULL",
						[words, id],
					);
			},
			add: (sample: Omit<SampleRecord, "at">) => {
				database.transaction(() => {
					database.run(
						`INSERT INTO samples (id, case_name, version, commit_sha, through, nodes, sources, cost, cache_read, cache_write, ms, failed, at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						[
							sample.id,
							sample.caseName,
							sample.version,
							sample.commit,
							sample.through ?? null,
							JSON.stringify(sample.nodes),
							JSON.stringify(sample.sources ?? null),
							sample.cost,
							sample.cache.read,
							sample.cache.write,
							sample.ms,
							sample.failed ?? null,
							now(),
						],
					);
					sample.calls.forEach((call, n) => {
						database.run(
							`INSERT INTO sample_calls (sample_id, n, node, label, model, effort, usage, cost, cache_read, cache_write, request, response)
							 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
							[
								sample.id,
								n + 1,
								call.node,
								call.label ?? null,
								call.model ?? null,
								call.effort ?? null,
								JSON.stringify(call.usage ?? null),
								call.cost,
								call.cache.read,
								call.cache.write,
								call.request === undefined
									? null
									: JSON.stringify(call.request),
								call.response === undefined
									? null
									: JSON.stringify(call.response),
							],
						);
					});
				})();
			},
		},
	};
}
