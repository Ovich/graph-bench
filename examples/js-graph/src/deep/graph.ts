/**
 * A step two subgraph levels down, for graph-bench's step replay at any depth: `intake` → a `chapter` subgraph
 * (`plan` → a `section` subgraph (`write`, one model call)) → `finish`. Each subgraph keeps its own checkpoints. The
 * model is built inside the node, so the graph lists with no key.
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { HumanMessage } from "@langchain/core/messages";
import { END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";

const HAIKU_MODEL = "claude-haiku-5-5";

const DeepInput = z.object({ topic: z.string().default("graph-bench").describe("What the chapter is about") });

const DeepState = DeepInput.extend({
  outline: z.string().optional(),
  text: z.string().optional(),
  done: z.boolean().optional(),
});

const section = new StateGraph(DeepState)
  .addNode("write", async (state, config) => {
    const model = new ChatAnthropic({ model: HAIKU_MODEL, maxTokens: 128 });
    const message = await model.invoke([new HumanMessage(`Write the section: ${state.outline}`)], config);
    return { text: typeof message.content === "string" ? message.content : JSON.stringify(message.content) };
  })
  .addEdge(START, "write")
  .addEdge("write", END)
  .compile({ checkpointer: true });

const chapter = new StateGraph(DeepState)
  .addNode("plan", (state) => ({ outline: `One section on ${state.topic}` }))
  .addNode("section", section)
  .addEdge(START, "plan")
  .addEdge("plan", "section")
  .addEdge("section", END)
  .compile({ checkpointer: true });

export const graph = new StateGraph(DeepState, { input: DeepInput })
  .addNode("intake", (state) => ({ topic: state.topic || "graph-bench" }))
  .addNode("chapter", chapter)
  .addNode("finish", () => ({ done: true }))
  .addEdge(START, "intake")
  .addEdge("intake", "chapter")
  .addEdge("chapter", "finish")
  .addEdge("finish", END)
  .compile();

graph.name = "deep_js";
