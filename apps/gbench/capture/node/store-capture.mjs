// graph-bench store capture, part of the Node capture hook (capture.mjs installs it): each invocation of a served graph,
// the store calls its nodes make, the store's content at first touch and the reads that leave the process, as lines of
// FORMAT.md's "Store capture lines"; and a replay (metadata.gbench_replay) on graph-bench's replay store, seeded from
// GBENCH_STORE_SEEDS (store-capture §3-§5, §7). LangGraph's own classes are patched as their modules load: Pregel's
// stream for the invocations, the batched store every node is handed for its store calls, and the in-memory store's
// class, extended for the replays. Importing this file does nothing; installStoreCapture does it all.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import diagnosticsChannel from "node:diagnostics_channel";
import { existsSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { dirname, join, resolve } from "node:path";

/** What the capture hook lends: its folder, its line writers, the Record switch, the running node's config. */
let io;
const writeLine = (line) => io.writeLine(line);
const writeStatus = (phase, fields) => io.writeStatus(phase, fields);

const STORE_SEEDS = process.env.GBENCH_STORE_SEEDS;
const SNAPSHOT_PAGE = 1000;
const LARGE_NAMESPACE_ITEMS = 2000;
/** A declared prefix's walk stops here (T94): a seed scoped to one person or thread is far smaller; past it the
 * prefix holds shared data the node never asked for, and the walk would scan it inside the node's call. */
const SEED_WALK_CAP = 2000;
/** The ids a namespace carries no value of: dropped from a recorded `configurable` without a word. */
const RUN_IDS = new Set(
	"thread_id checkpoint_id checkpoint_ns checkpoint_map run_id assistant_id graph_id".split(
		" ",
	),
);
/** What the server puts in `configurable` and a capture file must never keep (T94 #3), as headers are redacted: its
 * auth objects (`langgraph_auth_user`, …) and the request headers it forwards (`x-*`, `authorization`, cookies). */
const SERVER_SECRETS = /^(langgraph_|x-|authorization$|cookie$|set-cookie$)/i;

/** hook.json: the served graph ids, the seed declarations, the dataVersion; none: no invocation is an entry. */
function hookSettings() {
	try {
		return JSON.parse(readFileSync(join(io.captureDir, "hook.json"), "utf8"));
	} catch {
		return undefined;
	}
}

/** The nearest folder from `from` up to the repository's root holding `file`: the bench's `nearestHolding` twin. */
function nearestHolding(from, file) {
	for (let folder = resolve(from); ; folder = dirname(folder)) {
		if (existsSync(join(folder, file))) return folder;
		if (existsSync(join(folder, ".git")) || dirname(folder) === folder)
			return undefined;
	}
}

/**
 * The dataVersion of the checkout `folder` is in (T97b): its gbench.json's, found as the bench's `configFolderOf` finds
 * it (from langgraph.json's folder, else this one, up to the repository's root); undefined when none is found.
 */
export function checkoutDataVersionOf(folder) {
	const config = nearestHolding(
		nearestHolding(folder, "langgraph.json") ?? folder,
		"gbench.json",
	);
	try {
		return config
			? JSON.parse(readFileSync(join(config, "gbench.json"), "utf8"))
					.dataVersion
			: undefined;
	} catch {
		return undefined;
	}
}

/** This process's checkout's dataVersion, read once at load: each invoke line is stamped with it (T97b). A version's
 * server (`GBENCH_STORE_SEEDS` set) keeps hook.json's, the bench's choice for it (T69). */
let ownDataVersion;

/** Whether the hook keeps nothing for want of hook.json: said once when it starts, and once when it ends. */
let isIdle = false;
function idleSaid(settings) {
	if (!settings === isIdle) return;
	isIdle = !settings;
	const file = join(io.captureDir, "hook.json");
	writeStatus(
		isIdle ? "store_idle" : "store_ready",
		isIdle
			? {
					reason: existsSync(file)
						? `${file} does not parse`
						: `no hook.json in ${io.captureDir}`,
				}
			: {},
	);
}

/** Each root call kept: its settings, input and configurable, replay id, store-call counter and the namespaces already taken. */
const rootCalls = new Map();
/** Each entry running: its root and the graph_id its invoke named, for a nested one to compare. */
const entries = new Map();
const itemsWritten = new Set();
const unservedTold = new Set();
let ReplayStore;
const privateStores = new Map();

const rootOfEntry = (entry) => rootCalls.get(entries.get(entry)?.root);

const namespaceKey = (namespace) => JSON.stringify(namespace);
const isUnder = (namespace, prefix) =>
	prefix.length <= namespace.length &&
	prefix.every((part, i) => namespace[i] === part);
const itemOf = (item) =>
	item ? { namespace: item.namespace, key: item.key, value: item.value } : null;
const isoOf = (at) => (at instanceof Date ? at.toISOString() : at);
const itemAddress = (namespace, key) => JSON.stringify([namespace, key]);

/** A value as data: what JSON keeps; a function or a class instance without toJSON is dropped, its path told. */
function dataOf(value, path, dropped, seen = new WeakSet()) {
	if (value === null || ["string", "number", "boolean"].includes(typeof value))
		return value;
	if (typeof value !== "object" || seen.has(value)) {
		if (value !== undefined) dropped.push(path);
		return undefined;
	}
	seen.add(value);
	if (Array.isArray(value))
		return value.map((each, i) => dataOf(each, `${path}[${i}]`, dropped, seen));
	const prototype = Object.getPrototypeOf(value);
	if (prototype !== Object.prototype && prototype !== null) {
		if (typeof value.toJSON === "function") return value;
		dropped.push(path);
		return undefined;
	}
	return Object.fromEntries(
		Object.entries(value).map(([key, each]) => [
			key,
			dataOf(each, `${path}.${key}`, dropped, seen),
		]),
	);
}

/** A recorded configurable: run ids, internals (`__pregel_*`, `__gbench_*`) and what the server forwards of the request
 * (auth, headers) removed, the rest as data. */
function configurableOf(configurable, dropped) {
	const kept = Object.entries(configurable ?? {}).filter(
		([key]) =>
			!RUN_IDS.has(key) && !key.startsWith("__") && !SERVER_SECRETS.test(key),
	);
	return dataOf(Object.fromEntries(kept), "configurable", dropped);
}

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
 * names a value it lacks kept as it is. Twin of `seedResolved` in apps/gbench/src/cases/seed-placeholders.ts. */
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
function privateStoreOf(replay, invocation) {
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

/** The graph an invoke names: its own metadata.graph_id when it differs from its parent's, else its compiled name. */
function graphNameOf(graph, options, parent) {
	const named = options?.metadata?.graph_id ?? graph.config?.metadata?.graph_id;
	return named && named !== parent?.named ? named : graph.name;
}

/** An invocation of a served graph, kept: its entry and the options it runs with; else undefined, run as it is. */
async function entryBegun(graph, input, options) {
	const outer = io.nodeConfig();
	// the running node's, else the config it passed on; a marker of no live entry (a replayed configurable) is ignored
	const parentEntry = [
		outer?.configurable?.__gbench_entry,
		options?.configurable?.__gbench_entry,
	].find((entry) => entries.has(entry));
	const parent = entries.get(parentEntry);
	const root = rootCalls.get(parent?.root);
	const replay = parent ? root?.replay : options?.metadata?.gbench_replay;
	if (!parent && !replay && !io.recording()) return undefined;
	const settings = root?.settings ?? hookSettings();
	idleSaid(settings);
	const name = graphNameOf(graph, options, parent);
	// a replay with no private store would run on the server's own store: it fails instead (T94 #4)
	if (replay && !parent && !settings?.servedGraphs?.includes(name))
		throw new Error(
			`gbench: replay ${replay} refused, it would run on the real store: ${settings ? `${name} is not a served graph in hook.json` : `no readable hook.json in ${io.captureDir}`}`,
		);
	if (!settings) return undefined;
	if (!settings.servedGraphs?.includes(name)) {
		if (!unservedTold.has(name)) {
			unservedTold.add(name);
			writeStatus("unserved_graph", { graph: name });
		}
		return undefined;
	}
	const entry = randomUUID();
	const rootId = parent ? parent.root : entry;
	entries.set(entry, {
		root: rootId,
		named: options?.metadata?.graph_id ?? parent?.named,
	});
	if (!parent)
		rootCalls.set(entry, {
			settings,
			input,
			configurable: options?.configurable,
			replay,
			seq: 0,
			taken: new Set(),
			subtrees: [],
			cutPrefixes: new Set(),
			known: new Map(),
		});
	const dropped = [];
	const metadata = { ...outer?.metadata, ...options?.metadata };
	writeLine({
		type: "invoke",
		entry,
		root_run_id: rootId,
		// a nested entry's seed takes the root's writes up to this seq (T97 #3): a same-millisecond put is not lost
		...(parent ? { parentEntry, seq: rootCalls.get(rootId)?.seq ?? 0 } : {}),
		// a server run's root invoke has its id in configurable alone; metadata takes it only further down
		run_id: metadata.run_id ?? options?.configurable?.run_id,
		thread: options?.configurable?.thread_id ?? outer?.configurable?.thread_id,
		graph: name,
		input: dataOf(input, "input", dropped),
		configurable: configurableOf(options?.configurable, dropped),
		...(dropped.length ? { dropped } : {}),
		replay,
		// its own checkout's, hook.json's (the instance's checkout) only when it has none found (T97b)
		dataVersion: ownDataVersion ?? settings.dataVersion,
		// a root's end is said by its `root_ended` line (T67b)
		...(parent ? {} : { endSaid: true }),
		...(!parent && settings.seed?.length
			? {
					seedResolved: settings.seed.map((declared) => ({
						declared,
						...seedNamespaceOf(declared, {
							input,
							configurable: options?.configurable,
						}),
					})),
				}
			: {}),
	});
	const next = {
		...options,
		configurable: {
			...options?.configurable,
			__gbench_entry: entry,
			__gbench_root: rootId,
		},
	};
	if (replay && !parent) {
		const seeded = privateStoreOf(replay, {
			input,
			configurable: options?.configurable,
		});
		rootCalls.get(entry).seed = seeded;
		next.store = seeded.store;
	}
	return {
		options: next,
		end() {
			entries.delete(entry);
			if (parent) return;
			rootCalls.delete(entry);
			// a resend reuses the replay id: it starts from the seed, never from this attempt's writes
			if (replay) privateStores.delete(replay);
			writeLine({ type: "root_ended", entry, root_run_id: rootId });
		},
	};
}

function patchPregel(Pregel) {
	const proto = Pregel?.prototype;
	if (!proto?._streamIterator || proto.__gbenchPatched) return;
	proto.__gbenchPatched = true;
	const original = proto._streamIterator;
	proto._streamIterator = async function* (input, options) {
		let begun;
		try {
			begun = await entryBegun(this, input, options);
		} catch (error) {
			if (options?.metadata?.gbench_replay) throw error; // a replay never runs on the real store
			writeStatus("hook_error", { error: String(error) });
		}
		if (!begun) return yield* original.call(this, input, options);
		try {
			return yield* original.call(this, input, begun.options);
		} finally {
			begun.end();
		}
	};
}

/**
 * A `store.seed` declaration's namespace for one invocation, `{<path>}` a dotted path into its input (`{items.0.id}`),
 * `{configurable.<key>}` into its config; else the first path that resolves to nothing, its default seed taken (T76).
 * Twin of apps/gbench/src/cases/seed-placeholders.ts, both tested on the same cases.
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

/** The namespace a `store.seed` declaration names for a touch under its prefix, for this input; else none. */
function declaredScopeOf(namespace, root) {
	for (const declared of root.settings.seed ?? []) {
		const firstPlaceholder = declared.findIndex((part) => part.includes("{"));
		const literal =
			firstPlaceholder < 0 ? declared : declared.slice(0, firstPlaceholder);
		if (!isUnder(namespace, literal)) continue;
		const resolved = seedNamespaceOf(declared, root);
		if (resolved.namespace) return resolved.namespace;
	}
	return undefined;
}

/** A declared prefix's items, at most SEED_WALK_CAP of them; `cut` when it holds more. */
async function itemsUnder(store, namespace) {
	const items = [];
	for (let offset = 0; ; offset += SNAPSHOT_PAGE) {
		const page = await store.search(namespace, {
			limit: SNAPSHOT_PAGE,
			offset,
		});
		items.push(...page);
		if (items.length > SEED_WALK_CAP)
			return { items: items.slice(0, SEED_WALK_CAP), cut: true };
		if (page.length < SNAPSHOT_PAGE) return { items, cut: false };
	}
}

/** Whether the root call took the namespace whole: walked, or under a prefix walked. */
const isCovered = (root, namespace) =>
	root.taken.has(namespaceKey(namespace)) ||
	root.subtrees.some((prefix) => isUnder(namespace, prefix));

/** A declared prefix at its first touch in the root call, before the call runs: walked with everything under it, up to
 * SEED_WALK_CAP items; past that its lines are partial and the cut is said. */
async function declaredWalked(store, call, prefix) {
	const { root } = call;
	const key = namespaceKey(prefix);
	if (isCovered(root, prefix) || root.cutPrefixes.has(key)) return;
	const { items, cut } = await itemsUnder(store, prefix);
	if (cut) {
		root.cutPrefixes.add(key);
		writeStatus("seed_cut", {
			namespace: prefix,
			items: SEED_WALK_CAP,
			reason: `seed of ${JSON.stringify(prefix)} cut at ${SEED_WALK_CAP} items`,
		});
	} else root.subtrees.push(prefix);
	const groups = new Map([[key, { namespace: prefix, items: [] }]]);
	for (const item of items) {
		const itemKey = namespaceKey(item.namespace);
		if (!groups.has(itemKey))
			groups.set(itemKey, { namespace: item.namespace, items: [] });
		groups.get(itemKey).items.push(item);
	}
	for (const [groupKey, group] of groups) {
		// the prefix's own line always says it was taken with everything under it (T94, review #7)
		if (root.taken.has(groupKey) && groupKey !== key) continue;
		if (!cut) root.taken.add(groupKey);
		for (const item of group.items) {
			const address = itemAddress(item.namespace, item.key);
			if (!root.known.has(address))
				root.known.set(address, JSON.stringify(item.value));
		}
		const hashes = group.items.map(writtenItem);
		writeLine({
			type: "snapshot",
			entry: call.entry,
			namespace: group.namespace,
			items: hashes,
			...(cut ? { partial: true } : {}),
			...(!cut && groupKey === key ? { subtree: true } : {}),
			...(hashes.length > LARGE_NAMESPACE_ITEMS
				? { large: hashes.length }
				: {}),
		});
	}
}

/** What an undeclared touch read (T94 #1): each item, or its absence, the root call neither took nor wrote before, as a
 * partial snapshot of its namespace; nothing else of the store is read. */
function partialTaken(call, reads) {
	const { root } = call;
	const groups = new Map();
	for (const { namespace, key, item } of reads) {
		const address = itemAddress(namespace, key);
		if (root.known.has(address) || isCovered(root, namespace)) continue;
		root.known.set(address, JSON.stringify(item?.value ?? null));
		const groupKey = namespaceKey(namespace);
		if (!groups.has(groupKey)) groups.set(groupKey, { namespace, items: [] });
		if (item) groups.get(groupKey).items.push(item);
	}
	for (const group of groups.values())
		writeLine({
			type: "snapshot",
			entry: call.entry,
			namespace: group.namespace,
			items: group.items.map(writtenItem),
			partial: true,
		});
}

/** Before a store call: its declared prefix walked at first touch; a write's own item taken before it, so an overwrite
 * reads as an edit. */
async function takenBefore(store, call, op, [namespace, key]) {
	const declared = declaredScopeOf(namespace, call.root);
	if (declared) await declaredWalked(store, call, declared);
	if (op !== "put" && op !== "delete") return;
	if (
		call.root.known.has(itemAddress(namespace, key)) ||
		isCovered(call.root, namespace)
	)
		return;
	partialTaken(call, [
		{ namespace, key, item: await store.get(namespace, key) },
	]);
}

/** After a read: what it returned, taken. */
const READS = {
	get: ([namespace, key], result) => [{ namespace, key, item: result }],
	search: (_, result) =>
		(result ?? []).map((item) => ({
			namespace: item.namespace,
			key: item.key,
			item,
		})),
};

/** What the root call should read at an item, from what it took and wrote: undefined where it took nothing. */
function expectedAt(root, namespace, key) {
	const address = itemAddress(namespace, key);
	if (root.known.has(address)) return root.known.get(address);
	return isCovered(root, namespace) ? JSON.stringify(null) : undefined;
}

/** After a store call: its writes join what the root call knows; a read that disagrees means another writer, told once. */
function heldAfter(call, op, args, result) {
	const { root } = call;
	if (op === "put" || op === "delete") {
		root.known.set(
			itemAddress(args[0], args[1]),
			JSON.stringify(op === "put" ? args[2] : null),
		);
		return;
	}
	if (root.notHermetic) return;
	const read =
		op === "get"
			? [{ namespace: args[0], key: args[1], value: result?.value ?? null }]
			: (result ?? []);
	const differing = read.find((item) => {
		const expected = expectedAt(root, item.namespace, item.key);
		return expected !== undefined && expected !== JSON.stringify(item.value);
	});
	if (!differing) return;
	root.notHermetic = true;
	writeLine({
		type: "not_hermetic",
		entry: call.entry,
		node: call.node,
		step: call.step,
		op,
		namespace: differing.namespace,
		key: differing.key,
	});
}

/** An item line, once per hash of its namespace, key and value, with its own created_at and updated_at. */
function writtenItem(item) {
	const { namespace, key, value } = item;
	const hash = createHash("sha256")
		.update(JSON.stringify([namespace, key, value]))
		.digest("hex")
		.slice(0, 32);
	if (!itemsWritten.has(hash)) {
		itemsWritten.add(hash);
		writeLine({
			type: "item",
			hash,
			namespace,
			key,
			value,
			created_at: isoOf(item.createdAt),
			updated_at: isoOf(item.updatedAt),
		});
	}
	return hash;
}

/** The kept entry a store call or an outside read is made in, with its node and step; none outside one. */
function callInEntry() {
	const config = io.nodeConfig();
	const entry = config?.configurable?.__gbench_entry;
	const root = rootOfEntry(entry);
	if (!root) return undefined;
	return {
		entry,
		root,
		node: config.metadata?.langgraph_node,
		step: config.metadata?.langgraph_step,
	};
}

const STORE_CALLS = {
	get: ([namespace, key], result) => ({
		namespace,
		key,
		result: itemOf(result),
	}),
	search: ([namespace, options = {}], result) => ({
		namespace,
		...(options.query ? { query: options.query } : {}),
		...(options.filter ? { filter: options.filter } : {}),
		...(options.offset ? { offset: options.offset } : {}),
		...(options.limit !== undefined ? { limit: options.limit } : {}),
		result: (result ?? []).map(itemOf),
	}),
	put: ([namespace, key, value, , options]) => ({
		namespace,
		key,
		value,
		...(options?.ttl ? { ttl: options.ttl } : {}),
	}),
	delete: ([namespace, key]) => ({ namespace, key }),
};
/** A miss's namespace or key holding the run's own thread or run id: what the seed would name by its placeholder (T82). */
function keyedByOf([namespace, itemKey], configurable) {
	const key = ["thread_id", "run_id"].find(
		(id) =>
			configurable?.[id] &&
			(namespace.includes(configurable[id]) || itemKey === configurable[id]),
	);
	return key ? { keyedBy: `configurable.${key}` } : {};
}
/** Inside a store call: a connection it opens is the store's own, not an outside read. */
const insideStoreCall = new AsyncLocalStorage();

function patchBatchedStore(Batched) {
	const proto = Batched?.prototype;
	if (!proto || proto.__gbenchPatched) return;
	proto.__gbenchPatched = true;
	for (const [op, fieldsOf] of Object.entries(STORE_CALLS)) {
		const original = proto[op];
		proto[op] = function (...args) {
			let call;
			try {
				call = callInEntry();
			} catch {}
			if (!call) return original.apply(this, args);
			const { root } = call;
			const seq = ++root.seq;
			// the ops reach the store in the order the app issued them, whatever the taking before each awaits
			const previousQueued = root.lastQueued;
			let queued;
			root.lastQueued = new Promise((resolve) => {
				queued = resolve;
			});
			return insideStoreCall.run(true, async () => {
				const { seed } = root;
				let pending;
				try {
					await previousQueued;
					try {
						if (!seed) await takenBefore(this.store, call, op, args);
					} catch (error) {
						writeStatus("hook_error", { error: String(error) });
					}
					pending = original.apply(this, args);
				} finally {
					queued();
				}
				const result = await pending;
				try {
					if (!seed) {
						heldAfter(call, op, args, result);
						if (READS[op]) partialTaken(call, READS[op](args, result));
					}
					writeLine({
						type: "store",
						entry: call.entry,
						node: call.node,
						step: call.step,
						seq,
						op,
						...fieldsOf(args, result),
						...(seed && MISSES[op]?.(seed, args)
							? { miss: true, ...keyedByOf(args, root.configurable) }
							: {}),
					});
				} catch (error) {
					writeStatus("hook_error", { error: String(error) });
				}
				return result;
			});
		};
	}
}

/** The LangGraph modules patched, by their path under the last `@langchain/`: the class each exports, and its patch. */
const LANGGRAPH_CLASSES = {
	"langgraph/dist/pregel/index": ["Pregel", "pregel"],
	"langgraph-checkpoint/dist/store/batch": ["AsyncBatchedStore", "batched"],
	"langgraph-checkpoint/dist/store/memory": ["InMemoryStore", "memory"],
};

/** Installs the store capture in this process: once, from the hook's install. */
export function installStoreCapture(lent) {
	io = lent;
	ownDataVersion = STORE_SEEDS
		? undefined
		: checkoutDataVersionOf(process.cwd());
	watchOutsideReads();
	const inReplay = (entry) => Boolean(rootOfEntry(entry)?.replay);
	if (typeof nodeModule.registerHooks !== "function") {
		writeStatus("store_inactive", {
			reason: `node ${process.version} has no module.registerHooks (22.15 or 23.5 and later have it): store calls not captured`,
		});
		return { inReplay };
	}
	globalThis.__gbenchStoreCapture = {
		pregel: patchPregel,
		batched: patchBatchedStore,
		memory: (InMemory) => {
			ReplayStore ??= replayStoreOf(InMemory);
		},
	};
	nodeModule.registerHooks({
		load(url, context, nextLoad) {
			const loaded = nextLoad(url, context);
			try {
				const path = decodeURIComponent(url).replaceAll("\\", "/");
				const target = /.*\/@langchain\/(.+)\.c?js$/.exec(path)?.[1];
				if (!Object.hasOwn(LANGGRAPH_CLASSES, target) || loaded.source == null)
					return loaded;
				const [className, patch] = LANGGRAPH_CLASSES[target];
				const source =
					typeof loaded.source === "string"
						? loaded.source
						: Buffer.from(loaded.source).toString("utf8");
				return {
					...loaded,
					source: `${source}\n;try{globalThis.__gbenchStoreCapture?.${patch}(${className})}catch{}\n`,
				};
			} catch (error) {
				writeStatus("hook_error", { error: String(error) });
				return loaded;
			}
		},
	});
	return { inReplay };
}

// Outside reads (§7): an HTTP request that is no model call, or a connection opened outside one and outside a store call
let undiciConnecting = false;
let socketJustOpened;
function outsideRead(kind, host, path) {
	if (insideStoreCall.getStore()) return;
	const call = callInEntry();
	if (call) outsideReadLine(call, kind, host, path);
}

const outsideReadLine = (call, kind, host, path) =>
	writeLine({
		type: "outside_read",
		entry: call.entry,
		node: call.node,
		step: call.step,
		kind,
		host,
		...(path ? { path } : {}),
	});

/** An HTTP request: an outside read unless it is a model call; its path without the query. */
function httpRequest(hostname, host, rawPath) {
	const path = String(rawPath).split("?")[0];
	if (!io.isModelCall(hostname, path)) outsideRead("http", host, path);
}

function watchOutsideReads() {
	diagnosticsChannel.subscribe("undici:client:beforeConnect", () => {
		undiciConnecting = true;
	});
	diagnosticsChannel.subscribe("net.client.socket", ({ socket }) => {
		try {
			if (undiciConnecting) {
				undiciConnecting = false;
				return;
			}
			const call = callInEntry();
			if (!call || insideStoreCall.getStore()) return;
			const opened = { http: false };
			socketJustOpened = opened;
			queueMicrotask(() => {
				if (socketJustOpened === opened) socketJustOpened = undefined;
			});
			socket.once("connectionAttempt", (ip, port) => {
				if (!opened.http)
					try {
						outsideReadLine(call, "tcp", `${ip}:${port}`);
					} catch {}
			});
		} catch {}
	});
	diagnosticsChannel.subscribe("http.client.request.start", ({ request }) => {
		try {
			if (socketJustOpened) socketJustOpened.http = true;
			httpRequest(String(request.host), String(request.host), request.path);
		} catch {}
	});
	diagnosticsChannel.subscribe("undici:request:create", ({ request }) => {
		try {
			const url = new URL(String(request.origin));
			httpRequest(url.hostname, url.host, request.path);
		} catch {}
	});
}
