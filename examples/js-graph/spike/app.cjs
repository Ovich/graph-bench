const { StateGraph, Annotation, START, END, InMemoryStore, getStore } = require("@langchain/langgraph");
(async () => {
  const store = new InMemoryStore();
  await store.put(["documents", "u1"], "doc-1", { text: "cjs" });
  const S = Annotation.Root({ userId: Annotation() });
  const g = new StateGraph(S).addNode("read", async (s) => { await getStore().get(["documents", s.userId], "doc-1"); await getStore().put(["out", s.userId], "k", { v: 1 }); return {}; })
    .addEdge(START, "read").addEdge("read", END).compile({ name: "cjs_graph", store });
  await g.invoke({ userId: "u1" });
  console.log("cjs done");
})();
