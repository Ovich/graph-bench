// Runs `safety_js` in-process under the hook, one scenario of what the store capture may take and how a replay's store
// behaves (T94): one JSON line printed, each invocation's notes and the order the app's store received its ops. Arguments:
//   scenario=reads|order|resend|sorted|conversation|nosearch   what the node does (below); nosearch on a store with
//                                                       get and put only, a nested graph reading too (T101)
//   profiles=<n>                                       other people's profiles in the store (default 5)
//   replay=<id>                                        invokes it with metadata.gbench_replay=<id>
//   thread=<id>                                        runs on that thread_id
//   serverRun=<id>                                     runs as a server run's root: configurable.run_id=<id>
//   scenario=nested|secret|large|interrupt            T134: an invocation's output, as the hook keeps it or not
//   loop=hidden                                       the hook sees no loop, as before LangGraph 0.2.39
//   stream=<modes,>|none|left                          streams it so instead: in those modes, in none said, read once and left
import { Annotation, END, InMemoryStore, interrupt, MemorySaver, START, StateGraph } from "@langchain/langgraph";
import { storeOf } from "../src/intake/state.ts";

const asked = Object.fromEntries(process.argv.slice(2).map((each) => each.split("=")));

/** The app's store, saying the order its ops reached it. */
class OrderedStore extends InMemoryStore {
  received: string[] = [];
  async batch(operations: Parameters<InMemoryStore["batch"]>[0]) {
    for (const op of operations)
      if ("key" in op) this.received.push(`${"value" in op ? (op.value === null ? "delete" : "put") : "get"} ${op.key}`);
    return super.batch(operations);
  }
}
/** An app's own store that serves get and put but no search, as the client's (T101). */
class NoSearchStore extends OrderedStore {
  async batch(operations: Parameters<InMemoryStore["batch"]>[0]) {
    const search = operations.find((op) => "namespacePrefix" in op);
    if (search && "namespacePrefix" in search)
      throw new Error(`the store serves no search on the namespace ${search.namespacePrefix.join("/")}`);
    return super.batch(operations);
  }
}
/** An app's store whose `profile_writes` namespaces are write-only, as the client's (H-1): a get or search there throws. */
class WriteOnlyStore extends OrderedStore {
  async batch(operations: Parameters<InMemoryStore["batch"]>[0]) {
    for (const op of operations) {
      const namespace = "namespacePrefix" in op ? op.namespacePrefix : "value" in op ? [] : "namespace" in op ? op.namespace : [];
      if (namespace[0] === "profile_writes")
        throw new Error(`the store serves no ${"key" in op ? "get" : "search"} on the namespace ${namespace.join("/")}`);
    }
    return super.batch(operations);
  }
}
const store =
  asked.scenario === "nosearch" ? new NoSearchStore() : asked.scenario === "writeonly" ? new WriteOnlyStore() : new OrderedStore();
for (let n = 0; n < Number(asked.profiles ?? 5); n += 1)
  await store.put(["profiles", `p${n}`], "cv", { person: `p${n}`, text: `cv of p${n}` });
await store.put(["profile", "u1"], "note", { text: "likes logistics" });
await store.put(["profile", "u1"], "other", { text: "speaks French" });
await store.put(["counter"], "n", { value: 7 });
await store.put(["documents", "person", "u1"], "cv", { text: "Warehouse lead" });
store.received = [];

const SafetyState = Annotation.Root({
  crash: Annotation<boolean | undefined>(),
  /** A secret-shaped field of the output (T134): redacted by the hook. */
  apiKey: Annotation<string | undefined>(),
  notes: Annotation<string[]>({ reducer: (held, added) => held.concat(added), default: () => [] }),
});

