// A project's call labs in the records (call-labs#D13, §3): labs, their variants, their tries, the agent's reads.
// JSON kept as text, read back whole. What a lab does is `lab/`'s; this is only its rows.
import type { Database } from "bun:sqlite";
import {
	type LabFileChange,
	type LabSource,
	type MatchVerdict,
	ONE_WORD_TOKENS,
	type TryKind,
	type TryStatus,
} from "@graph-bench/contracts";
import { blocksOf } from "./blocks";

/** A sent request's settings as stored: `thinking` and `format` as their JSON. */
export interface SentSettings {
	model?: string;
	effort?: string;
	thinking?: string;
	maxTokens?: number;
	temperature?: number;
	format?: string;
}

export interface LabRecord {
	name: string;
	source: LabSource;
	/** The lab's folder on disk. */
	folder: string;
	created: string;
	budget?: number;
	spent: number;
	error?: string;
	/** Its tags (lab-tags#1256), first added first; empty when none. */
	tags: string[];
}

export interface VariantRecord {
	name: string;
	lab: string;
	parent?: string;
	/** The hash of the lab's files this variant was made from. */
	snapshot: string;
	why?: string;
	changes: LabFileChange[];
	match?: MatchVerdict;
	/** The try whose usage gave the match verdict, `v:<variant>/t:<n>`. */
	matchBy?: string;
	created: string;
}

export interface TryRecord {
	variant: string;
	round: number;
	n: number;
	kind: TryKind;
	question?: string;
	/** Epoch ms. */
	sentMs?: number;
	firstContentMs?: number;
	endedMs?: number;
	status: TryStatus;
	response?: unknown;
	usage?: unknown;
	/** Dollars, absent when not priced, and while it is being sent. */
	cost?: number;
	/** The cost is an estimate: the try failed in a way that was probably billed. */
	estimated?: true;
	error?: string;
	/** The hash of the body sent. */
	bodyHash?: string;
	/** The experiment it was sent under, `n` of `exp:<n>` (experiments#D12, #D13). */
	experiment?: number;
}

export interface ReadRecord {
	variant: string;
	paths: string[];
	at: string;
}

/** The `why` a re-import writes by itself: where the variant came from, never an idea (ideas-and-judge#1265). */
export const importedWhy = (file: string): string => `imported ${file}`;
export const isImportedWhy = (why: string): boolean =>
	/^imported (stdin|.+\.[a-z]\w*)$/i.test(why);

type LabChange = Partial<Pick<LabRecord, "budget" | "spent" | "error">>;
type VariantChange = Partial<Pick<VariantRecord, "match" | "matchBy" | "why">>;
type TryChange = Partial<
	Pick<
		TryRecord,
		| "sentMs"
		| "firstContentMs"
		| "endedMs"
		| "status"
		| "response"
		| "usage"
		| "cost"
		| "estimated"
		| "error"
		| "bodyHash"
	>
>;
type TryRef = Pick<TryRecord, "variant" | "round" | "n">;

type Stored = string | number | null;
type Row = Record<string, Stored>;

const asJson = (value: unknown): string | null =>
	value === undefined ? null : JSON.stringify(value);
const fromJson = <T>(text: Stored | undefined): T | undefined =>
	text === null || text === undefined
		? undefined
		: (JSON.parse(text as string) as T);
const orUndefined = <T>(value: T | null): T | undefined =>
	value === null ? undefined : value;

const labOf = (row: Row): LabRecord => ({
	name: row.name as string,
	source: fromJson<LabSource>(row.source) as LabSource,
	folder: row.folder as string,
	created: row.created as string,
	budget: orUndefined(row.budget as number | null),
	spent: row.spent as number,
	error: orUndefined(row.error as string | null),
	tags: fromJson<string[]>(row.tags) ?? [],
});

