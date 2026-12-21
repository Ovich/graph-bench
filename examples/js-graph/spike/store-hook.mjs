// Spike: store capture hook. Loaded with NODE_OPTIONS=--import file:///.../store-hook.mjs
import { registerHooks } from "node:module";
import { appendFileSync, readFileSync, existsSync } from "node:fs";
import { randomUUID } from "node:crypto";

const OUT = process.env.SPIKE_OUT;
const SEEDS = process.env.GBENCH_STORE_SEEDS; // folder of <replay id>.json
const line = (o) => { if (OUT) try { appendFileSync(OUT, JSON.stringify({ t: Date.now(), pid: process.pid, ...o }) + "\n"); } catch {} };
line({ type: "hook", how: "loaded", node: process.version, execArgv: process.execArgv.join(" ") });

// 1. patch LangGraph's classes as their modules load (ESM and CJS alike)
const TARGETS = [
  [/[\\/]@langchain[\\/]langgraph[\\/]dist[\\/]pregel[\\/]index\.c?js$/, "Pregel", "__gbenchPregel"],
  [/[\\/]@langchain[\\/]langgraph-checkpoint[\\/]dist[\\/]store[\\/]batch\.c?js$/, "AsyncBatchedStore", "__gbenchBatched"],
  [/[\\/]@langchain[\\/]langgraph-checkpoint[\\/]dist[\\/]store[\\/]memory\.c?js$/, "InMemoryStore", "__gbenchMemory"],
];
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    const target = TARGETS.find(([re]) => re.test(decodeURIComponent(url)));
    if (!target || result.source == null) return result;
    const [, name, fn] = target;
    const source = typeof result.source === "string" ? result.source : Buffer.from(result.source).toString("utf8");
    line({ type: "hook", how: "patched", file: url.slice(-60), format: result.format });
    return { ...result, source: `${source}\n;globalThis.${fn}?.(${name});\n` };
  },
});

// 2. the running node's config, from LangChain's one global AsyncLocalStorage (as capture.mjs reads it)
function nodeConfig() {
  try {
    const store = globalThis[Symbol.for("ls:tracing_async_local_storage")]?.getStore();
    return store?.extra?.[Symbol.for("lc:child_config")];
  } catch { return undefined; }
}

let MemoryStore; // the project's own InMemoryStore class, taken as its module loads
globalThis.__gbenchMemory = (cls) => { MemoryStore ??= cls; };

// private stores, one per replay id, seeded from <SEEDS>/<id>.json: [{namespace, key, value}]
const privateStores = new Map();
async function privateStoreOf(id) {
  if (privateStores.has(id)) return privateStores.get(id);
  const store = new MemoryStore();
  const file = SEEDS && `${SEEDS}/${id}.json`;
  const seed = file && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  for (const item of seed) await store.put(item.namespace, item.key, item.value);
  privateStores.set(id, store);
  line({ type: "replay-store", replay: id, seeded: seed.length });
  return store;
}

// 3. each graph invocation: an entry, its parent, its input; a replay runs on its private store
globalThis.__gbenchPregel = (Pregel) => {
  if (Pregel.prototype.__gbench) return;
  Pregel.prototype.__gbench = true;
  const original = Pregel.prototype._streamIterator;
  Pregel.prototype._streamIterator = async function* (input, options) {
    const outer = nodeConfig();
    const parent = options?.configurable?.__gbench_entry ?? outer?.configurable?.__gbench_entry;
    const replay = options?.metadata?.gbench_replay ?? outer?.metadata?.gbench_replay;
    const entry = randomUUID();
    const root = options?.configurable?.__gbench_root ?? outer?.configurable?.__gbench_root ?? entry;
    const next = { ...options, configurable: { ...options?.configurable, __gbench_entry: entry, __gbench_root: root } };
    if (replay && !parent && MemoryStore) next.store = await privateStoreOf(replay);
    line({ type: "invoke", entry, parent, graph: this.name, replay, input, run_id: options?.runId ?? options?.metadata?.run_id, thread: options?.configurable?.thread_id, store: next.store ? next.store.constructor?.name : (this.store?.constructor?.name ?? null) });
    try { yield* original.call(this, input, next); line({ type: "invoke-end", entry }); }
    catch (error) { line({ type: "invoke-end", entry, error: String(error?.message ?? error) }); throw error; }
  };
  line({ type: "hook", how: "Pregel patched" });
};

// 4. each store operation a node makes, with its node and step; a namespace snapshotted at first touch per entry
const touched = new Map(); // entry -> Set of namespace keys
globalThis.__gbenchBatched = (Batched) => {
  if (Batched.prototype.__gbench) return;
  Batched.prototype.__gbench = true;
  const wrap = (op, nsOf) => {
    const original = Batched.prototype[op];
    Batched.prototype[op] = async function (...args) {
      const config = nodeConfig();
      const entry = config?.configurable?.__gbench_entry;
      const root = config?.configurable?.__gbench_root ?? entry;
      const node = config?.metadata?.langgraph_node;
      const step = config?.metadata?.langgraph_step;
      const namespace = nsOf(args);
      if (entry && namespace) {
        const seen = touched.get(root) ?? new Set();
        touched.set(root, seen);
        const k = JSON.stringify(namespace);
        if (!seen.has(k)) {
          seen.add(k);
          try {
            // the store under the batcher, read whole, before this op runs
            const all = await this.store.search(namespace, { limit: 10000 });
            const exact = all.filter((i) => JSON.stringify(i.namespace) === k);
            line({ type: "snapshot", root, entry, namespace, items: exact.map((i) => ({ key: i.key, value: i.value })), underSubtree: all.length });
          } catch (e) { line({ type: "snapshot", root, entry, namespace, error: String(e) }); }
        }
      }
      let result, error;
      try { result = await original.apply(this, args); } catch (e) { error = String(e?.message ?? e); throw e; }
      finally { line({ type: "store", entry, node, step, op, args: args.map((a) => a === undefined ? null : a), result: summarize(result), error }); }
      return result;
    };
  };
  wrap("get", ([ns]) => ns);
  wrap("put", ([ns]) => ns);
  wrap("delete", ([ns]) => ns);
  wrap("search", ([prefix]) => prefix);
  wrap("listNamespaces", () => null);
  line({ type: "hook", how: "AsyncBatchedStore patched" });
};
const summarize = (r) => Array.isArray(r) ? { items: r.length, keys: r.slice(0, 5).map((i) => i?.key ?? i) } : r && typeof r === "object" && "key" in r ? { key: r.key, value: r.value } : r ?? null;
