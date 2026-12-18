/**
 * A routed flow for graph-bench's node replay: `route` (no model call) sends the run on with
 * `Command({ goto: "reply", update })`, no edge leaving it, so a state written as `route` runs next nothing;
 * `reply` (one model call) → `check` (one model call) → end. The model is built inside each node, so the graph lists
 * with no key.
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { HumanMessage } from "@langchain/core/messages";
import { Command, END, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";

const HAIKU_MODEL = "claude-haiku-5-5";
const modelOf = () => new ChatAnthropic({ model: HAIKU_MODEL, maxTokens: 128 });

const textOf = (content: unknown): string => (typeof content === "string" ? content : JSON.stringify(content));

const RoutedInput = z.object({
  topic: z.string().default("graph-bench").describe("What the question is about"),
});

const RoutedState = RoutedInput.extend({
  question: z.string().optional(),
  answer: z.string().optional(),
  verdict: z.string().optional(),
});

export const graph = new StateGraph(RoutedState, { input: RoutedInput })
  .addNode(
    "route",
    (state) => new Command({ goto: "reply", update: { question: `What is ${state.topic}?` } }),
    { ends: ["reply"] },
  )
  .addNode("reply", async (state, config) => {
    const message = await modelOf().invoke([new HumanMessage(`Answer: ${state.question}`)], config);
    return { answer: textOf(message.content) };
  })
  .addNode("check", async (state, config) => {
    const message = await modelOf().invoke([new HumanMessage(`Check this answer: ${state.answer}`)], config);
    return { verdict: textOf(message.content) };
  })
  .addEdge(START, "route")
  .addEdge("reply", "check")
  .addEdge("check", END)
  .compile();

graph.name = "routed_js";
