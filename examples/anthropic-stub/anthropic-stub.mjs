// The examples' stand-in for Anthropic's Messages API (graph-bench-calls#D24, graph-bench-cost-cache#D9): the examples
// are served against it with ANTHROPIC_BASE_URL (Python: ANTHROPIC_API_URL) pointing here and
// ANTHROPIC_API_KEY=stub-not-a-key, so they make model calls with no key. graph-bench never knows it exists: it is the
// examples' own, and it reads nothing of the workspace.
//
// Answers, in this order: a user text holding "refuse this call" -> 400 invalid_request_error; an empty text block
// in system or messages -> 400 with the API's words (call-labs#D38); more than four
// cache_control blocks, or a 1 h marker after a 5 min one -> 400 with the API's own words; a request carrying tools
// whose last message is a user's text -> tool_use of the first tool, input {"text": <that text>}; otherwise a short text.
// Verifier modes (T136b), by a trigger in the last user text: "[rate-limit]" -> 429 rate_limit_error with retry-after
// STUB_RETRY_AFTER_S (1) every time; "[rate-limit-once]" -> that 429 for the first send of a body, then its answer;
// "[slow]" -> its answer held STUB_SLOW_MS (5000) before the first byte; "[vary]" (T136d) -> a text answer that depends
// on the prompt: its words and a stable quality derive from a hash of the instruction (the system text, and the last
// user text up to its first ": "), the quality moved by a jitter of at most STUB_VARY_JITTER (0.03) drawn per send of
// the same body, so replays of one version differ a little. The answer reads "The stand-in's <tag> answer, quality
// <0.00-1.00>." (the dev field's scripted judge picks by that quality).
//
// Its cache, as the API's: a marked prefix (the request's blocks in tools, system, messages order up to each
// cache_control) is written when no readable entry holds it and read when one does. An entry becomes readable at its
// writer's message_start, which is held STUB_FIRST_MS after the send, so two calls sent within that time both write
// (a parallel double write). It lives 5 min, or 1 h for a ttl "1h" marker, from each send that carried it. A prefix
// below STUB_CACHE_MIN tokens is not cached; tokens are counted as characters / 4. The cache lives in this process: a
// restart empties it, and so does POST /_stub/reset.
//
// The wire as the real API's (examples/anthropic-stub/real-shapes/): input_tokens is the input neither read nor
// written; message_start carries the whole input usage with the write's split, message_delta the input counts again
// with the output and no split (so Python's streamed LangChain reports no split), the unstreamed message all of it.
// inference_geo is "global", or STUB_GEO when set ("us").
//
// usage: node examples/anthropic-stub/anthropic-stub.mjs <port> [capture-dir]
// ready line (stdout): "anthropic stand-in listening on 127.0.0.1:<port>"
// With a capture-dir, one line per request is appended to <capture-dir>/calls.jsonl, its tools as sent; the key is
// logged only as "present" or "absent", never its value.
//
// input_tokens is held (call-labs#D28): each block's content, cache_control stripped and a string content as one
// text block, over tools, system and messages, characters / 4; a call and a lab's send of the same body count alike.
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";

