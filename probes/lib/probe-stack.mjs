// What a probe's run script stands on: the Anthropic stub (or forwarder) and the OpenAI stub as child processes,
// stopped by their pid when the probe ends, and each probe step run with the model endpoints pointed at them. The key: a stub step gets a dummy; a forwarded step gets ANTHROPIC_API_KEY from the probe's own
// environment, never printed, never written.
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LIB = dirname(fileURLToPath(import.meta.url));
const READY_LIMIT_MS = 10_000;
const STEP_LIMIT_MS = 300_000;
const DUMMY_KEY = "probe-dummy";

const startChild = (script, args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [join(LIB, script), ...args], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  const timer = setTimeout(() => { child.kill(); reject(new Error(`${script} not ready in ${READY_LIMIT_MS} ms`)); }, READY_LIMIT_MS);
  child.stdout.once("data", (line) => { clearTimeout(timer); console.log(String(line).trim()); resolve(child); });
  child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`${script} exited ${code}`)); });
});

/**
 * Starts the Anthropic stub on `stubPort` writing to `<captures>/model` (forwarding to the real API when `forward`)
 * and the OpenAI stub on `openaiPort` writing to `<captures>/openai`, runs `body(envFor)`, then stops both by pid.
 * `envFor(extra)` is the environment a step runs in, tracing off (graph-bench reads no traces, PD103).
 */
export const withStack = async ({ captures, stubPort = 4201, openaiPort = 4202, forward = false }, body) => {
  const children = [];
  try {
    children.push(await startChild("openai-stub.mjs", [String(openaiPort), join(captures, "openai")]));
    children.push(await startChild("anthropic-stub.mjs", [String(stubPort), join(captures, "model"), ...(forward ? ["--forward", "https://api.anthropic.com"] : [])]));
    const realKey = process.env.ANTHROPIC_API_KEY;
    if (forward && !realKey) throw new Error("forward needs ANTHROPIC_API_KEY in the probe's environment");
    const envFor = (extra = {}) => ({
      ...process.env,
      LANGSMITH_TRACING: "false",
      OPENAI_BASE_URL: `http://127.0.0.1:${openaiPort}/v1`,
      OPENAI_API_KEY: DUMMY_KEY,
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}`,
      ANTHROPIC_API_URL: `http://127.0.0.1:${stubPort}`,
      ANTHROPIC_API_KEY: forward ? realKey : DUMMY_KEY,
      PYTHONIOENCODING: "utf-8",
      ...extra,
    });
    return await body(envFor);
  } finally {
    for (const child of children) child.kill();
  }
};

/**
 * Starts a long-running server (a LangGraph dev server) in `cwd`, its output to `logFile`, and waits until `readyUrl`
 * answers (any status under 500: a server with auth refuses /ok on JS) within `limitMs`. Returns `stop()`, which ends it and its children by its pid (taskkill /T on Windows).
 */
export const startServer = async ({ command, args, cwd, env, logFile, readyUrl, limitMs = 180_000 }) => {
  const { openSync } = await import("node:fs");
  const log = openSync(logFile, "w");
  const child = spawn(command, args, { cwd, env, stdio: ["ignore", log, log], shell: process.platform === "win32", windowsHide: true });
  console.log(`started ${command} ${args.join(" ")} (pid ${child.pid})`);
  const stop = () => {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else child.kill();
    console.log(`stopped pid ${child.pid}`);
  };
  const deadline = Date.now() + limitMs;
  while (Date.now() < deadline) {
    try { if ((await fetch(readyUrl, { signal: AbortSignal.timeout(2_000) })).status < 500) return { stop, pid: child.pid }; } catch {}
    if (child.exitCode !== null) break;
    await new Promise((done) => setTimeout(done, 1_000));
  }
  stop();
  throw new Error(`${command} not ready at ${readyUrl} within ${limitMs} ms (see ${logFile})`);
};

/** Runs one step to its end within STEP_LIMIT_MS; throws on a non-zero exit. */
export const runStep = (command, args, { cwd, env }) => {
  console.log(`> ${command} ${args.join(" ")}`);
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit", timeout: STEP_LIMIT_MS, shell: process.platform === "win32", windowsHide: true });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} exited ${result.status ?? result.signal}`);
};
