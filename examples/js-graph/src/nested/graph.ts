/**
 * A nested graph for graph-bench's state views, run with no model key (graph-bench-state#D25):
 * `intake` → a `refine` subgraph compiled with its own checkpoints (`outline` → `polish`) → `finish`.
 * Its state holds a list of objects keyed by `id` (appended), an object rewritten whole, a string and
 * an enum, and always matches its declared shape.
 */
import { END, START, StateGraph } from "@langchain/langgraph";
import { registry } from "@langchain/langgraph/zod";
import { z } from "zod";

const Requirement = z.object({ id: z.string(), text: z.string() });

const requirements = z
  .array(Requirement)
  .register(registry, {
    reducer: { fn: (held: z.infer<typeof Requirement>[], added: z.infer<typeof Requirement>[]) => held.concat(added) },
    default: () => [],
  });

const NestedInput = z.object({ topic: z.string().default("graph-bench").describe("What the document is about") });

const NestedState = NestedInput.extend({
  stage: z.enum(["new", "refining", "done"]).optional(),
  requirements,
  document: z.object({ title: z.string(), version: z.number().int() }).optional(),
});

type NestedRun = z.infer<typeof NestedState>;

const refine = new StateGraph(NestedState)
  .addNode("outline", (state: NestedRun) => ({
    requirements: [
      { id: "r1", text: `Explain ${state.topic}` },
      { id: "r2", text: "Keep it short" },
    ],
    document: { title: `About ${state.topic}`, version: 1 },
  }))
  .addNode("polish", (state: NestedRun) => ({
    requirements: [{ id: "r3", text: "Cite the source" }],
    document: { title: `About ${state.topic}, polished`, version: (state.document?.version ?? 0) + 1 },
  }))
  .addEdge(START, "outline")
  .addEdge("outline", "polish")
  .addEdge("polish", END)
  .compile({ checkpointer: true });

export const graph = new StateGraph(NestedState, { input: NestedInput })
  .addNode("intake", (state: NestedRun) => ({ topic: state.topic || "graph-bench", stage: "refining" as const }))
  .addNode("refine", refine)
  .addNode("finish", () => ({ stage: "done" as const }))
  .addEdge(START, "intake")
  .addEdge("intake", "refine")
  .addEdge("refine", "finish")
  .addEdge("finish", END)
  .compile();

graph.name = "nested_js";