const [portArg, captureDir] = process.argv.slice(2);
if (!portArg) {
  console.error("usage: node anthropic-stub.mjs <port> [capture-dir]");
  process.exit(2);
}
const FIRST_MS = Number(process.env.STUB_FIRST_MS ?? 300);
const TOKEN_MS = Number(process.env.STUB_TOKEN_MS ?? 40);
// Copied from the price table's cache_min_tokens for claude-haiku-5-5 (Anthropic's prompt caching docs, read
// 2026-12-04): a copy, since the stand-in reads nothing of the workspace.
const CACHE_MIN_TOKENS = Number(process.env.STUB_CACHE_MIN ?? 512);
const INFERENCE_GEO = process.env.STUB_GEO ?? "global";
const CHARS_PER_TOKEN = 4;
const MARKERS_MAX = 4;
const TTL_MS = { "5m": 5 * 60_000, "1h": 60 * 60_000 };
const REFUSAL_PHRASE = "refuse this call";
const RATE_LIMIT_TRIGGER = "[rate-limit]";
const RATE_LIMIT_ONCE_TRIGGER = "[rate-limit-once]";
const SLOW_TRIGGER = "[slow]";
const RETRY_AFTER_S = Number(process.env.STUB_RETRY_AFTER_S ?? 1);
const SLOW_MS = Number(process.env.STUB_SLOW_MS ?? 5000);
const VARY_TRIGGER = "[vary]";
const VARY_JITTER = Number(process.env.STUB_VARY_JITTER ?? 0.03);
/** How often each body was answered in "[vary]": its next send draws the next jitter. */
const variedSends = new Map();
/** The bodies already rate-limited once, by their hash: their next send is answered. */
const limitedOnce = new Set();
const ANSWER_TOKENS = ["The", " stand-in", " answers", " in", " six", " tokens."];
const TOOL_USE_OUTPUT_TOKENS = 12;
// What the real API sends beside the counts (real-shapes/): a request asking no thinking and no effort gets 0 thinking tokens.
const SERVICE_FIELDS = { service_tier: "standard", inference_geo: INFERENCE_GEO, speed: "standard" };
const THINKING_TOKENS = 5;
const outputDetailsOf = (request) => ({ output_tokens_details: { thinking_tokens: thinkingTokensOf(request) } });
if (captureDir) mkdirSync(captureDir, { recursive: true });

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const textsOf = (content) =>
  typeof content === "string" ? [content] : (content ?? []).filter((block) => block.type === "text").map((block) => block.text);

const userTextsOf = (request) => (request.messages ?? []).filter((message) => message.role === "user").flatMap((message) => textsOf(message.content));

/** The last message's own text when it is a user's text (not a tool result), else null. */
const lastUserTextOf = (request) => {
  const last = request.messages?.at(-1);
  if (last?.role !== "user") return null;
  if (Array.isArray(last.content) && last.content.some((block) => block.type === "tool_result")) return null;
  const texts = textsOf(last.content);
  return texts.length ? texts.join("\n") : null;
};

/** The request's blocks in the API's order (tools, system, messages), each with its path and its marker's ttl. */
const blocksOf = (request) => {
  const blocks = [];
  const add = (path, block) => {
    const { cache_control: marker, ...content } = block;
    blocks.push({ path, content, ttl: marker ? (marker.ttl ?? "5m") : null });
  };
  (request.tools ?? []).forEach((tool, index) => add(`tools.${index}`, tool));
  if (typeof request.system === "string") add("system", { type: "text", text: request.system });
  else (request.system ?? []).forEach((block, index) => add(`system.${index}`, block));
  (request.messages ?? []).forEach((message, index) => {
    if (typeof message.content === "string") add(`messages.${index}.content`, { type: "text", text: message.content, role: message.role });
    else (message.content ?? []).forEach((block, at) => add(`messages.${index}.content.${at}`, { ...block, role: message.role }));
  });
  return blocks;
};

const tokensOf = (content) => Math.ceil(JSON.stringify(content).length / CHARS_PER_TOKEN);

/** The API's refusal of the request's markers, in its own words, or null. */
const markerRefusalOf = (blocks) => {
  const marked = blocks.filter((block) => block.ttl);
  if (marked.length > MARKERS_MAX) return `A maximum of ${MARKERS_MAX} blocks with cache_control may be provided. Found ${marked.length}.`;
  const firstFiveMin = marked.findIndex((block) => block.ttl === "5m");
  const lateHour = firstFiveMin < 0 ? undefined : marked.slice(firstFiveMin).find((block) => block.ttl === "1h");
  if (!lateHour) return null;
  return `${lateHour.path}.cache_control.ttl: a ttl='1h' cache_control block must not come after a ttl='5m' cache_control block. Note that blocks are processed in the following order: \`tools\`, \`system\`, \`messages\`.`;
};

/** The API's refusal of an empty text block (D38), in its own words, or null. */
const emptyTextRefusalOf = (request) => {
  const isEmptyText = (block) => block?.type === "text" && block.text === "";
  if (Array.isArray(request.system) && request.system.some(isEmptyText)) return "system: text content blocks must be non-empty";
  const inMessages = (request.messages ?? []).some((message) => Array.isArray(message.content) && message.content.some(isEmptyText));
  return inMessages ? "messages: text content blocks must be non-empty" : null;
};

