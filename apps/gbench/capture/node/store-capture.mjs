// graph-bench store capture, part of the Node capture hook (capture.mjs installs it): each invocation of a served graph,
// the store calls its nodes make, the store's content at first touch and the reads that leave the process, as lines of
// FORMAT.md's "Store capture lines"; and a replay (metadata.gbench_replay) on graph-bench's replay store, seeded from
// GBENCH_STORE_SEEDS (store-capture §3-§5, §7). LangGraph's own classes are patched as their modules load: Pregel's
// stream for the invocations, the batched store every node is handed for its store calls, and the in-memory store's
// class, extended for the replays. Importing this file does nothing; installStoreCapture does it all.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { dirname, join, resolve } from "node:path";
import { appFrameHere } from "./app-frame.mjs";
import {
	isMiss,
	isUnder,
	itemAddress,
	keyedByOf,
	namespaceKey,
	privateStoreDropped,
	privateStoreOf,
	replayStoreLoaded,
	seedNamespaceOf,
} from "./replay-store.mjs";

export { seedNamespaceOf };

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
/** A configurable key never kept, at any depth (T94b): an id's key (`…_id`, `…Id`) never (T94c), but a key's own (T113). */
const SECRET_KEY = /token|secret|passw|cookie|api.?key|credential|bearer/i;
/** A key naming a key, kept out even as an id (`private_key`, `aws_access_key_id`; T113). */
const KEY_OF_A_KEY = /(private|signing|access|secret|api).?key/i;
/** `auth` as one of a key's words (`auth`, `userAuth`, `authentication`), never inside another (`author`, T94c). */
const AUTH_WORDS = new Set(["auth", "authorization", "authentication"]);
const wordsOf = (key) =>
	key
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z\d]+/);
const isSecretKey = (key) =>
	KEY_OF_A_KEY.test(key) ||
	(!/(_id|Id)$/.test(key) &&
		(SECRET_KEY.test(key) ||
			wordsOf(key).some((word) => AUTH_WORDS.has(word))));
/** A configurable string kept as "<redacted>", at any depth (T94b, T113): a JWT, a bearer or basic credential, a PEM
 * private key, a known service's token, or a long opaque key (base64 or base64url, letters and digits). */
const SECRET_VALUES = [
	/^eyJ[\w-]+(\.[\w-]*){2}$/,
	/^(bearer|basic) \S+$/i,
	/-----BEGIN [A-Z ]*PRIVATE KEY-----/,
	/^(sk[-_]|ghp_|github_pat_|xox[bp]-)[\w-]+$|^AKIA[\dA-Z]{16}$/,
];
const OPAQUE = /^(?=.*\d)(?=.*[a-z])[\w+/=-]{32,}$/i;
/** An id, never redacted (T113): a UUID, words joined (`my_long_name_2`), or a hash: hex of exactly 40 or 64 characters
 * (a git sha, a sha256), never under a key whose name says "key" (T117: many API keys are 32 hex). */
const isId = (value, isUnderKey) =>
	/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value) ||
	(!isUnderKey && /^([\da-f]{40}|[\da-f]{64})$/i.test(value)) ||
	/^[a-z][a-z\d]*([_-][a-z\d]+)+$/.test(value);
/** Whether a string at `path` is a secret; the name of the key it is under, its list indices aside, can say "key". */
const isSecretValue = (value, path) =>
	SECRET_VALUES.some((shape) => shape.test(value)) ||
	(OPAQUE.test(value) &&
		!isId(
			value,
			/key/i.test(/[^.]*$/.exec(path.replace(/(\[\d+\])+$/, ""))[0]),
		));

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
/** The declarations whose prefix a store could not list, said once each. */
const unlistableTold = new Set();

const rootOfEntry = (entry) => rootCalls.get(entries.get(entry)?.root);

const itemOf = (item) =>
	item ? { namespace: item.namespace, key: item.key, value: item.value } : null;
const isoOf = (at) => (at instanceof Date ? at.toISOString() : at);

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

/** A configurable's data with its secrets out (T94b): keys like `apiKey` dropped, values like a JWT redacted; the path
 * of each told to `leftOut` (T113: a replay sends it without them). */
function withoutSecrets(value, path, leftOut) {
	if (typeof value === "string") {
		if (!isSecretValue(value, path)) return value;
		leftOut.push(path);
		return "<redacted>";
	}
	if (Array.isArray(value))
		return value.map((each, i) =>
			withoutSecrets(each, `${path}[${i}]`, leftOut),
		);
	if (Object.getPrototypeOf(value ?? 0) !== Object.prototype) return value;
	return Object.fromEntries(
		Object.entries(value).flatMap(([key, each]) => {
			if (!isSecretKey(key))
				return [[key, withoutSecrets(each, `${path}.${key}`, leftOut)]];
			leftOut.push(`${path}.${key}`);
			return [];
		}),
	);
}

