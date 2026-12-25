// graph-bench's replay store, part of the Node hook's store capture (store-capture.mjs installs it): a replay's private
// store seeded from GBENCH_STORE_SEEDS, the seed's placeholders filled for the replay, and which of its reads the seed
// does not cover (store-capture §5, T82, T94).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const STORE_SEEDS = process.env.GBENCH_STORE_SEEDS;
/** LangGraph's InMemoryStore extended, once its module loads in this process. */
let ReplayStore;
/** Each replay running: its private store and what its seed covers. */
const privateStores = new Map();

export const namespaceKey = (namespace) => JSON.stringify(namespace);
export const isUnder = (namespace, prefix) =>
	prefix.length <= namespace.length &&
	prefix.every((part, i) => namespace[i] === part);
export const itemAddress = (namespace, key) => JSON.stringify([namespace, key]);

/** LangGraph's InMemoryStore has loaded: replays can have their store. */
export function replayStoreLoaded(InMemory) {
	ReplayStore ??= replayStoreOf(InMemory);
}

/** A replay's root ended: a resend under its id starts from the seed again, never from this attempt's writes. */
export function privateStoreDropped(replay) {
	privateStores.delete(replay);
}

/** On replay, whether a read is one the seed does not cover. */
export const isMiss = (seed, op, args) => Boolean(MISSES[op]?.(seed, args));

/**
 * graph-bench's replay store, on LangGraph's InMemoryStore: seeded items keep their own created_at and updated_at, a
 * search answers newest updated first (as the Postgres store does), a put's TTL is kept and expires on the replay's
 * clock (LangGraph JS's InMemoryStore ignores TTL; this one accepts it, never refuses it).
 */
function replayStoreOf(InMemory) {
	const expired = (item) =>
		item.expiresAt !== undefined && item.expiresAt <= Date.now();
	return class GbenchReplayStore extends InMemory {
		seeded(items) {
			for (const item of items) {
				const namespaceKey = item.namespace.join(":");
				if (!this.data.has(namespaceKey))
					this.data.set(namespaceKey, new Map());
				this.data.get(namespaceKey).set(item.key, {
					namespace: item.namespace,
					key: item.key,
					value: item.value,
					createdAt: new Date(item.created_at ?? Date.now()),
					updatedAt: new Date(item.updated_at ?? item.created_at ?? Date.now()),
				});
			}
			return this;
		}
		getOperation(op) {
			const item = super.getOperation(op);
			return item && !expired(item) ? item : null;
		}
		// the whole match, sorted, before batch() pages it: InMemoryStore stops at offset + limit in insertion order
		filterItems(op) {
			return super
				.filterItems({ ...op, offset: 0, limit: -1 })
				.filter((item) => !expired(item))
				.sort((a, b) => b.updatedAt - a.updatedAt);
		}
		putOperation(op) {
			super.putOperation(op);
			const ttl = op.options?.ttl ?? op.ttl;
			const item = this.data.get(op.namespace.join(":"))?.get(op.key);
			if (item && ttl) item.expiresAt = Date.now() + ttl * 60_000;
		}
	};
}

/** A seed's namespaces with their placeholders filled for this invocation (`{configurable.thread_id}`, T82), one that
 * names a value it lacks kept as it is. Twin of `seedResolved` in apps/gbench/src/capture/seed-placeholders.ts. */
function seedOnInvocation(seed, invocation) {
	const to = (namespace) =>
		seedNamespaceOf(namespace, invocation).namespace ?? namespace;
	// a key that is the run's own id (`get(["conversations"], thread_id)`) is named by its placeholder too
	const toKey = (key) => to([key])[0];
	return {
		namespaces: (seed.namespaces ?? []).map(to),
		subtrees: (seed.subtrees ?? []).map(to),
		absent: (seed.absent ?? []).map((read) => ({
			...read,
			namespace: to(read.namespace),
			key: toKey(read.key),
		})),
		items: (seed.items ?? []).map((item) => ({
			...item,
			namespace: to(item.namespace),
			key: toKey(item.key),
		})),
	};
}

/** A replay's private store, seeded from its seed file as this invocation reads it, and what the seed covers: a read
 * outside it is a miss. */
export function privateStoreOf(replay, invocation) {
	if (privateStores.has(replay)) return privateStores.get(replay);
	if (!ReplayStore)
		throw new Error(
			"gbench: a replay's private store needs LangGraph's InMemoryStore, not loaded in this process",
		);
	// the id URI-encoded: a sample id (`exp:3/r4/v2/1`) holds characters no file name may
	const file =
		STORE_SEEDS && join(STORE_SEEDS, `${encodeURIComponent(replay)}.json`);
	const seed = seedOnInvocation(
		file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {},
		invocation,
	);
	const seeded = {
		store: new ReplayStore().seeded(seed.items),
		namespaces: new Set(seed.namespaces.map(namespaceKey)),
		subtrees: seed.subtrees,
		absent: new Set(
			seed.absent.map((read) => itemAddress(read.namespace, read.key)),
		),
		held: new Set(
			seed.items.map((item) => itemAddress(item.namespace, item.key)),
		),
	};
	privateStores.set(replay, seeded);
	return seeded;
}

/** On replay, a read the seed does not cover: a get outside its namespaces, items and absent reads, a search outside a
 * subtree taken whole, or any semantic search. */
const MISSES = {
	get: (seed, [namespace, key]) =>
		!seed.namespaces.has(namespaceKey(namespace)) &&
		!seed.subtrees.some((prefix) => isUnder(namespace, prefix)) &&
		!seed.held.has(itemAddress(namespace, key)) &&
		!seed.absent.has(itemAddress(namespace, key)),
	search: (seed, [prefix, options = {}]) =>
		Boolean(options.query) ||
		!seed.subtrees.some((subtree) => isUnder(prefix, subtree)),
};

/**
 * A `store.seed` declaration's namespace for one invocation, `{<path>}` a dotted path into its input (`{items.0.id}`),
 * `{configurable.<key>}` into its config; else the first path that resolves to nothing, its default seed taken (T76).
 * Twin of apps/gbench/src/capture/seed-placeholders.ts, both tested on the same cases.
 */
export function seedNamespaceOf(declared, { input, configurable }) {
	let missing;
	const namespace = declared.map((part) =>
		part.replace(/\{([^{}]+)\}/g, (_, path) => {
			const keys = path.split(".");
			const isConfig = keys[0] === "configurable";
			const value = (isConfig ? keys.slice(1) : keys).reduce(
				(at, key) => at?.[key],
				isConfig ? configurable : input,
			);
			if (["string", "number", "boolean"].includes(typeof value))
				return String(value);
			missing ??= path;
			return "";
		}),
	);
	return missing === undefined ? { namespace } : { missing };
}

/** A miss's namespace or key holding the run's own thread or run id: what the seed would name by its placeholder (T82). */
export function keyedByOf([namespace, itemKey], configurable) {
	const key = ["thread_id", "run_id"].find(
		(id) =>
			configurable?.[id] &&
			(namespace.includes(configurable[id]) || itemKey === configurable[id]),
	);
	return key ? { keyedBy: `configurable.${key}` } : {};
}
