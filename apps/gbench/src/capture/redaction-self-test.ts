// The redaction self test (capture-hook#D13): the hook itself, loaded the way a server loads it, records a request
// that carries a fake key against a local stub; the record is read back, and the key must be nowhere in it.
// It is what `capture --dry-run` prints and what `doctor` states as `key redacted`.
import { execFile } from "node:child_process";
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { fileUrlOf, type PinnedHook } from "./hook-location";
import type { PythonEnvironment } from "./python-environment";

const run = promisify(execFile);

/** A key shaped like Anthropic's, and plainly fake: the test sends it and looks for it. */
const FAKE_KEY = "sk-ant-FAKE-capture-self-test-0123456789";

/** How long the stub and the hook have to finish: a hang is a failed test, not a stuck verb (AGENTS.md rule 5). */
const SELF_TEST_TIMEOUT_MS = 20_000;

const STUB_REPLY = {
	id: "msg_self_test",
	type: "message",
	role: "assistant",
	model: "self-test",
	content: [{ type: "text", text: "ok" }],
	usage: { input_tokens: 1, output_tokens: 1 },
};

const REQUEST_BODY = {
	model: "self-test",
	max_tokens: 1,
	messages: [{ role: "user", content: "hello" }],
};

/** The run context a graph's node calls from (the hook keeps only such a call): one test thread, one node. */
const SELF_TEST_CONFIG = {
	configurable: { thread_id: "self-test" },
	metadata: { langgraph_node: "self-test" },
};

const nodeDriver = `
import http from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
const graphContext = new AsyncLocalStorage();
globalThis[Symbol.for("ls:tracing_async_local_storage")] = graphContext;
const server = http.createServer((request, response) => {
	request.resume();
	request.on("end", () => {
		response.setHeader("content-type", "application/json");
		response.end(${JSON.stringify(JSON.stringify(STUB_REPLY))});
	});
});
await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
const reply = await graphContext.run({ extra: { [Symbol.for("lc:child_config")]: ${JSON.stringify(SELF_TEST_CONFIG)} } }, () => fetch("http://127.0.0.1:" + server.address().port + "/v1/messages", {
	method: "POST",
	headers: { "content-type": "application/json", "x-api-key": ${JSON.stringify(FAKE_KEY)}, authorization: "Bearer " + ${JSON.stringify(FAKE_KEY)}, "anthropic-version": "2023-06-01" },
	body: ${JSON.stringify(JSON.stringify(REQUEST_BODY))},
}));
await reply.text();
server.close();
`;

const pythonDriver = `
import graph_bench_capture, http.server, threading, httpx, sys, types
graph_config = types.ModuleType("langgraph.config")
graph_config.get_config = lambda: ${JSON.stringify(SELF_TEST_CONFIG)}
sys.modules["langgraph.config"] = graph_config
class Stub(http.server.BaseHTTPRequestHandler):
    def do_POST(self):
        self.rfile.read(int(self.headers.get("content-length", 0)))
        body = ${JSON.stringify(JSON.stringify(STUB_REPLY))}.encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    def log_message(self, *args): pass
server = http.server.HTTPServer(("127.0.0.1", 0), Stub)
threading.Thread(target=server.serve_forever, daemon=True).start()
httpx.post("http://127.0.0.1:%d/v1/messages" % server.server_address[1],
    headers={"x-api-key": ${JSON.stringify(FAKE_KEY)}, "authorization": "Bearer " + ${JSON.stringify(FAKE_KEY)}, "anthropic-version": "2023-06-01"},
    content=${JSON.stringify(JSON.stringify(REQUEST_BODY))})
server.shutdown()
`;

export type RedactionResult =
	| { kind: "held"; record: string }
	| { kind: "leaked"; record: string }
	| { kind: "not-run"; why: string };

/** A record's lines as the person reads them: each body decoded from its base64, the rest as the hook wrote it. */
function readableRecord(lines: string[]): string {
	return lines
		.map((line) => {
			const fields = JSON.parse(line) as Record<string, unknown>;
			if (typeof fields.b64 !== "string") return line;
			const { b64, ...rest } = fields;
			return JSON.stringify({
				...rest,
				body: Buffer.from(b64, "base64").toString("utf8"),
			});
		})
		.join("\n");
}

/** The key in any form it could be written: as text, or inside a base64 body. */
function holdsKey(lines: string[]): boolean {
	return lines.some((line) => {
		const { b64 } = JSON.parse(line) as { b64?: string };
		return (
			line.includes(FAKE_KEY) ||
			(b64 !== undefined &&
				Buffer.from(b64, "base64").toString("utf8").includes(FAKE_KEY))
		);
	});
}

/** The last line a failed child said, else the error's first line: enough to act on. */
function failureWords(error: unknown): string {
	const { stderr, message } = error as { stderr?: string; message?: string };
	const said = (stderr ?? "").trim().split("\n").at(-1)?.trim();
	return said || (message ?? "failed").split("\n")[0] || "failed";
}

/** The hook's own record of one call to a local stub that carried a fake key. `python` is the project's, for a Python hook. */
export async function redactionSelfTest(
	language: "js" | "python",
	hook: PinnedHook,
	python: PythonEnvironment | undefined,
): Promise<RedactionResult> {
	if (language === "python" && !python)
		return { kind: "not-run", why: "no Python environment answered" };
	const captured = mkdtempSync(join(tmpdir(), "gbench-capture-test-"));
	// recording#D5: the hook keeps a call only with the Record switch's flag in its folder
	writeFileSync(join(captured, "recording"), "on\n");
	// a hook does nothing under CI (D25), and this test is the hook
	const { CI: _ci, NODE_OPTIONS: _options, ...inherited } = process.env;
	const env = { ...inherited, GBENCH_CAPTURE_DIR: captured };
	try {
		if (language === "js")
			await run(
				"node",
				[
					"--import",
					fileUrlOf(hook.nodeFile),
					"--input-type=module",
					"-e",
					nodeDriver,
				],
				{ env, timeout: SELF_TEST_TIMEOUT_MS },
			);
		else
			await run(python?.python ?? "python", ["-c", pythonDriver], {
				env: { ...env, PYTHONPATH: hook.pythonFolder },
				timeout: SELF_TEST_TIMEOUT_MS,
			});
		const lines = readdirSync(captured)
			.filter((name) => name.endsWith(".jsonl"))
			.flatMap((name) => readFileSync(join(captured, name), "utf8").split("\n"))
			.filter((line) => line.trim() !== "");
		if (!lines.some((line) => JSON.parse(line).type === "start"))
			return { kind: "not-run", why: "the hook recorded no call" };
		return {
			kind: holdsKey(lines) ? "leaked" : "held",
			record: readableRecord(lines),
		};
	} catch (error) {
		return {
			kind: "not-run",
			why: failureWords(error),
		};
	} finally {
		rmSync(captured, { recursive: true, force: true });
	}
}