/** Each scenario's node. */
const SCENARIOS: Record<string, (thread: string | undefined, crash?: boolean) => Promise<string[]>> = {
  /** A search with a limit over everyone's profiles, two gets in one namespace then its search, a get keyed by the thread. */
  reads: async (thread) => {
    const store = storeOf();
    const found = await store.search(["profiles"], { limit: 2 });
    await store.get(["profile", "u1"], "note");
    await store.get(["profile", "u1"], "other");
    await store.search(["profile", "u1"]);
    if (thread) await store.get(["conversations"], thread);
    return [`${found.length} profiles`];
  },
  /** A put, then a delete needing its item taken and a put of an item already known, issued together. */
  order: async () => {
    const store = storeOf();
    await store.put(["order"], "k", { v: 0 });
    await Promise.all([store.delete(["order"], "x"), store.put(["order"], "k", { v: 1 })]);
    return ["ordered"];
  },
  /** Reads a counter and writes it on, then crashes when asked: a resend must read the seed's value again. */
  resend: async (_, crash) => {
    const store = storeOf();
    const read = (await store.get(["counter"], "n"))?.value?.value;
    await store.put(["counter"], "n", { value: read + 1 });
    if (crash) throw new Error("crashed after the write");
    return [`read ${read}`];
  },
  /** A put, then a limited search: the newest updated first, the put included. */
  sorted: async () => {
    const store = storeOf();
    await store.put(["docs"], "new", { text: "just written" });
    const found = await store.search(["docs"], { limit: 5 });
    return [found.map((item) => item.key).join(",")];
  },
  /** A get whose key is the run's own thread, as a conversation's memory is kept. */
  conversation: async (thread) => {
    const found = await storeOf().get(["conversations"], thread ?? "");
    return [found ? "conversation found" : "conversation nothing"];
  },
};
/** A served graph a node invokes, reading the profile note. */
const inner = new StateGraph(SafetyState)
  .addNode("read_note", async () => {
    const note = await storeOf().get(["profile", "u1"], "note");
    return { notes: [note ? "note found" : "note nothing"] };
  })
  .addEdge(START, "read_note")
  .addEdge("read_note", END)
  .compile({ name: "inner_js" });
/** The client's shape: gets and puts only, a nested served graph reading too. */
SCENARIOS.nosearch = async () => {
  const store = storeOf();
  const cv = await store.get(["documents", "person", "u1"], "cv");
  await store.put(["documents", "person", "u1"], "summary", { text: "summed up" });
  const read = await inner.invoke({});
  return [cv ? "cv found" : "cv nothing", ...read.notes];
};
/** Writes to a write-only namespace (H-1): a put, the same key again, a delete of a key never written. */
SCENARIOS.writeonly = async () => {
  const store = storeOf();
  await store.put(["profile_writes", "person", "u1"], "w-1", { field: "duty", text: "Stocked shelves" });
  await store.put(["profile_writes", "person", "u1"], "w-1", { field: "duty", text: "Trained pickers" });
  await store.delete(["profile_writes", "person", "u1"], "w-2");
  return ["written"];
};
SCENARIOS.nested = async () => (await inner.invoke({})).notes;
SCENARIOS.secret = async () => ["kept"];
SCENARIOS.large = async () => ["x".repeat(1_100_000)];
SCENARIOS.interrupt = async () => [String(interrupt("which profile?"))];
const scenario = SCENARIOS[asked.scenario ?? "reads"];

const graph = new StateGraph(SafetyState)
  .addNode("touch", async (state, config) => ({
    notes: await scenario(config.configurable?.thread_id, state.crash),
    ...(asked.scenario === "secret" ? { apiKey: "sk-ant-api03-not-a-real-key-0123456789" } : {}),
  }))
  .addEdge(START, "touch")
  .addEdge("touch", END)
  .compile({ name: "safety_js", store, ...(asked.scenario === "interrupt" ? { checkpointer: new MemorySaver() } : {}) });

if (asked.loop === "hidden") {
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf(graph)));
  const { _runLoop } = proto;
  proto._runLoop = function (params: { config: object }) {
    return _runLoop.call(this, { ...params, config: { ...params.config, configurable: {} } });
  };
}

/** What the server forwards of a request into configurable, beside an id the app names its seed by. */
const configurable = {
  ...(asked.thread ? { thread_id: asked.thread } : {}),
  ...(asked.serverRun ? { run_id: asked.serverRun } : {}),
  user_id: "u1",
  langgraph_auth_user: { identity: "u1", token: "secret-token" },
  langgraph_auth_user_id: "u1",
  "x-api-key": "secret-key",
  authorization: "Bearer secret",
};
const metadata = asked.replay ? { gbench_replay: asked.replay } : {};
const notes: string[][] = [];
if (asked.scenario === "resend") {
  // a first attempt that crashes after its write, sent again under the same replay id
  await graph.invoke({ crash: true }, { configurable, metadata }).catch(() => notes.push(["crashed"]));
  notes.push((await graph.invoke({}, { configurable, metadata })).notes);
} else if (asked.stream) {
  const modes = asked.stream === "none" || asked.stream === "left" ? {} : { streamMode: asked.stream.split(",") as "values"[] };
  for await (const chunk of await graph.stream({}, { configurable, metadata, subgraphs: asked.stream === "none", ...modes })) {
    notes.push([JSON.stringify(chunk)]);
    if (asked.stream === "left") break;
  }
} else notes.push((await graph.invoke({}, { configurable, metadata })).notes);
console.log(JSON.stringify({ notes, received: store.received }));
