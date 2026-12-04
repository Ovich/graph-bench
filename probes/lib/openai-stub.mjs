// A stand-in for OpenAI's Chat Completions API, for the probes (a provider other than Anthropic): answers six tokens,
// streamed (with the usage chunk when stream_options.include_usage) or not, its usage with cached prompt tokens, and
// logs each request's shape to <dir>/calls.jsonl. usage: bun probes/lib/openai-stub.mjs <port> <capture-dir>
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const [portArg, dir] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/calls.jsonl`, "");
const TOKENS = ["The", " stub", " answers", " in", " six", " tokens."];
const USAGE = { prompt_tokens: 1225, completion_tokens: 6, total_tokens: 1231, prompt_tokens_details: { cached_tokens: 1024, audio_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 0, audio_tokens: 0 } };
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let callCount = 0;

createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", async () => {
    const id = `chatcmpl-stub${++callCount}`;
    const request = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    appendFileSync(`${dir}/calls.jsonl`, `${JSON.stringify({ call: callCount, path: req.url, userAgent: req.headers["user-agent"], model: request.model, stream: request.stream ?? false, stream_options: request.stream_options })}\n`);
    const base = { id, object: request.stream ? "chat.completion.chunk" : "chat.completion", created: 1796342400, model: request.model };
    if (!request.stream) {
      await wait(500);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ...base, choices: [{ index: 0, message: { role: "assistant", content: TOKENS.join("") }, finish_reason: "stop" }], usage: USAGE }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (body) => res.write(`data: ${JSON.stringify({ ...base, ...body })}\n\n`);
    await wait(300);
    send({ choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] });
    for (const token of TOKENS) { send({ choices: [{ index: 0, delta: { content: token }, finish_reason: null }] }); await wait(40); }
    send({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
    if (request.stream_options?.include_usage) send({ choices: [], usage: USAGE });
    res.end("data: [DONE]\n\n");
  });
}).listen(Number(portArg), "127.0.0.1", () => console.log(`openai stub on ${portArg} -> ${dir} (pid ${process.pid})`));
