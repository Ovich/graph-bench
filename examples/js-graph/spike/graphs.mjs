import { StateGraph, Annotation, START, END, InMemoryStore, getStore } from "@langchain/langgraph";

const State = Annotation.Root({ userId: Annotation(), notes: Annotation({ reducer: (a, b) => [...(a ?? []), ...b], default: () => [] }) });

// nested graph invoked explicitly inside a node
export const profileReading = new StateGraph(State)
  .addNode("read_note", async (s) => {
    const store = getStore();
    const note = await store.get(["profile", s.userId], "note");
    await store.put(["profile_writes", s.userId], "w-1", { field: "team", text: `from note ${note?.value?.text ?? "none"}` });
    return { notes: ["inner read"] };
  })
  .addEdge(START, "read_note").addEdge("read_note", END)
  .compile({ name: "profile_reading" });

// a subgraph added as a node
const softSkills = new StateGraph(State)
  .addNode("skills_listed", async (s, config) => {
    const found = await config.store.get(["soft_skills", s.userId], "list");
    return { notes: [`skills ${found ? "found" : "nothing"}`] };
  })
  .addEdge(START, "skills_listed").addEdge("skills_listed", END)
  .compile({ name: "soft_skills_read" });

export function intakeWith(store) {
  return new StateGraph(State)
    .addNode("document_read", async (s) => {
      const store = getStore();
      const docs = await store.search(["documents", s.userId], { limit: 50 });
      const one = await store.get(["documents", s.userId], "doc-118");
      return { notes: [`docs ${docs.length}, doc-118 ${one ? "yes" : "no"}`] };
    })
    .addNode("gather", async (s) => {
      const out = await profileReading.invoke({ userId: s.userId });
      return { notes: [`gathered ${out.notes.length}`] };
    })
    .addNode("skills", softSkills)
    .addNode("profile_written", async (s) => {
      const store = getStore();
      await store.put(["profile_writes", s.userId], "w-2", { field: "result", text: "Cut picking errors" });
      await store.delete(["profile_writes", s.userId], "w-0");
      let listed;
      try { listed = await store.listNamespaces({ prefix: ["profile_writes"] }); } catch (e) { listed = `listNamespaces failed: ${e.message.split("\n")[0]}`; }
      return { notes: [`listed ${JSON.stringify(listed)}`] };
    })
    .addEdge(START, "document_read").addEdge("document_read", "gather").addEdge("gather", "skills")
    .addEdge("skills", "profile_written").addEdge("profile_written", END)
    .compile({ name: "intake", store });
}

export async function appStore() {
  const store = new InMemoryStore();
  await store.put(["documents", "u1"], "doc-118", { name: "cv.pdf", text: "Warehouse lead" });
  await store.put(["documents", "u1"], "doc-119", { name: "letter.pdf", text: "Dear" });
  await store.put(["documents", "u2"], "doc-200", { name: "other user", text: "x" });
  await store.put(["profile", "u1"], "note", { text: "likes logistics" });
  await store.put(["profile_writes", "u1"], "w-0", { field: "duty", text: "Stocked shelves" });
  return store;
}
