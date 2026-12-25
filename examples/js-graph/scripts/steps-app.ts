// Runs `steps_js` in-process under the hook and prints LangGraph's own events of it, what the hook's step lines must say:
// two nodes in one step, one sent twice, an inner graph, one a node calls, a custom event, a list only added to and an id
// that reads like a key. Arguments:
//   fail=yes      its last node throws
//   loop=bare     the loop has no `tick` of its own to wrap, as a LangGraph to come may
//   text=<n>      a node writes a text of n characters twelve times over
import { Annotation, END, MemorySaver, Send, START, StateGraph } from "@langchain/langgraph";

const asked = Object.fromEntries(process.argv.slice(2).map((each) => each.split("=")));

const State = Annotation.Root({
  file: Annotation<string>(),
  text: Annotation<string>(),
  n: Annotation<number>(),
  notes: Annotation<{ id: string; said: string }[]>({ reducer: (held, added) => held.concat(added), default: () => [] }),
});
const said = (id: string) => ({ notes: [{ id, said: `${id} was here` }] });

const inner = new StateGraph(State)
  .addNode("think", () => said("think"))
  .addNode("answer", () => said("answer"))
  .addEdge(START, "think")
  .addEdge("think", "answer")
  .addEdge("answer", END)
  .compile({ name: "inner_js" });

const graph = new StateGraph(State)
  .addNode("plan", (state, config) => {
    config.writer?.({ progress: 1 });
    return { file: state.file, ...said("plan") };
  })
  .addNode("left", (state) => said(`left ${state.n}`))
  .addNode("right", () => said("right"))
  .addNode("inside", inner)
  .addNode("called", async () => ({ notes: (await inner.invoke({ n: 1 })).notes.slice(0, 1) }))
  .addNode("last", (state) => {
    if (asked.fail) throw new Error("it broke");
    return { n: (state.n ?? 0) + 1, text: String.fromCharCode(97 + (state.n ?? 0)).repeat(Number(asked.text ?? 1)) };
  })
  .addEdge(START, "plan")
  .addConditionalEdges("plan", () => [new Send("left", { n: 1 }), new Send("left", { n: 2 }), "right"], ["left", "right"])
  .addEdge("left", "inside")
  .addEdge("inside", "called")
  .addEdge("called", "last")
  .addConditionalEdges("last", (state) => (asked.text && (state.n ?? 0) < 12 ? "last" : END), ["last", END])
  .compile({ name: "steps_js", checkpointer: new MemorySaver() });

if (asked.loop === "bare") {
  const proto = Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf(graph)));
  const { _runLoop } = proto;
  proto._runLoop = function (params: { loop: object }) {
    const { loop } = params;
    const bare = new Proxy(loop, { get: (on, key) => (key === "tick" ? undefined : Reflect.get(on, key, on)) });
    return _runLoop.call(this, { ...params, loop: bare }).catch(() => _runLoop.call(this, params));
  };
}

const events: unknown[] = [];
let error: string | undefined;
try {
  const given = { file: "0123456789abcdef0123456789abcdef", notes: [{ id: "given", said: "hello" }] };
  const options = { configurable: { thread_id: "T1" }, streamMode: ["debug" as const, "custom" as const], subgraphs: true as const };
  for await (const [namespace, mode, event] of await graph.stream(given, options)) events.push({ namespace, mode, event });
} catch (thrown) {
  error = (thrown as Error).message;
}
console.log(JSON.stringify({ events: asked.text ? [] : events, error }));
