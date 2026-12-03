// A stand-in for Anthropic's Messages API, for the probes: logs what each client sends (the headers that matter, never
// a key's value; the request's shape) to <dir>/calls.jsonl, and either answers itself (stub mode) or forwards the
// request to the real API and logs the real answer's usage (forward mode).
// Stub answers: a text block (and a thinking block first when the request asks for thinking), usage with a cache
// write split 5 min / 1 h when the request carries cache_control markers. Streamed answers wait STUB_FIRST_MS before
// the first token and STUB_TOKEN_MS between tokens; message_delta carries the whole usage, as the real API does.
// usage: bun probes/lib/anthropic-stub.mjs <port> <capture-dir> [--forward https://api.anthropic.com]
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const [portArg, dir, flag, forwardUrl] = process.argv.slice(2);
const forwarding = flag === "--forward";
const FIRST_MS = Number(process.env.STUB_FIRST_MS ?? 300);
const TOKEN_MS = Number(process.env.STUB_TOKEN_MS ?? 40);
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/calls.jsonl`, "");
const T0 = Date.now();
let callCount = 0;

const HEADERS_KEPT = ["anthropic-version", "anthropic-beta", "user-agent", "x-stainless-lang", "x-stainless-package-version", "x-stainless-runtime", "x-stainless-helper-method", "content-type"];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const markersOf = (request) => {
  let count = JSON.stringify(request).split('"cache_control"').length - 1;
  const ttls = [...JSON.stringify(request).matchAll(/"cache_control":\{[^}]*?"ttl":"(\w+)"/g)].map((m) => m[1]);
  return { count, ttls, topLevel: request.cache_control !== undefined };
};

const stubUsage = (markers) => {
  const written = markers.count > 0 ? 1200 : 0;
  const hourWritten = markers.ttls.includes("1h") ? 400 : 0;
  return { input_tokens: 25, output_tokens: 6, cache_creation_input_tokens: written, cache_read_input_tokens: 0, cache_creation: { ephemeral_5m_input_tokens: written - hourWritten, ephemeral_1h_input_tokens: hourWritten } };
};

/** A request that forces one tool (structured output) is answered with that tool's call, its input STUB_TOOL_INPUT. */
const forcedToolOf = (request) => (request.tool_choice?.type === "tool" ? request.tool_choice.name : null);
const TOOL_INPUT = JSON.parse(process.env.STUB_TOOL_INPUT ?? '{"answer":"stub"}');

const TOKENS = ["The", " stub", " answers", " in", " six", " tokens."];

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);

const streamStub = async (res, request, usage, id) => {
  res.writeHead(200, { "content-type": "text/event-stream", "request-id": `req_stub_${id}` });
  sse(res, "message_start", { message: { id: `msg_stub_${id}`, type: "message", role: "assistant", model: request.model, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } });
  await wait(FIRST_MS);
  let index = 0;
  if (request.thinking?.type === "enabled") {
    sse(res, "content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } });
    for (const word of ["Thinking", " it", " over."]) { sse(res, "content_block_delta", { index, delta: { type: "thinking_delta", thinking: word } }); await wait(TOKEN_MS); }
    sse(res, "content_block_delta", { index, delta: { type: "signature_delta", signature: "stub-signature" } });
    sse(res, "content_block_stop", { index });
    index += 1;
  }
  const tool = forcedToolOf(request);
  if (tool) {
    sse(res, "content_block_start", { index, content_block: { type: "tool_use", id: `toolu_stub_${id}`, name: tool, input: {} } });
    sse(res, "content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(TOOL_INPUT) } });
  } else {
    sse(res, "content_block_start", { index, content_block: { type: "text", text: "" } });
    for (const token of TOKENS) { sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: token } }); await wait(TOKEN_MS); }
  }
  sse(res, "content_block_stop", { index });
  sse(res, "message_delta", { delta: { stop_reason: tool ? "tool_use" : "end_turn", stop_sequence: null }, usage });
  sse(res, "message_stop", {});
  res.end();
};

const answerStub = async (res, request, id) => {
  const usage = stubUsage(markersOf(request));
  if (request.stream) { await streamStub(res, request, usage, id); return usage; }
  await wait(FIRST_MS + TOKEN_MS * TOKENS.length);
  const content = [
    ...(request.thinking?.type === "enabled" ? [{ type: "thinking", thinking: "Thinking it over.", signature: "stub-signature" }] : []),
    forcedToolOf(request) ? { type: "tool_use", id: `toolu_stub_${id}`, name: forcedToolOf(request), input: TOOL_INPUT } : { type: "text", text: TOKENS.join("") },
  ];
  res.writeHead(200, { "content-type": "application/json", "request-id": `req_stub_${id}` });
  res.end(JSON.stringify({ id: `msg_stub_${id}`, type: "message", role: "assistant", model: request.model, content, stop_reason: forcedToolOf(request) ? "tool_use" : "end_turn", stop_sequence: null, usage }));
  return usage;
};

/** Forwards the raw request; pipes the answer back as it comes, keeping its usage (message_start and message_delta). */
const answerForwarded = async (req, res, raw) => {
  const headers = Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "content-length", "connection", "accept-encoding"].includes(k)));
  const answer = await fetch(forwardUrl + req.url, { method: req.method, headers, body: raw, signal: AbortSignal.timeout(120_000) });
  res.writeHead(answer.status, { "content-type": answer.headers.get("content-type") ?? "application/json" });
  let text = "";
  const decoder = new TextDecoder();
  for await (const chunk of answer.body) { text += decoder.decode(chunk, { stream: true }); res.write(chunk); }
  res.end();
  if (!(answer.headers.get("content-type") ?? "").includes("event-stream")) {
    try { const parsed = JSON.parse(text); return { status: answer.status, usage: parsed.usage, error: parsed.error }; } catch { return { status: answer.status }; }
  }
  const usages = text.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => JSON.parse(line.slice(5))).map((event) => event.message?.usage ?? event.usage).filter(Boolean);
  return { status: answer.status, usage: Object.assign({}, ...usages), events: (text.match(/^event: /gm) ?? []).length };
};

createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const raw = Buffer.concat(chunks);
    const id = ++callCount;
    const t = Date.now() - T0;
    let request = {};
    try { request = JSON.parse(raw.toString("utf8") || "{}"); } catch {}
    const entry = {
      call: id, t, method: req.method, path: req.url,
      headers: Object.fromEntries(HEADERS_KEPT.filter((h) => req.headers[h] !== undefined).map((h) => [h, req.headers[h]])),
      apiKey: req.headers["x-api-key"] ? "present" : "absent",
      request: { model: request.model, stream: request.stream ?? false, max_tokens: request.max_tokens, thinking: request.thinking, markers: markersOf(request), messages: request.messages?.length, system: Array.isArray(request.system) ? `${request.system.length} blocks` : typeof request.system, keys: Object.keys(request) },
    };
    try {
      if (forwarding) Object.assign(entry, await answerForwarded(req, res, raw));
      else entry.usage = await answerStub(res, request, id);
    } catch (error) { entry.error = String(error); if (!res.headersSent) { res.writeHead(502); res.end(); } }
    entry.ended = Date.now() - T0;
    appendFileSync(`${dir}/calls.jsonl`, `${JSON.stringify(entry)}\n`);
  });
}).listen(Number(portArg), "127.0.0.1", () => console.log(`anthropic ${forwarding ? "forwarder" : "stub"} on ${portArg} -> ${dir} (pid ${process.pid})`));
