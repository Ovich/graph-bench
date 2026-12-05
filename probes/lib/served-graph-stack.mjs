// The stack a stream probe stands up and tears down: the Anthropic stub of this folder, a LangGraph dev server (an
// example, or a probe's own graph served with an example's environment), and the client calls that start, stream and
// read runs. Every process is started here and stopped by its PID and child tree, never by name or port.
// No key is read here: a server gets ANTHROPIC_API_KEY only when the probe passes `realKey` (taken from the
// environment at run time), else a placeholder the stub accepts. No LANGSMITH_* or LANGCHAIN_* variable reaches it.
import { existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const REPO = resolve(import.meta.dir, "../..");
const LIB = import.meta.dir;
const WAIT_LIMIT_MS = 90_000;
const STUB_KEY = "stub-not-a-real-key";

const started = [];
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Starts a process, its output in <log>; returns its PID, its exit and a stop of its whole tree. */
export function startProcess(command, args, { cwd, env, log }) {
	mkdirSync(resolve(log, ".."), { recursive: true });
	const out = openSync(log, "w");
	const child = Bun.spawn(["cmd", "/c", command, ...args], { cwd, env, stdout: out, stderr: out, stdin: "ignore", windowsHide: true });
	const handle = {
		pid: child.pid,
		exited: child.exited,
		stop: () => {
			Bun.spawnSync(["taskkill", "/PID", String(child.pid), "/T", "/F"], { stdout: "ignore", stderr: "ignore", windowsHide: true });
			const at = started.indexOf(handle);
			if (at >= 0) started.splice(at, 1);
		},
	};
	started.push(handle);
	return handle;
}

export const stopAll = () => {
	for (const handle of [...started].reverse()) handle.stop();
};
process.on("exit", stopAll);

async function waitUntilAnswers(url, limitMs = WAIT_LIMIT_MS) {
	const until = performance.now() + limitMs;
	while (performance.now() < until) {
		try {
			if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return;
		} catch {}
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

/** The server's environment: this process's, without any Anthropic, LangSmith or LangChain variable, plus `extra`. */
function cleanEnv(extra = {}) {
	const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC_|LANGSMITH_|LANGCHAIN_)/i.test(name)));
	return { ...env, PYTHONUTF8: "1", ...extra };
}

/** The Anthropic stub (`forward`: the real API behind it, its usage logged). `env` sets STUB_FIRST_MS and the like. */
export async function startStub(port, dir, { forward = false, env = {} } = {}) {
	const args = [`${LIB}/anthropic-stub.mjs`, String(port), dir, ...(forward ? ["--forward", "https://api.anthropic.com"] : [])];
	const handle = startProcess("bun", args, { cwd: REPO, env: { ...process.env, ...env }, log: `${dir}/stub.log` });
	await waitUntilLogged(`${dir}/stub.log`, `on ${port}`);
	return handle;
}

/**
 * Serves a LangGraph project with `langgraph dev`: `js` through the JS CLI, `py` through the py-graph example's uv
 * environment. `projectDir` defaults to the example; a probe may serve its own folder (its langgraph.json).
 * `stubPort` points the model at the stub; `realKey` passes the real key instead of the placeholder.
 */
export async function startServer(language, port, { projectDir, log, env = {}, stubPort, realKey } = {}) {
	const dir = projectDir ?? `${REPO}/examples/${language}-graph`;
	const modelEnv = {
		ANTHROPIC_API_KEY: realKey ?? STUB_KEY,
		...(stubPort ? { ANTHROPIC_BASE_URL: `http://127.0.0.1:${stubPort}`, ANTHROPIC_API_URL: `http://127.0.0.1:${stubPort}` } : {}),
	};
	const [command, args] =
		language === "js"
			? ["npx", ["-y", "@langchain/langgraph-cli", "dev", "--no-browser", "--port", String(port)]]
			: ["uv", ["run", "--project", `${REPO}/examples/py-graph`, "langgraph", "dev", "--no-browser", "--port", String(port)]];
	const answering = await fetch(`http://localhost:${port}/ok`, { signal: AbortSignal.timeout(1500) }).then(
		() => true,
		() => false,
	);
	if (answering) throw new Error(`port ${port} already serves something: stop it first`);
	const handle = startProcess(command, args, { cwd: dir, env: cleanEnv({ ...modelEnv, ...env }), log: log ?? `${dir}/.serve.log` });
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

export const getJson = async (url) => {
	const answer = await fetch(url, { signal: AbortSignal.timeout(30_000) });
	return { status: answer.status, body: answer.ok ? await answer.json() : await answer.text() };
};

export const MESSAGE_INPUT = { messages: [{ role: "user", content: "How many words are in 'quiet lighthouses guard the bay'?" }] };

/**
 * Reads a server-sent event stream whole: each event `{ t, event, data }`, `t` in ms since `startedAt`. Splits on
 * blank lines with or without CR (Python's server ends lines with CRLF, #1111). Stops at `limitMs` if given.
 */
export async function readSse(response, startedAt = Date.now(), limitMs = Number.POSITIVE_INFINITY) {
	const events = [];
	const decoder = new TextDecoder();
	const reader = response.body.getReader();
	let buffer = "";
	// a stream that stays open (a thread's) is read until `limitMs`, then cancelled with what it gave
	while (true) {
		const left = limitMs - (Date.now() - startedAt);
		if (left <= 0) {
			await reader.cancel().catch(() => {});
			break;
		}
		const next = await Promise.race([reader.read(), wait(Math.min(left, 2 ** 31 - 1)).then(() => ({ timedOut: true }))]);
		if (next.timedOut) continue;
		if (next.done) break;
		const chunk = next.value;
		buffer += decoder.decode(chunk, { stream: true });
		const blocks = buffer.split(/\r?\n\r?\n/);
		buffer = blocks.pop();
		for (const block of blocks) {
			const lines = block.split(/\r?\n/);
			const event = lines.find((line) => line.startsWith("event:"))?.slice(6).trim();
			const data = lines
				.filter((line) => line.startsWith("data:"))
				.map((line) => line.slice(5).trimStart())
				.join("\n");
			if (!event && !data) continue;
			let parsed = data;
			try {
				parsed = JSON.parse(data);
			} catch {}
			events.push({ t: Date.now() - startedAt, event, data: parsed });
		}
	}
	return events;
}

/** POSTs a run that streams (`/threads/<id>/runs/stream` or `/runs/stream`) and reads it whole. */
export async function streamRun(url, body, headers = {}) {
	const startedAt = Date.now();
	const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
	if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
	return readSse(response, startedAt);
}

/** One run on a new thread, waited for; returns its ids and when it ended (epoch ms). */
export async function runOnThread(server, { input = MESSAGE_INPUT, headers = {}, metadata, assistant = "agent" } = {}) {
	const thread = await postJson(`${server.url}/threads`, {}, headers);
	const run = await postJson(`${server.url}/threads/${thread.thread_id}/runs`, { assistant_id: assistant, input, ...(metadata ? { metadata } : {}) }, headers);
	await fetch(`${server.url}/threads/${thread.thread_id}/runs/${run.run_id}/join`, { headers, signal: AbortSignal.timeout(120_000) }).then((answer) => answer.text());
	return { threadId: thread.thread_id, runId: run.run_id, endedAt: Date.now() };
}