const answerOf = (request, blocks) => {
  if (userTextsOf(request).some((text) => text.includes(REFUSAL_PHRASE))) {
    return { kind: "refusal", message: `The stand-in refuses a request holding "${REFUSAL_PHRASE}".` };
  }
  const emptyText = emptyTextRefusalOf(request);
  if (emptyText) return { kind: "refusal", message: emptyText };
  const markerRefusal = markerRefusalOf(blocks);
  if (markerRefusal) return { kind: "refusal", message: markerRefusal };
  const userText = lastUserTextOf(request);
  if (userText?.includes(RATE_LIMIT_ONCE_TRIGGER)) {
    const body = createHash("sha256").update(JSON.stringify(request)).digest("hex");
    if (!limitedOnce.has(body)) {
      limitedOnce.add(body);
      return { kind: "rate-limited" };
    }
  } else if (userText?.includes(RATE_LIMIT_TRIGGER)) return { kind: "rate-limited" };
  if (userText?.includes(REFUSE_TRIGGER)) return { kind: "refused-midway" };
  if (request.tools?.length && userText !== null) return { kind: "tool_use", tool: request.tools[0].name, input: { text: userText } };
  if (userText?.includes(VARY_TRIGGER)) return { kind: "text", tokens: variedTokensOf(request, userText) };
  return { kind: "text" };
};

const hashOf = (text) => createHash("sha256").update(text).digest("hex");
/** A text's hash as a number in [0, 1). */
const unitOf = (text) => Number.parseInt(hashOf(text).slice(0, 8), 16) / 2 ** 32;

/** What "[vary]" answers by: the system text, and the last user text up to its first ": " (the examples' prompts read
 * "<instruction>: <the case's material>"). */
const instructionOf = (request, userText) => {
  const colon = userText.indexOf(": ");
  return `${textsOf(request.system).join("\n")}\n${colon < 0 ? userText : userText.slice(0, colon)}`;
};

/** "[vary]"'s answer: its tag and quality from the instruction, the quality jittered by this body's send count. */
const variedTokensOf = (request, userText) => {
  const instruction = instructionOf(request, userText);
  const body = hashOf(JSON.stringify(request));
  const send = (variedSends.get(body) ?? 0) + 1;
  variedSends.set(body, send);
  const jitter = (unitOf(`${instruction}\n${body}\n${send}`) * 2 - 1) * VARY_JITTER;
  const quality = Math.min(1, Math.max(0, unitOf(instruction) + jitter));
  return ["The", " stand-in's", ` ${hashOf(instruction).slice(0, 6)}`, " answer,", " quality", ` ${quality.toFixed(2)}.`];
};

// prefix hash -> { readableAt, expiresAt }: the cache, in this process only.
const cacheEntries = new Map();

/** Each marked prefix of the request at or above the minimum: its hash, its size in tokens, its marker's ttl. */
const markedPrefixesOf = (blocks) => {
  const prefixes = [];
  const hash = createHash("sha256");
  let tokens = 0;
  for (const block of blocks) {
    hash.update(JSON.stringify(block.content));
    tokens += tokensOf(block.content);
    if (block.ttl && tokens >= CACHE_MIN_TOKENS) prefixes.push({ key: hash.copy().digest("hex"), tokens, ttl: block.ttl });
  }
  return prefixes;
};

const isReadableAt = (sentAt) => (prefix) => {
  const entry = cacheEntries.get(prefix.key);
  return entry !== undefined && entry.readableAt <= sentAt && entry.expiresAt > sentAt;
};

/** A written prefix's entry: readable at this writer's message_start, unless a live writer's comes sooner. */
const writtenEntryOf = (prefix, sentAt) => {
  const held = cacheEntries.get(prefix.key);
  const ownStart = sentAt + FIRST_MS;
  const readableAt = held && held.expiresAt > sentAt ? Math.min(held.readableAt, ownStart) : ownStart;
  return { readableAt, expiresAt: sentAt + TTL_MS[prefix.ttl] };
};

