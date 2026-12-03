// U6, U11, U13, U19: what a LangGraph server's run stream and state show of each model call. Starts the model stubs
// (or, with --real, the forwarder to the real API), then a Python and a JS dev server with the graphs `calls` and
// `parallel`, streams one run per case with stream_mode messages-tuple, events, updates and values, keeps every
// event with its arrival time (ms after the run was posted) and the thread's state, in the probe's own captures:
// probes/<u6|u11|u13|u19>/captures/<stub|real>/<server>-<case>.stream.jsonl and .state.json.
// --real: the Anthropic cases only (OpenAI needs its own key): 7 paid calls per server, Haiku.
// --only <variant>[,<variant>]: those cases alone.
// usage: bun probes/u19/run.mjs [--real] [--only thinking_streamed]
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startServer, withStack } from "../lib/probe-stack.mjs";

const HERE = import.meta.dir;
const PROBES = join(HERE, "..");
const real = process.argv.includes("--real");
const label = real ? "real" : "stub";
const CASES = [
  { probe: "u19", graph: "calls", variant: "streamed" },
  { probe: "u19", graph: "calls", variant: "unstreamed" },
  { probe: "u19", graph: "calls", variant: "thinking_streamed" },
  { probe: "u19", graph: "calls", variant: "thinking_unstreamed" },
  { probe: "u13", graph: "calls", variant: "sdk" },
  { probe: "u11", graph: "parallel", variant: "parallel" },
  ...(real ? [] : [{ probe: "u6", graph: "calls", variant: "openai" }]),
];
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
const CASES_RUN = only ? CASES.filter((c) => only.includes(c.variant)) : CASES;
const SERVERS = [
  { name: "py", base: "http://127.0.0.1:2124", cwd: join(HERE, "py-server"), command: join(HERE, "py-server", ".venv", "Scripts", "langgraph.exe"), args: ["dev", "--port", "2124", "--no-browser", "--no-reload"] },
  { name: "js", base: "http://localhost:2125", cwd: join(HERE, "js-server"), command: "npx", args: ["langgraphjs", "dev", "--port", "2125", "--no-browser"] },
];

const post = (base, path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });

/** Streams one run; every SSE event is appended to `file` with its arrival time. */
const streamRun = async (base, threadId, run, file) => {
  writeFileSync(file, "");
  const posted = performance.now();
  const answer = await post(base, `/threads/${threadId}/runs/stream`, run);
  const decoder = new TextDecoder();
  let pending = "";
  for await (const chunk of answer.body) {
    pending += decoder.decode(chunk, { stream: true });
    const frames = pending.split(/\r?\n\r?\n/);
    pending = frames.pop();
    for (const frame of frames) {
      const event = frame.match(/^event: ?(.*)$/m)?.[1];
      const data = frame.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("\n");
      if (event) appendFileSync(file, `${JSON.stringify({ t: Math.round(performance.now() - posted), event, data: data ? JSON.parse(data) : null })}\n`);
    }
  }
};

await withStack({ captures: join(PROBES, "u19", "captures", label), forward: real }, async (envFor) => {
  for (const server of SERVERS) {
    const running = await startServer({ ...server, env: envFor(), logFile: join(HERE, "captures", label, `${server.name}-server.log`), readyUrl: `${server.base}/ok` });
    try {
      for (const { probe, graph, variant } of CASES_RUN) {
        const dir = join(PROBES, probe, "captures", label);
        mkdirSync(dir, { recursive: true });
        const thread = await (await post(server.base, "/threads", {})).json();
        const stem = join(dir, `${server.name}-${variant}`);
        await streamRun(server.base, thread.thread_id, { assistant_id: graph, input: { variant }, stream_mode: ["messages-tuple", "events", "updates", "values"] }, `${stem}.stream.jsonl`);
        const state = await (await fetch(`${server.base}/threads/${thread.thread_id}/state`)).json();
        writeFileSync(`${stem}.state.json`, JSON.stringify(state, null, 2));
        console.log(`${server.name} ${variant} -> ${probe}`);
      }
    } finally { running.stop(); }
  }
});
