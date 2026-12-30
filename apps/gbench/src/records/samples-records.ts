// The project's samples in the records (node-replay §3 replay): one case replayed on one version, its nodes' outputs and
// every model call it made. What a sample means is `replay/`'s; this is only its rows.
import type { Database } from "bun:sqlite";
import type { StoreView } from "@graph-bench/contracts";
import { keptUntilChangedOf, tablesMarkOf } from "./change-topics";

export interface SampleCallRecord {
	node: string;
	/** The graph's own step it was made under, its subgraph's node or it alone. */
	step: string;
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
	/** `exp:<n>/<case>/<version>/<k>`. */
	id: string;
	caseName: string;
	version: string;
	commit: string;
	through?: string;
	/** Each node's output; `at` its start and `ms` its time, from the run's start, when the sample recorded them. */
	nodes: {
		node: string;
		output: unknown;
		at?: number;
		ms?: number;
		/** On the step it ran on to: whether what that step was given holds words the replayed step wrote. */
		isUsing?: boolean;
		/** A whole graph's final state, named after the graph (store-capture §3); read as what the run changed (T49). */
		isFinalState?: true;
	}[];
	/** The case's recorded input, as the sample was replayed from it. */
	sources: unknown;
	calls: SampleCallRecord[];
	cost: number;
	cache: { read: number; write: number };
	ms: number;
	/** The error the version's own run ended on: a failed sample, its outputs those before it. */
	failed?: string;
	/** A whole graph's sample: its run's store against the case's seed (store-capture §5). */
	store?: StoreView;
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
	store: string | null;
	at: string;
}

interface CallRow {
	node: string;
	step: string;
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
	step: row.step,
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
	/** When it came in, and how long it took (T149). */
	at: string;
	ms: number;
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
	at: string;
	ms: number;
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
	at: row.at,
	ms: row.ms,
});

const HEADS = `SELECT id, case_name, version, commit_sha, through, cost, at, ms,
	failed IS NOT NULL AS is_failed,
	(SELECT COUNT(*) FROM sample_calls WHERE sample_id = samples.id) AS calls FROM samples`;

