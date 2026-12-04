/**
 * The graphs U6, U11, U13 and U19 read from the server's stream and state.
 * `calls` makes one model call of the kind its input's `variant` names: `streamed`, `unstreamed` (streaming
 * disabled), `thinking_streamed`, `thinking_unstreamed`, `sdk` (Anthropic's SDK called directly, outside LangChain),
 * `openai` (ChatOpenAI, a provider other than Anthropic). `parallel` makes two calls at once sharing one cached prefix.
 * Thinking is adaptive: claude-haiku-5-5 refuses "enabled" (thinking-check.mjs).
 * Every model is built inside its node (D25); endpoints from ANTHROPIC_BASE_URL and OPENAI_BASE_URL.
 */
import Anthropic from "@anthropic-ai/sdk";
import { ChatAnthropic } from "@langchain/anthropic";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { Annotation, END, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { ChatOpenAI } from "@langchain/openai";

const MODEL = "claude-haiku-5-5";
const OPENAI_MODEL = "gpt-5-mini";
const QUESTION = "Name one colour, in one word.";
const SHARED_PREFIX = `You are a lighthouse keeper's assistant. ${"The keeper logs the weather, the ships and the lamp every hour. ".repeat(400)}`;
const clientOptions = { baseURL: process.env.ANTHROPIC_BASE_URL };

const CallState = Annotation.Root({ ...MessagesAnnotation.spec, variant: Annotation<string>(), answer: Annotation<string>() });

const chatOf = (variant: string) => {
  if (variant === "openai") return new ChatOpenAI({ model: OPENAI_MODEL, streamUsage: true, configuration: { baseURL: process.env.OPENAI_BASE_URL } });
  const thinking = variant.startsWith("thinking") ? { thinking: { type: "adaptive" } as unknown as { type: "enabled"; budget_tokens: number }, maxTokens: 2048 } : { maxTokens: 64 };
  return new ChatAnthropic({ model: MODEL, disableStreaming: variant.endsWith("unstreamed"), clientOptions, ...thinking });
};

export const calls = new StateGraph(CallState)
  .addNode("make_call", async (state) => {
    if (state.variant === "sdk") {
      const answer = await new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL }).messages.create({ model: MODEL, max_tokens: 64, messages: [{ role: "user", content: QUESTION }] });
      return { answer: answer.content[0].type === "text" ? answer.content[0].text : "" };
    }
    return { messages: [await chatOf(state.variant).invoke([new HumanMessage(QUESTION)])] };
  })
  .addEdge(START, "make_call")
  .compile();

const askWithSharedPrefix = (question: string) =>
  new ChatAnthropic({ model: MODEL, maxTokens: 16, clientOptions }).invoke([
    new SystemMessage({ content: [{ type: "text", text: SHARED_PREFIX, cache_control: { type: "ephemeral" } }] }),
    new HumanMessage(question),
  ]);

export const parallel = new StateGraph(CallState)
  .addNode("ask_left", async () => ({ messages: [await askWithSharedPrefix("Name one colour.")] }))
  .addNode("ask_right", async () => ({ messages: [await askWithSharedPrefix("Name one ship.")] }))
  .addEdge(START, "ask_left")
  .addEdge(START, "ask_right")
  .addEdge("ask_left", END)
  .addEdge("ask_right", END)
  .compile();