const variantOf = (row: Row): VariantRecord => ({
	name: row.name as string,
	lab: row.lab as string,
	parent: orUndefined(row.parent as string | null),
	snapshot: row.snapshot as string,
	why: orUndefined(row.why as string | null),
	changes: fromJson<LabFileChange[]>(row.changes) ?? [],
	match: fromJson<MatchVerdict>(row.match),
	matchBy: orUndefined(row.match_by as string | null),
	created: row.created as string,
});

const readOf = (row: Row): ReadRecord => ({
	variant: row.variant as string,
	paths: fromJson<string[]>(row.paths) ?? [],
	at: row.at as string,
});

const tryOf = (row: Row): TryRecord => ({
	variant: row.variant as string,
	round: row.round as number,
	n: row.n as number,
	kind: row.kind as TryKind,
	question: orUndefined(row.question as string | null),
	sentMs: orUndefined(row.sent_ms as number | null),
	firstContentMs: orUndefined(row.first_content_ms as number | null),
	endedMs: orUndefined(row.ended_ms as number | null),
	status: row.status as TryStatus,
	response: fromJson(row.response),
	usage: fromJson(row.usage),
	// an estimate until it ends: in no sum of costs (the budget counts what is in flight apart)
	cost:
		row.status === "sending"
			? undefined
			: orUndefined(row.cost as number | null),
	...(row.cost_estimated && row.status !== "sending"
		? { estimated: true }
		: {}),
	error: orUndefined(row.error as string | null),
	bodyHash: orUndefined(row.body_hash as string | null),
	experiment: orUndefined(row.experiment as number | null),
});

const tryColumns: Record<keyof TryChange, string> = {
	sentMs: "sent_ms",
	firstContentMs: "first_content_ms",
	endedMs: "ended_ms",
	status: "status",
	response: "response",
	usage: "usage",
	cost: "cost",
	estimated: "cost_estimated",
	error: "error",
	bodyHash: "body_hash",
};
const tryJsonFields = new Set<keyof TryChange>(["response", "usage"]);

/** `SET a = ?, b = ?` and its values, for the given fields only. */
function changeOf<Change extends object>(
	change: Change,
	columns: Record<keyof Change, string>,
	jsonFields: Set<keyof Change>,
): { set: string; values: Stored[] } | null {
	const fields = (Object.keys(change) as (keyof Change)[]).filter(
		(field) => field in columns,
	);
	if (fields.length === 0) return null;
	return {
		set: fields.map((field) => `${columns[field]} = ?`).join(", "),
		values: fields.map((field) =>
			jsonFields.has(field)
				? asJson(change[field])
				: ((change[field] as Stored | undefined) ?? null),
		),
	};
}