/**
 * The cache's answer to a request sent at `sentAt`: the longest readable prefix is read, every longer marked prefix
 * written (each segment under its own marker's ttl); every prefix the request carried lives on from this send.
 */
const cacheUsageOf = (blocks, sentAt) => {
  const prefixes = markedPrefixesOf(blocks);
  const readIndex = prefixes.findLastIndex(isReadableAt(sentAt));
  const read = readIndex < 0 ? 0 : prefixes[readIndex].tokens;
  const split = { "5m": 0, "1h": 0 };
  let covered = read;
  prefixes.forEach((prefix, index) => {
    const held = cacheEntries.get(prefix.key);
    if (index > readIndex) {
      split[prefix.ttl] += prefix.tokens - covered;
      covered = prefix.tokens;
      cacheEntries.set(prefix.key, writtenEntryOf(prefix, sentAt));
    } else if (held) {
      cacheEntries.set(prefix.key, { ...held, expiresAt: Math.max(held.expiresAt, sentAt + TTL_MS[prefix.ttl]) });
    }
  });
  const total = blocks.reduce((sum, block) => sum + tokensOf(block.content), 0);
  const written = split["5m"] + split["1h"];
  return {
    input_tokens: Math.max(1, total - read - written),
    cache_creation_input_tokens: written,
    cache_read_input_tokens: read,
    cache_creation: { ephemeral_5m_input_tokens: split["5m"], ephemeral_1h_input_tokens: split["1h"] },
  };
};

// A request asking for thinking (`thinking.type` "enabled" or "adaptive") or an effort (`output_config.effort`) is
// answered with a thinking block that echoes what was asked, and its tokens counted as the API counts them.
const thinkingOf = (request) => {
  const type = request.thinking?.type;
  const effort = request.output_config?.effort;
  if ((type !== "enabled" && type !== "adaptive") && !effort) return null;
  const asked = [type && `thinking ${type}`, request.thinking?.budget_tokens && `budget ${request.thinking.budget_tokens}`, effort && `effort ${effort}`].filter(Boolean);
  return `The stand-in thinks (${asked.join(", ")}).`;
};
const thinkingTokensOf = (request) => (thinkingOf(request) ? THINKING_TOKENS : 0);
const outputTokensOf = (answer, request = {}) =>
  (answer.kind === "tool_use" ? TOOL_USE_OUTPUT_TOKENS : textTokensOf(answer).length) + thinkingTokensOf(request);
const stopReasonOf = (answer) => (answer.kind === "tool_use" ? "tool_use" : answer.kind === "refused-midway" ? "refusal" : "end_turn");

/** A request whose last user text holds this is answered with part of a JSON text, then `stop_reason: refusal`. */
const REFUSE_TRIGGER = "[refuse]";
const REFUSED_TEXT_TOKENS = ['{"strategy": {"title": "', "Quarterly plan", '", "steps": ["draft'];
const textTokensOf = (answer) => answer.tokens ?? (answer.kind === "refused-midway" ? REFUSED_TEXT_TOKENS : ANSWER_TOKENS);

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);

const streamAnswer = async (res, request, answer, id, inputUsage) => {
  res.writeHead(200, { "content-type": "text/event-stream", "request-id": `req_stub_${id}` });
  await wait(FIRST_MS);
  sse(res, "message_start", {
    message: {
      id: `msg_stub_${id}`,
      type: "message",
      role: "assistant",
      model: request.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { ...inputUsage, output_tokens: 1, ...SERVICE_FIELDS },
    },
  });
  const thinking = thinkingOf(request);
  let index = 0;
  if (thinking) {
    sse(res, "content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } });
    sse(res, "content_block_delta", { index, delta: { type: "thinking_delta", thinking } });
    sse(res, "content_block_delta", { index, delta: { type: "signature_delta", signature: "stub-signature" } });
    sse(res, "content_block_stop", { index });
    index = 1;
  }
  if (answer.kind === "tool_use") {
    sse(res, "content_block_start", { index, content_block: { type: "tool_use", id: `toolu_stub_${id}`, name: answer.tool, input: {} } });
    sse(res, "content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(answer.input) } });
  } else {
    sse(res, "content_block_start", { index, content_block: { type: "text", text: "" } });
    for (const token of textTokensOf(answer)) {
      sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: token } });
      await wait(TOKEN_MS);
    }
  }
  sse(res, "content_block_stop", { index });
  const { cache_creation: _split, ...inputCounts } = inputUsage;
  sse(res, "message_delta", { delta: { stop_reason: stopReasonOf(answer), stop_sequence: null }, usage: { ...inputCounts, output_tokens: outputTokensOf(answer, request), ...outputDetailsOf(request) } });
  sse(res, "message_stop", {});
  res.end();
};

