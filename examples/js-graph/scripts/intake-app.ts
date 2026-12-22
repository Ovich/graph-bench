// Runs intake_js in-process, as an app does (store-capture §12): an app's InMemoryStore filled for two users, the graph
// invoked, one JSON line printed (each run's notes, the app store's profile_writes keys after). Arguments, each optional:
//   naming=compiled|metadata|unnamed   how the graph is named: compile({ name }), metadata.graph_id, or neither
//   invocations=<n>                    invokes it n times, one after the other
//   replays=<id>,<id>…                 invokes it once per id at once, each with metadata.gbench_replay=<id>
//   documents=<n>                      adds n documents of another user to the shared namespace
//   lookup=<url> database=<host:port>  reads outside the store from a node
//   meddle=1                           another writer changes the profile note between the run's two reads of it
//   thread=<id>                        runs on that thread_id, reading the offer kept under it (an offer graph's shape)
import { InMemoryStore } from "@langchain/langgraph";
import { intakeWith } from "../src/intake/graph.ts";

const asked = Object.fromEntries(process.argv.slice(2).map((each) => each.split("=")));
/** A store another writer changes under the run: the profile note reads otherwise the second time it is read. */
class MeddledStore extends InMemoryStore {
  noteReads = 0;
  getOperation(op: { namespace: string[]; key: string }) {
    // @ts-expect-error: overrides InMemoryStore's private read, as a test double
    const item = super.getOperation(op);
    if (!item || op.key !== "note") return item;
    this.noteReads += 1;
    return this.noteReads > 1 ? { ...item, value: { text: "changed by another writer" } } : item;
  }
}
const store = asked.meddle ? new MeddledStore() : new InMemoryStore();
await store.put(["documents", "u1"], "doc-118", { owner: "u1", kind: "cv", text: "Warehouse lead, Lidl Sion" });
await store.put(["documents", "u1"], "doc-119", { owner: "u1", kind: "letter", text: "Dear team" });
await store.put(["documents", "u2"], "doc-200", { owner: "u2", kind: "cv", text: "Nurse" });
for (let n = 0; n < Number(asked.documents ?? 0); n += 1)
  await store.put(["documents", "u2"], `bulk-${n}`, { owner: "u2", kind: "note", text: `note ${n}` });
await store.put(["profile", "u1"], "note", { text: "likes logistics" });
if (asked.thread) await store.put(["profile", "thread", asked.thread], "offer", { role: "Warehouse lead" });
await store.put(["profile_writes", "u1"], "w-0", { field: "duty", text: "Stocked shelves" });
await store.put(["profile_writes", "u1"], "w-1", { field: "team", text: "Led a team" });

const naming = asked.naming ?? "compiled";
const graph = intakeWith({ store, name: naming === "compiled" ? "intake_js" : "LangGraph" });
const input = {
  userId: "u1",
  lookup: asked.lookup,
  database: asked.database,
  ...(asked.thread ? { threadOffer: true } : {}),
  ...(asked.meddle ? { noteRereads: true } : {}),
};
const metadata = naming === "metadata" ? { graph_id: "intake_js" } : {};
const configurable = asked.thread ? { thread_id: asked.thread } : {};
const notes: string[][] = [];
if (asked.replays)
  for (const out of await Promise.all(
    asked.replays.split(",").map((replay: string) => graph.invoke(input, { configurable, metadata: { ...metadata, gbench_replay: replay } })),
  ))
    notes.push(out.notes);
else
  for (let n = 0; n < Number(asked.invocations ?? 1); n += 1) notes.push((await graph.invoke(input, { configurable, metadata })).notes);
const kept = await store.search(["profile_writes", "u1"]);
console.log(JSON.stringify({ notes, appStore: kept.map((item) => item.key).sort() }));
