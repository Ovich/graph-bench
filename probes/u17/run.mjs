// U17, part 1: a static interrupt's run status. Starts a Python and a JS LangGraph dev server with the graphs
// `static_interrupt` (interrupt_before review) and `dynamic_interrupt` (interrupt() in review), runs each to its
// interrupt, then resumes it, and keeps what the server says at each step: the run's status, the thread's status,
// the state's next and its tasks' interrupts: captures/<server>-<graph>.json. No model call.
// usage: bun probes/u17/run.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startServer } from "../lib/probe-stack.mjs";

const HERE = import.meta.dir;
const captures = join(HERE, "captures");
mkdirSync(captures, { recursive: true });
const SERVERS = [
  { name: "py", port: 2124, base: "http://127.0.0.1:2124", cwd: join(HERE, "py-server"), command: join(HERE, "py-server", ".venv", "Scripts", "langgraph.exe"), args: ["dev", "--port", "2124", "--no-browser", "--no-reload"] },
  { name: "js", port: 2125, base: "http://localhost:2125", cwd: join(HERE, "js-server"), command: "npx", args: ["langgraphjs", "dev", "--port", "2125", "--no-browser"] },
];

const call = async (base, path, body) => {
  const answer = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  return answer.json();
};

/** What the server says after a run: the run as listed, the thread, the state's next and interrupts. */
const seenAfter = async (base, threadId, runId, answer) => {
  const run = await call(base, `/threads/${threadId}/runs/${runId}`);
  const thread = await call(base, `/threads/${threadId}`);
  const state = await call(base, `/threads/${threadId}/state`);
  return { waitAnswer: answer, runStatus: run.status, threadStatus: thread.status, threadInterrupts: thread.interrupts, next: state.next, taskInterrupts: state.tasks?.map((t) => ({ name: t.name, interrupts: t.interrupts })), values: state.values };
};

const runOnce = async (base, threadId, body) => {
  const run = await call(base, `/threads/${threadId}/runs`, body);
  const answer = await call(base, `/threads/${threadId}/runs/${run.run_id}/join`);
  return seenAfter(base, threadId, run.run_id, answer);
};

for (const server of SERVERS) {
  const running = await startServer({ ...server, env: { ...process.env, LANGSMITH_TRACING: "false", PYTHONIOENCODING: "utf-8" }, logFile: join(captures, `${server.name}-server.log`), readyUrl: `${server.base}/ok` });
  try {
    for (const graph of ["static_interrupt", "dynamic_interrupt"]) {
      const thread = await call(server.base, "/threads", {});
      const interrupted = await runOnce(server.base, thread.thread_id, { assistant_id: graph, input: { topic: "lighthouses" } });
      const resume = graph === "static_interrupt" ? { input: null } : { command: { resume: "keep" } };
      const resumed = await runOnce(server.base, thread.thread_id, { assistant_id: graph, ...resume });
      writeFileSync(join(captures, `${server.name}-${graph}.json`), JSON.stringify({ interrupted, resumed }, null, 2));
      console.log(`${server.name} ${graph}: interrupted run ${interrupted.runStatus}, thread ${interrupted.threadStatus}, next ${JSON.stringify(interrupted.next)}, interrupts ${JSON.stringify(interrupted.taskInterrupts)} | resumed run ${resumed.runStatus}, thread ${resumed.threadStatus}, verdict ${resumed.values.verdict}`);
    }
  } finally { running.stop(); }
}
