// U9: cost from state alone. Starts the Anthropic stub (no traces), a Python and a JS LangGraph dev server with the
// graphs `chat` and `parsed`, runs each graph unstreamed (/runs/wait) and `chat` streamed too (/runs/stream,
// messages-tuple), and keeps each thread's state as the server gives it: captures/<server>-<case>.state.json.
// With `--real`, the stub forwards to the real API (6 paid calls, Haiku). usage: bun probes/u9/run.mjs [--real]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startServer, withStack } from "../lib/probe-stack.mjs";

const HERE = import.meta.dir;
const real = process.argv.includes("--real");
const captures = join(HERE, "captures", real ? "real" : "stub");
mkdirSync(captures, { recursive: true });

const SERVERS = [
  { name: "py", port: 2124, cwd: join(HERE, "py-server"), command: join(HERE, "py-server", ".venv", "Scripts", "langgraph.exe"), args: ["dev", "--port", "2124", "--no-browser", "--no-reload"] },
  { name: "js", port: 2125, cwd: join(HERE, "js-server"), command: "npx", args: ["langgraphjs", "dev", "--port", "2125", "--no-browser"] },
];
const QUESTION = "Name one colour.";

const call = async (base, path, body) => {
  const answer = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  return path.includes("/stream") ? answer.text() : answer.json();
};

const caseOf = async (base, server, label, assistant, input, streamed) => {
  const thread = await call(base, "/threads", {});
  const run = { assistant_id: assistant, input, ...(streamed ? { stream_mode: ["messages-tuple", "values"] } : {}) };
  const answer = await call(base, `/threads/${thread.thread_id}/runs/${streamed ? "stream" : "wait"}`, run);
  if (streamed) writeFileSync(join(captures, `${server}-${label}.stream.txt`), answer);
  const state = await call(base, `/threads/${thread.thread_id}/state`);
  writeFileSync(join(captures, `${server}-${label}.state.json`), JSON.stringify(state, null, 2));
  const usages = (state.values.messages ?? []).filter((m) => m.type === "ai").map((m) => ({ id: m.id, usage_metadata: m.usage_metadata, response_usage: m.response_metadata?.usage }));
  console.log(`${server} ${label}: state keys ${Object.keys(state.values).join(",")}; ai usage ${JSON.stringify(usages)}`);
};

await withStack({ captures, forward: real }, async (envFor) => {
  for (const server of SERVERS) {
    const base = server.name === "js" ? `http://localhost:${server.port}` : `http://127.0.0.1:${server.port}`;
    const running = await startServer({ ...server, env: envFor(), logFile: join(captures, `${server.name}-server.log`), readyUrl: `${base}/ok` });
    try {
      await caseOf(base, server.name, "chat-wait", "chat", { messages: [{ role: "user", content: QUESTION }] }, false);
      await caseOf(base, server.name, "chat-stream", "chat", { messages: [{ role: "user", content: QUESTION }] }, true);
      await caseOf(base, server.name, "parsed-wait", "parsed", { question: QUESTION }, false);
    } finally { running.stop(); }
  }
});
