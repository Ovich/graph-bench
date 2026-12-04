// The examples' stand-in for Anthropic's Messages API (graph-bench-calls#D24): the examples are served against it with
// ANTHROPIC_BASE_URL (Python: ANTHROPIC_API_URL) pointing here and ANTHROPIC_API_KEY=stub-not-a-key, so they make model
// calls with no key. graph-bench never knows it exists: it is the examples' own.
//
// Answers, in this order: a user text holding "refuse this call" -> 400 invalid_request_error; a request carrying tools
// whose last message is a user's text -> tool_use of the first tool, input {"text": <that text>}; otherwise a short text.
// Streamed when the request asks, STUB_FIRST_MS before the first token and STUB_TOKEN_MS between tokens. Usage is sent
// as the real API sends it: message_start carries the input and any cache write, message_delta the whole usage again
// with the output (Python's LangChain reads message_delta alone), the unstreamed message the whole usage.
//
// usage: node examples/anthropic-stub/anthropic-stub.mjs <port> [capture-dir]
// ready line (stdout): "anthropic stand-in listening on 127.0.0.1:<port>"
// With a capture-dir, one line per request is appended to <capture-dir>/calls.jsonl; the key is logged only as
// "present" or "absent", never its value.
import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";

const [portArg, captureDir] = process.argv.slice(2);
if (!portArg) {
  console.error("usage: node anthropic-stub.mjs <port> [capture-dir]");
  process.exit(2);
}
const FIRST_MS = Number(process.env.STUB_FIRST_MS ?? 300);
const TOKEN_MS = Number(process.env.STUB_TOKEN_MS ?? 40);
const REFUSAL_PHRASE = "refuse this call";
const ANSWER_TOKENS = ["The", " stand-in", " answers", " in", " six", " tokens."];
const CACHE_WRITE_TOKENS = 1200;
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

const answerOf = (request) => {
  if (userTextsOf(request).some((text) => text.includes(REFUSAL_PHRASE))) return { kind: "refusal" };
  const userText = lastUserTextOf(request);
  if (request.tools?.length && userText !== null) return { kind: "tool_use", tool: request.tools[0].name, input: { text: userText } };
  return { kind: "text" };
};

/** A rough count, as a tokenizer would give: never 0 for a request that sends anything. */
const inputTokensOf = (request) => Math.max(1, Math.ceil(JSON.stringify({ system: request.system, messages: request.messages, tools: request.tools }).length / 4));

const cacheWriteOf = (request) => (JSON.stringify(request).includes('"cache_control"') ? CACHE_WRITE_TOKENS : 0);

const inputUsageOf = (request) => {
  const written = cacheWriteOf(request);
  return {
    input_tokens: inputTokensOf(request),
    cache_creation_input_tokens: written,
    cache_read_input_tokens: 0,
    cache_creation: { ephemeral_5m_input_tokens: written, ephemeral_1h_input_tokens: 0 },
  };
};

const outputTokensOf = (answer) => (answer.kind === "tool_use" ? 12 : ANSWER_TOKENS.length);
const stopReasonOf = (answer) => (answer.kind === "tool_use" ? "tool_use" : "end_turn");

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);

const streamAnswer = async (res, request, answer, id) => {
  const inputUsage = inputUsageOf(request);
  res.writeHead(200, { "content-type": "text/event-stream", "request-id": `req_stub_${id}` });
  sse(res, "message_start", {
    message: { id: `msg_stub_${id}`, type: "message", role: "assistant", model: request.model, content: [], stop_reason: null, stop_sequence: null, usage: { ...inputUsage, output_tokens: 1 } },
  });
  await wait(FIRST_MS);
  if (answer.kind === "tool_use") {
    sse(res, "content_block_start", { index: 0, content_block: { type: "tool_use", id: `toolu_stub_${id}`, name: answer.tool, input: {} } });
    sse(res, "content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(answer.input) } });
  } else {
    sse(res, "content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    for (const token of ANSWER_TOKENS) {
      sse(res, "content_block_delta", { index: 0, delta: { type: "text_delta", text: token } });
      await wait(TOKEN_MS);
    }
  }
  sse(res, "content_block_stop", { index: 0 });
  sse(res, "message_delta", { delta: { stop_reason: stopReasonOf(answer), stop_sequence: null }, usage: { ...inputUsage, output_tokens: outputTokensOf(answer) } });
  sse(res, "message_stop", {});
  res.end();
};

const sendAnswer = async (res, request, answer, id) => {
  await wait(FIRST_MS + TOKEN_MS * ANSWER_TOKENS.length);
  const content =
    answer.kind === "tool_use"
      ? [{ type: "tool_use", id: `toolu_stub_${id}`, name: answer.tool, input: answer.input }]
      : [{ type: "text", text: ANSWER_TOKENS.join("") }];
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
      usage: { ...inputUsageOf(request), output_tokens: outputTokensOf(answer) },
    }),
  );
};

const refuse = (res, id) => {
  res.writeHead(400, { "content-type": "application/json", "request-id": `req_stub_${id}` });
  res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: `The stand-in refuses a request holding "${REFUSAL_PHRASE}".` } }));
};

let requestCount = 0;
createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", async () => {
    const id = ++requestCount;
    let request = {};
    try {
      request = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {}
    const answer = answerOf(request);
    try {
      if (answer.kind === "refusal") refuse(res, id);
      else if (request.stream) await streamAnswer(res, request, answer, id);
      else await sendAnswer(res, request, answer, id);
    } catch (error) {
      if (!res.headersSent) res.writeHead(500);
      res.end();
      console.error(`request ${id}: ${error}`);
    }
    if (captureDir) {
      const entry = { request: id, path: req.url, apiKey: req.headers["x-api-key"] ? "present" : "absent", model: request.model, stream: request.stream ?? false, answer: answer.kind };
      appendFileSync(`${captureDir}/calls.jsonl`, `${JSON.stringify(entry)}\n`);
    }
  });
}).listen(Number(portArg), "127.0.0.1", () => console.log(`anthropic stand-in listening on 127.0.0.1:${portArg}`));
