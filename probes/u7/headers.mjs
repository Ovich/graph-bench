// U7, JS: what LangChain's ChatAnthropic sends (anthropic-version, anthropic-beta), per variant.
// Variants in PROBE_VARIANTS (comma-separated), model in PROBE_MODEL.
import Anthropic from "@anthropic-ai/sdk";
import { ChatAnthropic } from "@langchain/anthropic";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";

const MODEL = process.env.PROBE_MODEL ?? "claude-haiku-5-5";
const VARIANTS = (process.env.PROBE_VARIANTS ?? "plain,stream,betas,thinking,cache").split(",");
const cachedSystem = new SystemMessage({ content: [{ type: "text", text: "You answer in one short sentence.", cache_control: { type: "ephemeral" } }] });
const ask = [new HumanMessage("Name one colour.")];
const clientOptions = { baseURL: process.env.ANTHROPIC_BASE_URL };

const modelFor = (variant) => {
  if (variant === "betas") return new ChatAnthropic({ model: MODEL, maxTokens: 64, betas: ["interleaved-thinking-2025-05-14"], clientOptions });
  if (variant === "thinking") return new ChatAnthropic({ model: MODEL, maxTokens: 2048, thinking: { type: "enabled", budget_tokens: 1024 }, clientOptions });
  return new ChatAnthropic({ model: MODEL, maxTokens: 64, clientOptions });
};

for (const variant of VARIANTS) {
  const chat = modelFor(variant).withConfig({ runName: `js-${variant}` });
  if (variant === "sdk") await new Anthropic({ baseURL: process.env.ANTHROPIC_BASE_URL }).messages.create({ model: MODEL, max_tokens: 64, messages: [{ role: "user", content: "Name one colour." }] });
  else if (variant === "stream") for await (const _ of await chat.stream(ask));
  else if (variant === "cache") await chat.invoke([cachedSystem, ...ask]);
  else await chat.invoke(ask);
  console.log(`js ${variant} done`);
}