/** A recorded configurable: run ids, internals (`__pregel_*`, `__gbench_*`) and what the server forwards of the request
 * (auth, headers) removed, the rest as data. */
export function configurableOf(configurable, dropped, leftOut = []) {
	const kept = Object.entries(configurable ?? {}).filter(
		([key]) =>
			!RUN_IDS.has(key) && !key.startsWith("__") && !SERVER_SECRETS.test(key),
	);
	return withoutSecrets(
		dataOf(Object.fromEntries(kept), "configurable", dropped),
		"configurable",
		leftOut,
	);
}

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
			const at = appFrameHere();
			writeStatus("unserved_graph", { graph: name, ...(at ? { at } : {}) });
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
	const secretShaped = [];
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
		configurable: configurableOf(options?.configurable, dropped, secretShaped),
		...(dropped.length ? { dropped } : {}),
		...(secretShaped.length ? { secretShaped } : {}),
		replay,
		// a version's server: hook.json's, the bench's choice for it; any other: its own checkout's or none, never the
		// instance checkout's (T97b, T111 R2): the bench then reads the checkout's
		dataVersion: STORE_SEEDS ? settings.dataVersion : ownDataVersion,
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
			if (replay) privateStoreDropped(replay);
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

/** The `store.seed` declaration a touch is under, and the namespace it names for this input; else none. */
function declaredScopeOf(namespace, root) {
	for (const declared of root.settings.seed ?? []) {
		const firstPlaceholder = declared.findIndex((part) => part.includes("{"));
		const literal =
			firstPlaceholder < 0 ? declared : declared.slice(0, firstPlaceholder);
		if (!isUnder(namespace, literal)) continue;
		const resolved = seedNamespaceOf(declared, root);
		if (resolved.namespace) return { declared, prefix: resolved.namespace };
	}
	return undefined;
}

/** A declared prefix's items, at most SEED_WALK_CAP of them; `cut` when it holds more: one past the cap read, never
 * more (T113). */
export async function itemsUnder(store, namespace) {
	const items = [];
	for (;;) {
		const limit = Math.min(SNAPSHOT_PAGE, SEED_WALK_CAP + 1 - items.length);
		const page = await store.search(namespace, {
			limit,
			offset: items.length,
		});
		items.push(...page);
		if (items.length > SEED_WALK_CAP)
			return { items: items.slice(0, SEED_WALK_CAP), cut: true };
		if (page.length < limit) return { items, cut: false };
	}
}

/** Whether the root call took the namespace whole: walked, or under a prefix walked. */
const isCovered = (root, namespace) =>
	root.taken.has(namespaceKey(namespace)) ||
	root.subtrees.some((prefix) => isUnder(namespace, prefix));

/** A declared prefix at its first touch in the root call, before the call runs: walked with everything under it, up to
 * SEED_WALK_CAP items; past that its lines are partial and the cut is said. */
async function declaredWalked(store, call, { declared, prefix }) {
	const { root } = call;
	const key = namespaceKey(prefix);
	if (isCovered(root, prefix) || root.cutPrefixes.has(key)) return;
	let walked;
	try {
		walked = await itemsUnder(store, prefix);
	} catch (error) {
		// a store with no search (an app's own, get and put only, T101): only the keys its calls touch are seeded
		root.cutPrefixes.add(key);
		const said = JSON.stringify(declared);
		if (!unlistableTold.has(said)) {
			unlistableTold.add(said);
			writeStatus("seed_unlistable", {
				namespace: prefix,
				reason: `store.seed ${said}: this store can't list, so only touched keys are seeded`,
				error: String(error),
			});
		}
		return;
	}
	const { items, cut } = walked;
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
						...(seed && isMiss(seed, op, args)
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
/** What the store capture gives the hook back: which entries are a replay's, and for its outside reads (§7), the kept
 * entry a read is made in and whether a store call (the store's own connection) is running. */
const storeCaptureGiven = {
	inReplay: (entry) => Boolean(rootOfEntry(entry)?.replay),
	callInEntry,
	isInsideStoreCall: () => Boolean(insideStoreCall.getStore()),
};

export function installStoreCapture(lent) {
	io = lent;
	ownDataVersion = STORE_SEEDS
		? undefined
		: checkoutDataVersionOf(process.cwd());
	if (typeof nodeModule.registerHooks !== "function") {
		writeStatus("store_inactive", {
			reason: `node ${process.version} has no module.registerHooks (22.15 or 23.5 and later have it): store calls not captured`,
		});
		return storeCaptureGiven;
	}
	globalThis.__gbenchStoreCapture = {
		pregel: patchPregel,
		batched: patchBatchedStore,
		memory: (InMemory) => {
			replayStoreLoaded(InMemory);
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
	return storeCaptureGiven;
}
