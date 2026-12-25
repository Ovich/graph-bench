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
import { configurableOf, dataOf, outputKeptOf } from "./kept-values.mjs";
import { stepsOf } from "./loop-steps.mjs";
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

export { configurableOf, seedNamespaceOf };

/** What the capture hook lends: its folder, its line writers, the Record switch, the running node's config. */
let io;
const writeLine = (line) => io.writeLine(line);
const writeStatus = (phase, fields) => io.writeStatus(phase, fields);
/** A hook error said with where in the hook it failed and the graph it concerned (L-d): never a bare count. */
const hookErrorSaid = (where, error, graph) =>
	writeStatus("hook_error", {
		where,
		...(graph ? { graph } : {}),
		error: String(error),
	});

const STORE_SEEDS = process.env.GBENCH_STORE_SEEDS;
const SNAPSHOT_PAGE = 1000;
const LARGE_NAMESPACE_ITEMS = 2000;
/** A declared prefix's walk stops here (T94): a seed scoped to one person or thread is far smaller; past it the
 * prefix holds shared data the node never asked for, and the walk would scan it inside the node's call. */
const SEED_WALK_CAP = 2000;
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
/** The graphs whose definition this process has written. */
const structuresTold = new Set();
/** The declarations whose prefix a store could not list, said once each. */
const unlistableTold = new Set();

const rootOfEntry = (entry) => rootCalls.get(entries.get(entry)?.root);
const graphOfEntry = (entry) => entries.get(entry)?.graph;

const itemOf = (item) =>
	item ? { namespace: item.namespace, key: item.key, value: item.value } : null;
const isoOf = (at) => (at instanceof Date ? at.toISOString() : at);

/** The graph an invoke names: its own metadata.graph_id when it differs from its parent's, else its compiled name. */
function graphNameOf(graph, options, parent) {
	const named = options?.metadata?.graph_id ?? graph.config?.metadata?.graph_id;
	return named && named !== parent?.named ? named : graph.name;
}

/** The invoke's own recursion limit (T139), top-level config: `recursionLimit`, or as a server run's config gives it. */
export function recursionLimitOf(options) {
	const limit = options?.recursionLimit ?? options?.recursion_limit;
	return Number.isInteger(limit) && limit > 0 ? limit : undefined;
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
		graph: name,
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
	const droppedKinds = {};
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
		input: dataOf(input, "input", dropped, undefined, droppedKinds),
		configurable: configurableOf(
			options?.configurable,
			dropped,
			secretShaped,
			droppedKinds,
		),
		// T137: and what each was, a function a replay can't call told apart
		...(dropped.length ? { dropped, droppedKinds } : {}),
		// T139: the invoke's own recursion limit, a replay's to run under
		...(recursionLimitOf(options)
			? { recursionLimit: recursionLimitOf(options) }
			: {}),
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
	// T134: an app run's output, the hook's to keep: never a replay's, a version server's (its runs are kept by the bench),
	// nor a server run's root (its thread holds it)
	const keepsOutput =
		!replay &&
		!STORE_SEEDS &&
		(parent || !(metadata.run_id ?? options?.configurable?.run_id));
	const steps = keepsOutput
		? stepsOf(
				(line) =>
					writeLine({ type: "step", entry, root_run_id: rootId, ...line }),
				langgraphVersion,
				(error) => hookErrorSaid("steps", error, name),
			)
		: undefined;
	entries.get(entry).steps = steps;
	return {
		options: next,
		// a server draws its own graphs: only a run no server started says its graph's definition
		stepped() {
			if (keepsOutput) void structureSaid(graph, name);
		},
		completed(lastChunk) {
			if (!keepsOutput) return;
			const { loop } = entries.get(entry);
			// "done": never one stopped by an interrupt
			const output = !loop
				? invokedOf(lastChunk, options)
				: loop.status === "done" && loop.output;
			if (output && typeof output === "object")
				outputSaid(entry, rootId, output);
		},
		end(thrown) {
			if (!thrown) steps?.ended();
			entries.delete(entry);
			if (parent) return;
			rootCalls.delete(entry);
			// a resend reuses the replay id: it starts from the seed, never from this attempt's writes
			if (replay) privateStoreDropped(replay);
			// L-1: the error a root's stream threw closes its run as error
			writeLine({
				type: "root_ended",
				entry,
				root_run_id: rootId,
				...(thrown ? { error: String(thrown.error) } : {}),
			});
		},
	};
}

/** The app's LangGraph; from 0.2.39 on its loops are to be seen. */
let langgraphVersion;

/** Each entry's steps, its subgraphs' too; and its own loop, known once it ended without an error: it holds the output whatever stream mode the app asked for,
 * and when the app stopped reading its stream (T134). A subgraph's loop runs under the same entry and ends before it. */
function runLoopPatched(proto) {
	const original = proto._runLoop;
	if (!original) return;
	proto._runLoop = async function (params) {
		const held = entries.get(params?.config?.configurable?.__gbench_entry);
		held?.steps?.follow(params.loop);
		await original.call(this, params);
		if (held) held.loop = params.loop;
	};
}

/** Before LangGraph 0.2.39, whose loop is not to be seen: what a plain invoke gives back, its last "values" chunk. */
const invokedOf = (chunk, { streamMode, subgraphs } = {}) =>
	streamMode === "values" && !subgraphs && !chunk?.__interrupt__
		? chunk
		: undefined;

