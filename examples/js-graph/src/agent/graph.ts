/**
 * A synthetic agent for graph-bench to attach to: one model call (Haiku) that may call one tool,
 * `word_count`, then answers. The model is built inside the node, never when the graph loads, so
 * `langgraph dev` serves and lists this graph with no ANTHROPIC_API_KEY (graph-bench-grounding#D25).
 * A user text holding `five markers` sends five marked system blocks, one holding `mixed ttl` a 5 min block then a
 * 1 h one: the two requests the API refuses (graph-bench-cost-cache#D9).
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { AIMessage, BaseMessage, HumanMessage, SystemMessage } from "@langchain/core/messages";
import { RunnableConfig } from "@langchain/core/runnables";
import { tool } from "@langchain/core/tools";
import { StateGraph } from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { z } from "zod";
import { StateAnnotation } from "./state.js";

const HAIKU_MODEL = "claude-haiku-5-5";

const wordCount = tool(
  async ({ text }: { text: string }) =>
    String(text.split(/\s+/).filter(Boolean).length),
  {
    name: "word_count",
    description: "Count the words of a text.",
    schema: z.object({ text: z.string().describe("The text to count") }),
  },
);

type MarkerTtl = "5m" | "1h";
const markedBlockOf = (index: number, ttl: MarkerTtl) => ({
  type: "text" as const,
  text: `Marked block ${index + 1}.`,
  cache_control: { type: "ephemeral" as const, ttl },
});

/** The marked system blocks a user text asks for: five, or a 5 min then a 1 h one, else none. */
const askedMarkersOf = (messages: BaseMessage[]): SystemMessage[] => {
  const lastUserText = [...messages].reverse().find((message) => message instanceof HumanMessage)?.text ?? "";
  if (lastUserText.includes("five markers")) {
    return [new SystemMessage({ content: [0, 1, 2, 3, 4].map((index) => markedBlockOf(index, "5m")) })];
  }
  if (lastUserText.includes("mixed ttl")) {
    return [new SystemMessage({ content: [markedBlockOf(0, "5m"), markedBlockOf(1, "1h")] })];
  }
  return [];
};

const callModel = async (
  state: typeof StateAnnotation.State,
  config: RunnableConfig,
): Promise<typeof StateAnnotation.Update> => {
  const model = new ChatAnthropic({ model: HAIKU_MODEL, maxTokens: 512 }).bindTools([wordCount]);
  const reply = await model.invoke([...askedMarkersOf(state.messages), ...state.messages], config);
  return { messages: [reply] };
};

/** Goes to the tool when the model asked for it, else ends. */
export const route = (
  state: typeof StateAnnotation.State,
): "__end__" | "tools" => {
  const last = state.messages.at(-1);
  return last instanceof AIMessage && last.tool_calls?.length ? "tools" : "__end__";
};

const builder = new StateGraph(StateAnnotation)
  .addNode("callModel", callModel)
  .addNode("tools", new ToolNode([wordCount]))
  .addEdge("__start__", "callModel")
  .addConditionalEdges("callModel", route)
  .addEdge("tools", "callModel");

export const graph = builder.compile();

graph.name = "js-graph";
