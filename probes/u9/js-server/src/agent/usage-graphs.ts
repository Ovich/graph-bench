/**
 * U9's graphs: what a graph keeps in state of each model call's usage, with the server alone (no traces).
 * `chat` appends the model's AIMessage to the messages; `parsed` keeps only the structured answer. The model is built
 * inside the node (D25), its endpoint from ANTHROPIC_BASE_URL.
 */
import { ChatAnthropic } from "@langchain/anthropic";
import { SystemMessage } from "@langchain/core/messages";
import { Annotation, MessagesAnnotation, START, StateGraph } from "@langchain/langgraph";
import { z } from "zod";

const MODEL = "claude-haiku-5-5";
const cachedSystem = new SystemMessage({ content: [{ type: "text", text: "You answer in one short sentence.", cache_control: { type: "ephemeral" } }] });
const modelOf = () => new ChatAnthropic({ model: MODEL, maxTokens: 64, clientOptions: { baseURL: process.env.ANTHROPIC_BASE_URL } });

export const chat = new StateGraph(MessagesAnnotation)
  .addNode("ask_model", async (state) => ({ messages: [await modelOf().invoke([cachedSystem, ...state.messages])] }))
  .addEdge(START, "ask_model")
  .compile();

const ParsedState = Annotation.Root({ question: Annotation<string>(), answer: Annotation<string>() });
export const parsed = new StateGraph(ParsedState)
  .addNode("ask_parsed", async (state) => {
    const answer = await modelOf().withStructuredOutput(z.object({ answer: z.string() }), { name: "Answer" }).invoke(state.question);
    return { answer: answer.answer };
  })
  .addEdge(START, "ask_parsed")
  .compile();