export function sampleReadsOf(database: Database) {
	const keptOf = keptUntilChangedOf(database);
	// kept while the samples stand, whatever a recording or a judge writes meanwhile
	const kept = <T>(key: string, read: () => T): T =>
		keptOf(key, read, () =>
			tablesMarkOf(database, ["samples", "sample_calls"]),
		);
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
		...(row.store === null ? {} : { store: JSON.parse(row.store) }),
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
			/** The samples named, those found, by their ids' order; each read once until a sample is written, whichever list names it. */
			headsNamed: (ids: string[]): SampleHead[] => {
				const read = kept(
					"sample heads",
					() => new Map<string, SampleHead | undefined>(),
				);
				const named = [...new Set(ids)].sort();
				const unread = named.filter((id) => !read.has(id));
				for (const id of unread) read.set(id, undefined);
				if (unread.length)
					for (const row of database
						.query<HeadRow, string[]>(
							`${HEADS} WHERE id IN (${unread.map(() => "?").join(", ")})`,
						)
						.all(...unread))
						read.set(row.id, headOf(row));
				return named.flatMap((id) => read.get(id) ?? []);
			},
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
			/** The models these samples called, by name. */
			modelsOf: (ids: string[]): string[] =>
				ids.length
					? database
							.query<{ model: string }, string[]>(
								`SELECT DISTINCT model FROM sample_calls WHERE model IS NOT NULL AND sample_id IN (${ids.map(() => "?").join(", ")}) ORDER BY model`,
							)
							.all(...ids)
							.map(({ model }) => model)
					: [],
			/** Calls answered with their counts but kept with no cost (T48): their model was priced after, or not then. */
			unpricedCalls: (): {
				sampleId: string;
				/** When its sample was made. */
				at: string;
				n: number;
				model: string | null;
				usage: unknown;
			}[] =>
				database
					.query<
						{
							sample_id: string;
							at: string;
							n: number;
							model: string | null;
							usage: string;
						},
						[]
					>(
						"SELECT sample_id, (SELECT at FROM samples WHERE id = sample_id) AS at, n, model, usage FROM sample_calls WHERE cost IS NULL AND usage IS NOT NULL AND usage != 'null'",
					)
					.all()
					.map((row) => ({
						sampleId: row.sample_id,
						at: row.at,
						n: row.n,
						model: row.model,
						usage: JSON.parse(row.usage),
					})),
			/** Of those, the dollars of calls answered without counts, priced from an estimate of them (T48). */
			estimatedSince: (since: string): number =>
				database
					.query<{ dollars: number }, [string]>(
						`SELECT TOTAL(c.cost) AS dollars FROM sample_calls c JOIN samples s ON s.id = c.sample_id
						 WHERE s.at >= ? AND c.usage LIKE '%"estimated":true%'`,
					)
					.get(since)?.dollars ?? 0,
			/** How many calls of the samples made at or after `since` never answered (refused by the API, the run cut): not billed (T53). */
			unansweredSince: (since: string): number =>
				database
					.query<{ calls: number }, [string]>(
						`SELECT COUNT(*) AS calls FROM sample_calls c JOIN samples s ON s.id = c.sample_id
						 WHERE s.at >= ? AND (c.usage IS NULL OR c.usage = 'null')`,
					)
					.get(since)?.calls ?? 0,
			/** When each of those was made and its cost, alone: read off their index. */
			dollarsSince: (since: string): { at: string; cost: number }[] =>
				database
					.query<{ at: string; cost: number }, [string]>(
						"SELECT at, cost FROM samples WHERE at >= ?",
					)
					.all(since),
			/** Each of those: its cost, its version and the first experiment that holds it, none for a look at one case. */
			costsSince: (
				since: string,
			): {
				at: string;
				cost: number;
				version: string;
				experiment: number | null;
			}[] =>
				database
					.query<
						{
							at: string;
							cost: number;
							version: string;
							experiment: number | null;
						},
						[string]
					>(
						`SELECT s.at, s.cost, s.version, MIN(e.experiment) AS experiment FROM samples s INDEXED BY samples_spent
						 LEFT JOIN experiment_samples e ON e.sample_id = s.id WHERE s.at >= ? GROUP BY s.id`,
					)
					.all(since),
			/** Dollars the samples made at or after `since` cost. */
			spentSince: (since: string): number =>
				database
					.query<{ dollars: number }, [string]>(
						"SELECT TOTAL(cost) AS dollars FROM samples WHERE at >= ?",
					)
					.get(since)?.dollars ?? 0,
			/** Dollars those made before it cost. */
			spentBefore: (at: string): number =>
				database
					.query<{ dollars: number }, [string]>(
						"SELECT TOTAL(cost) AS dollars FROM samples WHERE at < ?",
					)
					.get(at)?.dollars ?? 0,
		},
	};
}

export function sampleWritesOf(database: Database, now: () => string) {
	const reads = sampleReadsOf(database);
	return {
		samples: {
			...reads.samples,
			/** A call's cost found after it was kept: on it and on its sample's whole, at once (T48). */
			reprice: (id: string, call: number, cost: number): void => {
				database.transaction(() => {
					const { changes } = database.run(
						"UPDATE sample_calls SET cost = ? WHERE sample_id = ? AND n = ? AND cost IS NULL",
						[cost, id, call],
					);
					if (changes)
						database.run("UPDATE samples SET cost = cost + ? WHERE id = ?", [
							cost,
							id,
						]);
				})();
			},
			add: (sample: Omit<SampleRecord, "at">) => {
				database.transaction(() => {
					database.run(
						`INSERT INTO samples (id, case_name, version, commit_sha, through, nodes, sources, cost, cache_read, cache_write, ms, failed, store, at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
							sample.store ? JSON.stringify(sample.store) : null,
							now(),
						],
					);
					sample.calls.forEach((call, n) => {
						database.run(
							`INSERT INTO sample_calls (sample_id, n, node, step, label, model, effort, usage, cost, cache_read, cache_write, request, response)
							 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
							[
								sample.id,
								n + 1,
								call.node,
								call.step,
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
