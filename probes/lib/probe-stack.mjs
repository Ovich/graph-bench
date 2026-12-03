// The stack a trace probe stands up and tears down: the LangSmith receiver and the Anthropic stub of this folder,
// a LangGraph dev server (an example, or a probe's own graph served with an example's environment), and the client
// calls that start a run. Every process is started here and stopped by its PID and child tree, never by name or port.
// No key is read here: a server gets ANTHROPIC_API_KEY only when the probe passes `realKey` (taken from the
// environment at run time), else a placeholder the stub accepts.
import { mkdirSync, readFileSync, existsSync, openSync } from "node:fs";
import { resolve } from "node:path";

export const REPO = resolve(import.meta.dir, "../..");
const LIB = import.meta.dir;
const WAIT_LIMIT_MS = 90_000;
const STUB_KEY = "stub-not-a-real-key";

const started = [];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Starts a process detached from this console, its output in <log>; returns its PID and a stop of its whole tree. */
export function startProcess(command, args, { cwd, env, log }) {
  mkdirSync(resolve(log, ".."), { recursive: true });
  const out = openSync(log, "w");
  const child = Bun.spawn(["cmd", "/c", command, ...args], { cwd, env, stdout: out, stderr: out, stdin: "ignore" });
  const handle = {
    pid: child.pid,
    exited: child.exited,
    stop: () => {
      Bun.spawnSync(["taskkill", "/PID", String(child.pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore" });
      const at = started.indexOf(handle);
      if (at >= 0) started.splice(at, 1);
    },
  };
  started.push(handle);
  return handle;
}

export const stopAll = () => { for (const handle of [...started].reverse()) handle.stop(); };
process.on("exit", stopAll);

export async function waitUntilAnswers(url, limitMs = WAIT_LIMIT_MS) {
  const until = performance.now() + limitMs;
  while (performance.now() < until) {
    try { if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return; } catch {}
    await wait(500);
  }
  throw new Error(`${url} did not answer within ${limitMs} ms`);
}

async function waitUntilLogged(log, text, limitMs = 30_000) {
  const until = performance.now() + limitMs;
  while (performance.now() < until) {
    if (existsSync(log) && readFileSync(log, "utf8").includes(text)) return;
    await wait(200);
  }
  throw new Error(`${log} did not say "${text}" within ${limitMs} ms`);
}

/** The server's environment: this process's, without any Anthropic or LangSmith variable, plus `extra`. */
export function cleanEnv(extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|LANGSMITH_|LANGCHAIN_)/i.test(k)));
  return { ...env, PYTHONUTF8: "1", ...extra };
}

export async function startReceiver(port, dir, { forwardUrl, env = {} } = {}) {
  const handle = startProcess("bun", [`${LIB}/langsmith-receiver.mjs`, String(port), dir, ...(forwardUrl ? [forwardUrl] : [])], { cwd: REPO, env: { ...process.env, ...env }, log: `${dir}/receiver.log` });
  await waitUntilAnswers(`http://127.0.0.1:${port}/info`);
  return handle;
}

export async function startStub(port, dir, { forward = false } = {}) {
  const handle = startProcess("bun", [`${LIB}/anthropic-stub.mjs`, String(port), dir, ...(forward ? ["--forward", "https://api.anthropic.com"] : [])], { cwd: REPO, env: process.env, log: `${dir}/stub.log` });
  await waitUntilLogged(`${dir}/stub.log`, "on " + port);
  return handle;
}

/**
 * Serves a LangGraph project with `langgraph dev`: `js` through the JS CLI, `py` through the py-graph example's uv
 * environment. `projectDir` defaults to the example; a probe may serve its own graph folder (its langgraph.json).
 * `stubPort` points the model at the stub; `realKey` passes the real key instead of the placeholder.
 */
export async function startServer(language, port, { projectDir, log, env = {}, stubPort, realKey } = {}) {
  const dir = projectDir ?? `${REPO}/examples/${language}-graph`;
  const modelEnv = {
    ANTHROPIC_API_KEY: realKey ?? STUB_KEY,
    ...(stubPort ? { ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}`, ANTHROPIC_API_URL: `http://127.0.0.1:${stubPort}` } : {}),
  };
  const serverEnv = cleanEnv({ ...modelEnv, ...env });
  const [command, args] = language === "js"
    ? ["npx", ["-y", "@langchain/langgraph-cli", "dev", "--no-browser", "--port", String(port)]]
    : ["uv", ["run", "--project", `${REPO}/examples/py-graph`, "langgraph", "dev", "--no-browser", "--port", String(port)]];
  const answering = await fetch(`http://localhost:${port}/ok`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
  if (answering) throw new Error(`port ${port} already serves something: stop it first`);
  const handle = startProcess(command, args, { cwd: dir, env: serverEnv, log: log ?? `${dir}/.serve.log` });
  const url = `http://localhost:${port}`;
  await waitUntilAnswers(`${url}/ok`, 120_000);
  return { ...handle, url };
}

export async function postJson(url, body, headers = {}) {
  const answer = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  const text = await answer.text();
  if (!answer.ok) throw new Error(`${url}: ${answer.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

export const MESSAGE_INPUT = { messages: [{ role: "user", content: "How many words are in 'quiet lighthouses guard the bay'?" }] };

/** One run on a new thread, waited for; returns the run (its run_id among it) and when it ended (epoch ms). */
export async function runOnThread(server, { input = MESSAGE_INPUT, headers = {}, metadata, assistant = "agent" } = {}) {
  const thread = await postJson(`${server.url}/threads`, {}, headers);
  const run = await postJson(`${server.url}/threads/${thread.thread_id}/runs`, { assistant_id: assistant, input, ...(metadata ? { metadata } : {}) }, headers);
  await fetch(`${server.url}/threads/${thread.thread_id}/runs/${run.run_id}/join`, { headers, signal: AbortSignal.timeout(120_000) }).then((r) => r.text());
  return { threadId: thread.thread_id, runId: run.run_id, endedAt: Date.now() };
}

/** A stateless run (no thread), waited for. */
export async function runStateless(server, { input = MESSAGE_INPUT, headers = {}, assistant = "agent" } = {}) {
  const output = await postJson(`${server.url}/runs/wait`, { assistant_id: assistant, input }, headers);
  return { output, endedAt: Date.now() };
}

export const runsOf = (dir) => existsSync(`${dir}/runs.jsonl`) ? readFileSync(`${dir}/runs.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
export const requestsOf = (dir) => existsSync(`${dir}/requests.jsonl`) ? readFileSync(`${dir}/requests.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];

/** Waits until the receiver holds a root run ended for `test(run)`, or the limit; returns the runs then held. */
export async function waitForRuns(dir, test, limitMs = 60_000) {
  const until = performance.now() + limitMs;
  while (performance.now() < until) {
    const runs = runsOf(dir);
    if (runs.some(test)) return runs;
    await wait(250);
  }
  return runsOf(dir);
}

export const metadataOf = (run) => run.extra?.metadata ?? {};
