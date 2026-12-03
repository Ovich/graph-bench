// Reads one run's stream capture (<case>.stream.jsonl from u19/run.mjs) and its state, and prints what a reader of
// the stream alone sees of each model call: the messages-tuple chunks (how many carry content, of which block types,
// the first and last arrival), the events mode's on_chat_model_start / _stream / _end per call (arrival times, the
// usage at the end), and the usage and model names the state keeps. usage: bun probes/lib/stream-summary.mjs <stem>
import { existsSync, readFileSync } from "node:fs";

const stem = process.argv[2].replace(/\.stream\.jsonl$/, "");
const events = readFileSync(`${stem}.stream.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
const counts = {};
for (const e of events) counts[e.event] = (counts[e.event] ?? 0) + 1;
console.log(`${stem.split(/[\/]/).slice(-3).join("/")}\n  events: ${JSON.stringify(counts)}`);

const blockTypesOf = (content) => (typeof content === "string" ? (content ? ["text"] : []) : (content ?? []).map((b) => b.type));
const messageChunks = events.filter((e) => e.event === "messages").map((e) => ({ t: e.t, message: e.data[0], meta: e.data[1] }));
const withContent = messageChunks.filter((c) => blockTypesOf(c.message.content).length);
if (messageChunks.length) {
  const types = [...new Set(withContent.flatMap((c) => blockTypesOf(c.message.content)))];
  console.log(`  messages: ${messageChunks.length} chunks, ${withContent.length} with content (${types.join(",")}), first content at ${withContent[0]?.t ?? "-"} ms, last chunk at ${messageChunks.at(-1).t} ms; types ${[...new Set(messageChunks.map((c) => c.message.type))].join(",")}; usage on chunk(s): ${messageChunks.filter((c) => c.message.usage_metadata).map((c) => JSON.stringify(c.message.usage_metadata)).join(" | ") || "none"}`);
  const firstThinking = withContent.find((c) => blockTypesOf(c.message.content).includes("thinking"));
  const firstText = withContent.find((c) => blockTypesOf(c.message.content).includes("text"));
  if (firstThinking) console.log(`  thinking chunk first at ${firstThinking.t} ms, text first at ${firstText?.t ?? "-"} ms`);
}

const modelEvents = events.filter((e) => e.event === "events" && /chat_model|llm/.test(e.data?.event ?? ""));
const byRun = new Map();
for (const e of modelEvents) {
  const held = byRun.get(e.data.run_id) ?? { name: e.data.name, node: e.data.metadata?.langgraph_node, start: null, streams: [], end: null };
  if (e.data.event.endsWith("_start")) held.start = e.t;
  if (e.data.event.endsWith("_stream")) held.streams.push(e.t);
  if (e.data.event.endsWith("_end")) { held.end = e.t; held.usage = e.data.data?.output?.usage_metadata ?? e.data.data?.output?.kwargs?.usage_metadata; held.ls = Object.fromEntries(Object.entries(e.data.metadata ?? {}).filter(([k]) => k.startsWith("ls_"))); }
  byRun.set(e.data.run_id, held);
}
for (const [runId, call] of byRun) console.log(`  events call ${call.name} (node ${call.node}, run ${String(runId).slice(0, 8)}): start ${call.start} ms, ${call.streams.length} stream events (first ${call.streams[0] ?? "-"}, last ${call.streams.at(-1) ?? "-"}), end ${call.end} ms; usage ${JSON.stringify(call.usage)}; ${JSON.stringify(call.ls)}`);
if (!byRun.size) console.log("  events: no chat model event");

if (existsSync(`${stem}.state.json`)) {
  const state = JSON.parse(readFileSync(`${stem}.state.json`, "utf8")).values;
  for (const m of (state.messages ?? []).filter((m) => m.type === "ai")) console.log(`  state ai ${m.id}: usage_metadata ${JSON.stringify(m.usage_metadata)}; model ${m.response_metadata?.model_name ?? m.response_metadata?.model ?? "-"}; content ${JSON.stringify(blockTypesOf(m.content))}`);
  if (state.answer !== undefined) console.log(`  state answer: ${JSON.stringify(state.answer)} (no message, no usage)`);
}