const sendAnswer = async (res, request, answer, id, inputUsage) => {
  await wait(FIRST_MS + TOKEN_MS * ANSWER_TOKENS.length);
  const thinking = thinkingOf(request);
  const content = [
    ...(thinking ? [{ type: "thinking", thinking, signature: "stub-signature" }] : []),
    ...(answer.kind === "tool_use"
      ? [{ type: "tool_use", id: `toolu_stub_${id}`, name: answer.tool, input: answer.input }]
      : [{ type: "text", text: textTokensOf(answer).join("") }]),
  ];
  res.writeHead(200, { "content-type": "application/json", "request-id": `req_stub_${id}` });
  res.end(
    JSON.stringify({
      id: `msg_stub_${id}`,
      type: "message",
      role: "assistant",
      model: request.model,
      content,
      stop_reason: stopReasonOf(answer),
      stop_sequence: null,
      usage: { ...inputUsage, output_tokens: outputTokensOf(answer, request), ...outputDetailsOf(request), server_tool_use: null, ...SERVICE_FIELDS },
    }),
  );
};

const refuse = (res, id, message) => {
  res.writeHead(400, { "content-type": "application/json", "request-id": `req_stub_${id}` });
  res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message } }));
};

/** The API's 429, its retry-after in seconds, in its own error shape. */
const rateLimit = (res, id) => {
  res.writeHead(429, { "content-type": "application/json", "request-id": `req_stub_${id}`, "retry-after": String(RETRY_AFTER_S) });
  res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "The stand-in limits this request's rate." } }));
};

const answerRequest = async (req, res, id, request, sentAt) => {
  const blocks = blocksOf(request);
  const answer = answerOf(request, blocks);
  try {
    if (answer.kind === "refusal") refuse(res, id, answer.message);
    else if (answer.kind === "rate-limited") rateLimit(res, id);
    else {
      if (lastUserTextOf(request)?.includes(SLOW_TRIGGER)) await new Promise((resume) => setTimeout(resume, SLOW_MS));
      const inputUsage = cacheUsageOf(blocks, sentAt);
      if (request.stream) await streamAnswer(res, request, answer, id, inputUsage);
      else await sendAnswer(res, request, answer, id, inputUsage);
    }
  } catch (error) {
    if (!res.headersSent) res.writeHead(500);
    res.end();
    console.error(`request ${id}: ${error}`);
  }
  if (captureDir) {
    const markers = blocks.filter((block) => block.ttl).map((block) => block.ttl);
    const entry = {
      request: id,
      path: req.url,
      apiKey: req.headers["x-api-key"] ? "present" : "absent",
      model: request.model,
      stream: request.stream ?? false,
      max_tokens: request.max_tokens,
      markers,
      answer: answer.kind,
      // as sent, so a lab's tools.json can be filled with exactly what the call carried (call-labs#D28)
      tools: request.tools ?? null,
    };
    appendFileSync(`${captureDir}/calls.jsonl`, `${JSON.stringify(entry)}\n`);
  }
};

let requestCount = 0;
createServer((req, res) => {
  const sentAt = Date.now();
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    if (req.method === "POST" && req.url === "/_stub/reset") {
      cacheEntries.clear();
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ reset: true }));
      return;
    }
    const id = ++requestCount;
    let request = {};
    try {
      request = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {}
    await answerRequest(req, res, id, request, sentAt);
  });
}).listen(Number(portArg), "127.0.0.1", () => console.log(`anthropic stand-in listening on 127.0.0.1:${portArg}`));