export function labReadsOf(database: Database) {
	return {
		labs: {
			get: (name: string): LabRecord | undefined => {
				const row = database
					.query<Row, [string]>("SELECT * FROM labs WHERE name = ?")
					.get(name);
				return row ? labOf(row) : undefined;
			},
			/** Newest first. */
			list: (): LabRecord[] =>
				database
					.query<Row, []>(
						"SELECT * FROM labs ORDER BY created DESC, rowid DESC",
					)
					.all()
					.map(labOf),
			/** The labs holding a tag, oldest first (lab-tags#1256). */
			tagged: (tag: string): LabRecord[] =>
				database
					.query<Row, []>("SELECT * FROM labs ORDER BY created, rowid")
					.all()
					.map(labOf)
					.filter((lab) => lab.tags.includes(tag)),
		},
		variants: {
			get: (name: string): VariantRecord | undefined => {
				const row = database
					.query<Row, [string]>("SELECT * FROM variants WHERE name = ?")
					.get(name);
				return row ? variantOf(row) : undefined;
			},
			/** The settings its sent request carries, read without its blocks; undefined when no request is kept. */
			settingsOf: (name: string): SentSettings | undefined => {
				const row = database
					.query<Record<keyof SentSettings, string | number | null>, [string]>(
						`SELECT json_extract(request, '$.model') AS model, json_extract(request, '$.output_config.effort') AS effort,
						json_extract(request, '$.thinking') AS thinking, json_extract(request, '$.max_tokens') AS maxTokens,
						json_extract(request, '$.temperature') AS temperature, json_extract(request, '$.output_config.format') AS format
						FROM variants WHERE name = ? AND request IS NOT NULL`,
					)
					.get(name);
				return row
					? (Object.fromEntries(
							Object.entries(row).map(([key, value]) => [
								key,
								value ?? undefined,
							]),
						) as SentSettings)
					: undefined;
			},
			/** Every name a lab or a variant holds: a new one must be none of them. */
			takenNames: (): string[] =>
				database
					.query<{ name: string }, []>(
						"SELECT name FROM labs UNION SELECT name FROM variants",
					)
					.all()
					.map((row) => row.name),
			/** The variants made from one, in any lab, the newest lab's first. */
			childrenOf: (parent: string): string[] =>
				database
					.query<{ name: string }, [string]>(
						`SELECT v.name FROM variants v JOIN labs l ON l.name = v.lab WHERE v.parent = ?
						ORDER BY l.created DESC, l.rowid DESC, v.created, v.rowid`,
					)
					.all(parent)
					.map((row) => row.name),
			/** Oldest first. */
			ofLab: (lab: string): VariantRecord[] =>
				database
					.query<Row, [string]>(
						"SELECT * FROM variants WHERE lab = ? ORDER BY created, rowid",
					)
					.all(lab)
					.map(variantOf),
		},
		tries: {
			/** Every try there is, an ask aside, by its variant and number alone. */
			names: (): { variant: string; n: number }[] =>
				database
					.query<{ variant: string; n: number }, []>(
						"SELECT variant, n FROM tries WHERE kind = 'try'",
					)
					.all(),
			/** Round by round, try by try. */
			ofVariant: (variant: string): TryRecord[] =>
				database
					.query<Row, [string]>(
						"SELECT * FROM tries WHERE variant = ? ORDER BY round, n",
					)
					.all(variant)
					.map(tryOf),
			/** Variants' tries with when each was sent, in that order; no reply. */
			sentOf: (
				variants: string[],
			): { variant: string; n: number; sentMs: number }[] =>
				database
					.query<{ variant: string; n: number; sentMs: number }, [string]>(
						"SELECT variant, n, sent_ms AS sentMs FROM tries WHERE kind = 'try' AND variant IN (SELECT value FROM json_each(?)) ORDER BY sent_ms, variant, n",
					)
					.all(JSON.stringify(variants)),
			/** The variant's answered tries, in all its rounds, and when the newest answer came (epoch ms). */
			answeredOf: (
				variant: string,
			): {
				count: number;
				newestMs?: number;
				dollars: number;
				/** Those no price covered. */
				unpriced: number;
			} => {
				const row = database
					.query<
						{
							count: number;
							newest: number | null;
							dollars: number | null;
							unpriced: number | null;
						},
						[string]
					>(
						"SELECT COUNT(*) AS count, MAX(ended_ms) AS newest, SUM(cost) AS dollars, SUM(cost IS NULL) AS unpriced FROM tries WHERE variant = ? AND kind = 'try' AND status = 'answered'",
					)
					.get(variant);
				return {
					count: row?.count ?? 0,
					dollars: row?.dollars ?? 0,
					unpriced: row?.unpriced ?? 0,
					...(row?.newest ? { newestMs: row.newest } : {}),
				};
			},
			/** Answers no price covered when they came: the model each was sent to, and what the API said it used. */
			unpriced: (): (TryRef & {
				lab: string;
				model: string | null;
				speed: string | null;
				usage: unknown;
			})[] =>
				database
					.query<
						TryRef & Record<"lab" | "model" | "speed" | "usage", string>,
						[]
					>(
						`SELECT t.variant, t.round, t.n, t.usage, v.lab, json_extract(v.request, '$.model') AS model, json_extract(v.request, '$.speed') AS speed
						FROM tries t JOIN variants v ON v.name = t.variant WHERE t.status = 'answered' AND t.cost IS NULL AND t.usage IS NOT NULL`,
					)
					.all()
					.map((row) => ({ ...row, usage: JSON.parse(row.usage) as unknown })),
			/** The tries of the variant's last round that a stopped instance cut. */
			cutInLastRoundOf: (variant: string): number =>
				database
					.query<{ cut: number }, [string]>(
						"SELECT COUNT(*) AS cut FROM tries WHERE variant = ?1 AND error LIKE 'cut: %' AND round = (SELECT MAX(round) FROM tries WHERE variant = ?1)",
					)
					.get(variant)?.cut ?? 0,
			/** The variant's last round, 0 when none. */
			lastRoundOf: (variant: string): number =>
				database
					.query<{ round: number | null }, [string]>(
						"SELECT MAX(round) AS round FROM tries WHERE variant = ?",
					)
					.get(variant)?.round ?? 0,
			/** The variant's last try number across its rounds, 0 when none: a round's tries count on from it (call-labs#D15). */
			lastTryNumberOf: (variant: string): number =>
				database
					.query<{ n: number | null }, [string]>(
						"SELECT MAX(n) AS n FROM tries WHERE variant = ? AND kind = 'try'",
					)
					.get(variant)?.n ?? 0,
			/** Every try sent under an experiment, or those of some variants, round by round (experiments#D13); a response only when it is one word's. */
			ofExperiment: (
				experiment: number,
				variants?: ReadonlySet<string>,
			): TryRecord[] =>
				database
					.query<Row, (number | string)[]>(
						`SELECT variant, round, n, kind, sent_ms, status, usage, cost, cost_estimated, experiment,
							CASE WHEN json_extract(usage, '$.output_tokens') <= ${ONE_WORD_TOKENS} THEN response END AS response
							FROM ${
								// the +: by their variant's key, never every try of the experiment by its index
								variants
									? "json_each(?2) AS named CROSS JOIN tries ON variant = named.value WHERE +experiment = ?1"
									: "tries WHERE experiment = ?1"
							} ORDER BY tries.rowid`,
					)
					.all(experiment, ...(variants ? [JSON.stringify([...variants])] : []))
					.map(tryOf),
			/** The experiment the variant's last try under one was sent under. */
			experimentOf: (variant: string): number | undefined =>
				database
					.query<{ experiment: number }, [string]>(
						"SELECT experiment FROM tries WHERE variant = ? AND experiment IS NOT NULL ORDER BY round DESC, n DESC LIMIT 1",
					)
					.get(variant)?.experiment,
			/** The experiment's answered tries' responses, for a search of them. */
			repliesOf: (
				experiment: number,
			): { variant: string; response: unknown }[] =>
				database
					.query<Row, [number]>(
						"SELECT variant, response FROM tries WHERE experiment = ? AND kind = 'try' AND response IS NOT NULL",
					)
					.all(experiment)
					.map((row) => ({
						variant: row.variant as string,
						response: fromJson(row.response),
					})),
		},
		reads: {
			/** Oldest first. */
			ofVariant: (variant: string): ReadRecord[] =>
				database
					.query<Row, [string]>(
						"SELECT * FROM reads WHERE variant = ? ORDER BY seq",
					)
					.all(variant)
					.map(readOf),
			/** Of every variant sent under the experiment, oldest first. */
			ofExperiment: (experiment: number): ReadRecord[] =>
				database
					.query<Row, [number]>(
						"SELECT * FROM reads WHERE variant IN (SELECT variant FROM tries WHERE experiment = ?) ORDER BY seq",
					)
					.all(experiment)
					.map(readOf),
		},
	};
}

