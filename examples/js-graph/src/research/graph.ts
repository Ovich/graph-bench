/**
 * A research flow for graph-bench's Calls tool (graph-bench-calls#D25): `plan` (one model call) → `fanout` `Send`s to
 * `research`, a compiled subgraph of one node `think` (one call each, in parallel, each writing one custom event
 * `{"researching": <part>}`) → `write` (one call, its system prompt marked `cache_control`) → end.
 * Nested, parallel and cached calls; the model is built inside each node, so the graph lists with no key.
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { END, LangGraphRunnableConfig, Send, START, StateGraph } from "@langchain/langgraph";
import { registry } from "@langchain/langgraph/zod";
import { z } from "zod";

const HAIKU_MODEL = "claude-haiku-5-5";
const modelOf = () => new ChatAnthropic({ model: HAIKU_MODEL, maxTokens: 256 });

const textOf = (content: unknown): string => (typeof content === "string" ? content : JSON.stringify(content));

const ResearchInput = z.object({
  topic: z.string().default("graph-bench").describe("What to research"),
  fanout: z.number().int().min(1).default(2).describe("How many parts are researched in parallel"),
});

const gatheredNotes = z
  .array(z.string())
  .register(registry, { reducer: { fn: (held: string[], added: string[]) => held.concat(added) }, default: () => [] });

const ResearchState = ResearchInput.extend({
  outline: z.string().optional(),
  notes: gatheredNotes,
  report: z.string().optional(),
});

const PartState = z.object({ part: z.string(), notes: gatheredNotes });

const research = new StateGraph(PartState)
  .addNode("think", async (state, config: LangGraphRunnableConfig) => {
    config.writer?.({ researching: state.part });
    const reply = await modelOf().invoke([new HumanMessage(`Research this part: ${state.part}`)], config);
    return { notes: [textOf(reply.content)] };
  })
  .addEdge(START, "think")
  .addEdge("think", END)
  .compile();

export const graph = new StateGraph(ResearchState, { input: ResearchInput })
  .addNode("plan", async (state, config) => {
    const reply = await modelOf().invoke([new HumanMessage(`Outline ${state.fanout} parts of: ${state.topic}`)], config);
    return { outline: textOf(reply.content) };
  })
  .addNode("research", research)
  .addNode("write", async (state, config) => {
    const system = new SystemMessage({
      content: [{ type: "text", text: "You write a short report from research notes.", cache_control: { type: "ephemeral" } }],
    });
    const reply = await modelOf().invoke([system, new HumanMessage(`Notes:\n${state.notes.join("\n")}`)], config);
    return { report: textOf(reply.content) };
  })
  .addEdge(START, "plan")
  .addConditionalEdges(
    "plan",
    (state) => Array.from({ length: state.fanout }, (_, index) => new Send("research", { part: `${state.topic} · part ${index + 1}` })),
    ["research"],
  )
  .addEdge("research", "write")
  .addEdge("write", END)
  .compile();

graph.name = "research_js";