/** The `graph_structure` line, once per process and graph: the definition as LangGraph draws it, its subgraphs' insides and
 * without. Started between two steps and never waited for; a graph that cannot be drawn is the hook's error. */
async function structureSaid(graph, name) {
	if (structuresTold.has(name)) return;
	structuresTold.add(name);
	try {
		const drawn = async (xray) =>
			(await graph.getGraphAsync({ xray })).toJSON();
		const [xray, flat] = [await drawn(true), await drawn(false)];
		writeLine({ type: "graph_structure", graph: name, xray, flat });
	} catch (error) {
		hookErrorSaid("graph structure", error, name);
	}
}

/** The `invoke_output` line: an entry's output once its invoke completed, as the hook keeps a value (T134). */
function outputSaid(entry, rootId, values) {
	writeLine({
		type: "invoke_output",
		entry,
		root_run_id: rootId,
		seq: rootCalls.get(rootId)?.seq ?? 0,
		...outputKeptOf(values),
	});
}

function patchPregel(Pregel) {
	const proto = Pregel?.prototype;
	if (!proto?._streamIterator || proto.__gbenchPatched) return;
	proto.__gbenchPatched = true;
	runLoopPatched(proto);
	const original = proto._streamIterator;
	proto._streamIterator = async function* (input, options) {
		let begun;
		try {
			begun = await entryBegun(this, input, options);
		} catch (error) {
			if (options?.metadata?.gbench_replay) throw error; // a replay never runs on the real store
			hookErrorSaid("entry begun", error, graphNameOf(this, options));
		}
		if (!begun) return yield* original.call(this, input, options);
		let thrown;
		/** Known once the stream ended on its own. */
		let lastChunk;
		try {
			let chunks = 0;
			let last;
			for await (const chunk of original.call(this, input, begun.options)) {
				last = chunk;
				yield chunk;
				// the first may be the input as given; by the second a step has run
				if (++chunks === 2) begun.stepped();
			}
			begun.stepped();
			lastChunk = last;
		} catch (error) {
			thrown = { error };
			throw error;
		} finally {
			// here too when the app stopped reading: LangGraph runs the graph to its end first
			try {
				if (!thrown) begun.completed(lastChunk);
			} catch (error) {
				hookErrorSaid("output kept", error, graphNameOf(this, options));
			}
			begun.end(thrown);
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

/** Before a store call: its declared prefix walked at first touch, the one call the hook makes to the app's store, and
 * only for a prefix the person declared in gbench.json `store.seed` (H-1: recording observes, never calls). A write's
 * before-value is never read by the hook: `true` when the app itself read neither the item nor its namespace whole. */
async function beforeNotReadOf(store, call, op, [namespace, key]) {
	const declared = declaredScopeOf(namespace, call.root);
	if (declared) await declaredWalked(store, call, declared);
	if (op !== "put" && op !== "delete") return false;
	return (
		!call.root.known.has(itemAddress(namespace, key)) &&
		!isCovered(call.root, namespace)
	);
}

/** On replay, a write's before is not read as the app's was not (H-1): the seed holds what the app read, the replay's
 * own reads and writes since; a key outside all of them is said `beforeNotRead`, so its changes match the app's. */
function replayBeforeNotRead(seed, root, op, [namespace, key]) {
	if (op !== "put" && op !== "delete") return false;
	return (
		isMiss(seed, "get", [namespace, key]) &&
		!root.known.has(itemAddress(namespace, key))
	);
}

/** On replay, what a call read or wrote is known to the rest of its root call. */
function replayKnown(root, op, args, result) {
	const touched =
		op === "put" || op === "delete"
			? [{ namespace: args[0], key: args[1] }]
			: (READS[op]?.(args, result) ?? []);
	for (const { namespace, key } of touched)
		root.known.set(itemAddress(namespace, key), true);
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
				let beforeNotRead = false;
				try {
					await previousQueued;
					try {
						beforeNotRead = seed
							? replayBeforeNotRead(seed, root, op, args)
							: await beforeNotReadOf(this.store, call, op, args);
					} catch (error) {
						hookErrorSaid(
							`store ${op}, before`,
							error,
							graphOfEntry(call.entry),
						);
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
					} else replayKnown(root, op, args, result);
					writeLine({
						type: "store",
						entry: call.entry,
						node: call.node,
						step: call.step,
						seq,
						op,
						...fieldsOf(args, result),
						...(beforeNotRead ? { beforeNotRead: true } : {}),
						...(seed && isMiss(seed, op, args)
							? { miss: true, ...keyedByOf(args, root.configurable) }
							: {}),
					});
				} catch (error) {
					hookErrorSaid(`store ${op}, kept`, error, graphOfEntry(call.entry));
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

/** The version of the LangGraph a module of it was loaded from; undefined when its package does not say. */
function versionAt(moduleUrl) {
	try {
		const [folder] = moduleUrl.split("/dist/");
		return JSON.parse(readFileSync(new URL(`${folder}/package.json`), "utf8"))
			.version;
	} catch {
		return undefined;
	}
}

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
				if (patch === "pregel") langgraphVersion = versionAt(path);
				const source =
					typeof loaded.source === "string"
						? loaded.source
						: Buffer.from(loaded.source).toString("utf8");
				return {
					...loaded,
					source: `${source}\n;try{globalThis.__gbenchStoreCapture?.${patch}(${className})}catch{}\n`,
				};
			} catch (error) {
				hookErrorSaid("module load", error);
				return loaded;
			}
		},
	});
	return storeCaptureGiven;
}