export function labWritesOf(database: Database, now: () => string) {
	const reads = labReadsOf(database);
	const blocks = blocksOf(database);
	return {
		labs: {
			...reads.labs,
			create: (lab: Omit<LabRecord, "created" | "spent" | "tags">) => {
				database.run(
					"INSERT INTO labs (name, source, folder, created, budget, spent, error) VALUES (?, ?, ?, ?, ?, 0, ?)",
					[
						lab.name,
						asJson(lab.source),
						lab.folder,
						now(),
						lab.budget ?? null,
						lab.error ?? null,
					],
				);
			},
			update: (name: string, change: LabChange) => {
				const update = changeOf(
					change,
					{ budget: "budget", spent: "spent", error: "error" },
					new Set(),
				);
				if (update)
					database.run(`UPDATE labs SET ${update.set} WHERE name = ?`, [
						...update.values,
						name,
					]);
			},
			/** Adds tags to a lab, keeping those it holds in their order. */
			/** `--case`: kept in its source, which 0.1.12 passes on. */
			setCase: (name: string, of: string) => {
				database.run(
					"UPDATE labs SET source = json_set(source, '$.case', ?) WHERE name = ?",
					[of, name],
				);
			},
			addTags: (name: string, tags: string[]) => {
				const held = reads.labs.get(name)?.tags ?? [];
				const union = [...new Set([...held, ...tags])];
				if (union.length !== held.length)
					database.run("UPDATE labs SET tags = ? WHERE name = ?", [
						asJson(union),
						name,
					]);
			},
		},
		variants: {
			...reads.variants,
			/** `request`, the body it sends, is kept as a frame over the blocks its recorded call shares (recording-storage#1241). */
			add: (
				variant: Omit<VariantRecord, "created"> & { request?: unknown },
			) => {
				database.run(
					"INSERT INTO variants (name, lab, parent, snapshot, why, changes, match, match_by, created, request) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
					[
						variant.name,
						variant.lab,
						variant.parent ?? null,
						variant.snapshot,
						variant.why ?? null,
						asJson(variant.changes),
						asJson(variant.match),
						variant.matchBy ?? null,
						now(),
						blocks.store(variant.request),
					],
				);
			},
			update: (name: string, change: VariantChange) => {
				const update = changeOf(
					change,
					{ match: "match", matchBy: "match_by", why: "why" },
					new Set(["match"]),
				);
				if (update)
					database.run(`UPDATE variants SET ${update.set} WHERE name = ?`, [
						...update.values,
						name,
					]);
			},
		},
		tries: {
			...reads.tries,
			add: (row: TryRecord) => {
				database.run(
					`INSERT INTO tries (variant, round, n, kind, question, sent_ms, first_content_ms, ended_ms,
						status, response, usage, cost, error, body_hash, experiment, cost_estimated)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
					[
						row.variant,
						row.round,
						row.n,
						row.kind,
						row.question ?? null,
						row.sentMs ?? null,
						row.firstContentMs ?? null,
						row.endedMs ?? null,
						row.status,
						asJson(row.response),
						asJson(row.usage),
						row.cost ?? null,
						row.error ?? null,
						row.bodyHash ?? null,
						row.experiment ?? null,
						row.estimated ? 1 : null,
					],
				);
			},
			/** The tries an ended instance left unanswered: failed, so nothing waits for them. */
			cutSending: (): void => {
				// each was probably billed: its estimate goes to its lab's spent, as a dropped one's does
				database.transaction(() => {
					database.run(
						`UPDATE labs SET spent = spent + cut.cost FROM (SELECT v.lab, TOTAL(t.cost) AS cost
							FROM tries t JOIN variants v ON v.name = t.variant WHERE t.status = 'sending' GROUP BY v.lab) AS cut
							WHERE labs.name = cut.lab`,
					);
					database.run(
						"UPDATE tries SET status = 'failed', error = 'cut: the bench stopped before its answer' WHERE status = 'sending'",
					);
				})();
			},
			update: (ref: TryRef, change: TryChange) => {
				const update = changeOf(change, tryColumns, tryJsonFields);
				if (update)
					database.run(
						`UPDATE tries SET ${update.set} WHERE variant = ? AND round = ? AND n = ?`,
						[...update.values, ref.variant, ref.round, ref.n],
					);
			},
		},
		reads: {
			...reads.reads,
			add: (variant: string, paths: string[]) => {
				database.run(
					"INSERT INTO reads (variant, paths, at) VALUES (?, ?, ?)",
					[variant, asJson(paths), now()],
				);
			},
		},
	};
}
