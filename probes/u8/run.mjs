// U8: attaching a server that has auth. Starts a Python and a JS LangGraph dev server, each with LangGraph custom
// auth admitting one bearer token, and calls what `gbench attach` and discovery call, three ways: no credentials,
// a wrong token, the right one. Keeps each status (and a refusal's body) in captures/<server>.json. No model call.
// usage: bun probes/u8/run.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startServer } from "../lib/probe-stack.mjs";

const HERE = import.meta.dir;
const captures = join(HERE, "captures");
mkdirSync(captures, { recursive: true });
const SERVERS = [
  { name: "py", base: "http://127.0.0.1:2124", cwd: join(HERE, "py-server"), command: join(HERE, "py-server", ".venv", "Scripts", "langgraph.exe"), args: ["dev", "--port", "2124", "--no-browser", "--no-reload"] },
  { name: "js", base: "http://localhost:2125", cwd: join(HERE, "js-server"), command: "npx", args: ["langgraphjs", "dev", "--port", "2125", "--no-browser"] },
];
const CREDENTIALS = { none: {}, wrong: { authorization: "Bearer not-the-token" }, right: { authorization: "Bearer probe-token" } };

const call = async (base, method, path, body, headers) => {
  const answer = await fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  const text = await answer.text();
  return { status: answer.status, wwwAuthenticate: answer.headers.get("www-authenticate"), body: answer.ok ? undefined : text.slice(0, 200), json: answer.ok && text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : undefined };
};

for (const server of SERVERS) {
  const running = await startServer({ ...server, env: { ...process.env, LANGSMITH_TRACING: "false", PYTHONIOENCODING: "utf-8" }, logFile: join(captures, `${server.name}-server.log`), readyUrl: `${server.base}/ok` });
  try {
    const assistants = (await call(server.base, "POST", "/assistants/search", {}, CREDENTIALS.right)).json;
    const assistantId = assistants[0].assistant_id;
    const thread = (await call(server.base, "POST", "/threads", {}, CREDENTIALS.right)).json;
    const ENDPOINTS = [
      ["GET", "/ok"], ["GET", "/info"], ["GET", "/docs"], ["GET", "/openapi.json"],
      ["POST", "/assistants/search", {}], ["GET", `/assistants/${assistantId}`], ["GET", `/assistants/${assistantId}/graph`], ["GET", `/assistants/${assistantId}/schemas`],
      ["POST", "/threads/search", {}], ["GET", `/threads/${thread.thread_id}/state`], ["GET", `/threads/${thread.thread_id}/runs`],
      ["POST", `/threads/${thread.thread_id}/runs/wait`, { assistant_id: assistantId, input: {} }],
    ];
    const seen = [];
    for (const [method, path, body] of ENDPOINTS) {
      const row = { method, path: path.replace(assistantId, "<assistant>").replace(thread.thread_id, "<thread>") };
      for (const [label, headers] of Object.entries(CREDENTIALS)) { const { json, ...answer } = await call(server.base, method, path, body, headers); row[label] = answer; }
      seen.push(row);
      console.log(`${server.name} ${row.method} ${row.path}: none ${row.none.status} · wrong ${row.wrong.status} · right ${row.right.status}`);
    }
    writeFileSync(join(captures, `${server.name}.json`), JSON.stringify(seen, null, 2));
  } finally { running.stop(); }
}
