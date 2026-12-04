/**
 * A research flow for graph-bench's Calls tool (graph-bench-calls#D25): `plan` (one model call) → `fanout` `Send`s to
 * `research`, a compiled subgraph of one node `think` (one call each, in parallel, each writing one custom event
 * `{"researching": <part>}`) → `write` (one call) → end. Each call carries a long system prompt of its own, marked
 * `cache_control` (graph-bench-cost-cache#D9): `plan` 1 h, `think` 5 min (one text shared by both calls, so two parallel
 * calls write it twice), `write` 5 min; each holds the run's topic and this example's language, so two runs share a
 * prefix only on the same topic in JavaScript. Nested, parallel and cached calls; the model is built inside each node,
 * so the graph lists with no key.
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { SystemMessage, HumanMessage } from "@langchain/core/messages";
import { END, LangGraphRunnableConfig, Send, START, StateGraph } from "@langchain/langgraph";
import { registry } from "@langchain/langgraph/zod";
import { z } from "zod";

const HAIKU_MODEL = "claude-haiku-5-5";
const modelOf = () => new ChatAnthropic({ model: HAIKU_MODEL, maxTokens: 256 });

const EXAMPLE_LANGUAGE = "JavaScript";
/** Each prompt's length: well over twice Haiku 5.5's minimum cacheable prompt (512 tokens), at characters ÷ 4. */
const SYSTEM_PROMPT_MIN_CHARS = 12_000;

/** A long system prompt of a node's own, holding the topic and the language, repeated to its size. */
const systemPromptOf = (role: string, topic: string): string => {
  const head = `You are the ${role} of a research written in ${EXAMPLE_LANGUAGE} on the topic "${topic}".\n`;
  const rules = Array.from(
    { length: 12 },
    (_, index) =>
      `${index + 1}. As the ${role} on "${topic}" (${EXAMPLE_LANGUAGE}), keep to what the topic asks; say each point once, plainly, with its reason.`,
  ).join("\n");
  let prompt = head;
  while (prompt.length < SYSTEM_PROMPT_MIN_CHARS) prompt += `${rules}\n`;
  return prompt;
};

type CacheTtl = "5m" | "1h";
const markedSystemOf = (role: string, topic: string, ttl: CacheTtl) =>
  new SystemMessage({
    content: [{ type: "text", text: systemPromptOf(role, topic), cache_control: { type: "ephemeral", ttl } }],
  });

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

const PartState = z.object({ researchTopic: z.string(), part: z.string(), notes: gatheredNotes });

const research = new StateGraph(PartState)
  .addNode("think", async (state, config: LangGraphRunnableConfig) => {
    config.writer?.({ researching: state.part });
    const system = markedSystemOf("part researcher", state.researchTopic, "5m");
    const reply = await modelOf().invoke([system, new HumanMessage(`Research this part: ${state.part}`)], config);
    return { notes: [textOf(reply.content)] };
  })
  .addEdge(START, "think")
  .addEdge("think", END)
  .compile();

export const graph = new StateGraph(ResearchState, { input: ResearchInput })
  .addNode("plan", async (state, config) => {
    const system = markedSystemOf("planner", state.topic, "1h");
    const reply = await modelOf().invoke([system, new HumanMessage(`Outline ${state.fanout} parts of: ${state.topic}`)], config);
    return { outline: textOf(reply.content) };
  })
  .addNode("research", research)
  .addNode("write", async (state, config) => {
    const system = markedSystemOf("report writer", state.topic, "5m");
    const reply = await modelOf().invoke([system, new HumanMessage(`Notes:\n${state.notes.join("\n")}`)], config);
    return { report: textOf(reply.content) };
  })
  .addEdge(START, "plan")
  .addConditionalEdges(
    "plan",
    (state) => Array.from({ length: state.fanout }, (_, index) => new Send("research", { researchTopic: state.topic, part: `${state.topic} · part ${index + 1}` })),
    ["research"],
  )
  .addEdge("research", "write")
  .addEdge("write", END)
  .compile();

graph.name = "research_js";
