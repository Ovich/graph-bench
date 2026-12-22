// Without GBENCH_CAPTURE_DIR in its process a hook is completely inert (capture-hook#D33): it patches nothing and writes
// nothing, the Python `.pth` loading it in every process of the virtual environment, tests and REPLs included.
import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runHookLoadedWithoutCaptureDir } from "./capture-harness.ts";

const PER_RUN_TIMEOUT_MS = 120_000;
const newWorkingFolder = () => mkdtempSync(join(tmpdir(), "gbench-inert-"));

test(
	"the Node hook patches no dispatcher and no fetch, and writes no file",
	async () => {
		const workingFolder = newWorkingFolder();
		const answer = await runHookLoadedWithoutCaptureDir(
			"node",
			`void globalThis.Headers;
const dispatcher = globalThis[Symbol.for("undici.globalDispatcher.2")] ?? globalThis[Symbol.for("undici.globalDispatcher.1")];
console.log(JSON.stringify({ fetchUnwrapped: !Function.prototype.toString.call(globalThis.fetch).includes("originalFetch"), dispatchPatched: Object.hasOwn(dispatcher, "dispatch") }));`,
			workingFolder,
		);
		expect(JSON.parse(answer)).toEqual({
			fetchUnwrapped: true,
			dispatchPatched: false,
		});
		expect(readdirSync(workingFolder)).toEqual([]);
	},
	PER_RUN_TIMEOUT_MS,
);

const callToNothing = `
import httpx
def call():
    try:
        httpx.Client(transport=httpx.HTTPTransport()).post("http://127.0.0.1:1/v1/messages", content=b"{}")
    except httpx.TransportError:
        pass
`;

test(
	"the Python hook does nothing while the variable is unset: no file, no status line, the call as it was",
	async () => {
		const workingFolder = newWorkingFolder();
		const answer = await runHookLoadedWithoutCaptureDir(
			"python",
			`import json, os${callToNothing}
call()
print(json.dumps({"left": os.listdir(".")}))`,
			workingFolder,
		);
		expect(JSON.parse(answer)).toEqual({ left: [] });
		expect(readdirSync(workingFolder)).toEqual([]);
	},
	PER_RUN_TIMEOUT_MS,
);

test(
	"the Python hook starts the capture at the first call after the env file sets the variable (capture-hook#D34a)",
	async () => {
		const workingFolder = newWorkingFolder();
		const captureFolder = join(workingFolder, "later", "capture");
		const answer = await runHookLoadedWithoutCaptureDir(
			"python",
			`import json, os${callToNothing}
call()
os.environ["GBENCH_CAPTURE_DIR"] = ${JSON.stringify(captureFolder)}
os.makedirs(${JSON.stringify(captureFolder)}, exist_ok=True)
open(os.path.join(${JSON.stringify(captureFolder)}, "recording"), "w").write("on")
import sys, types
graph_config = types.ModuleType("langgraph.config")
graph_config.get_config = lambda: {"configurable": {"thread_id": "thread-1"}, "metadata": {"langgraph_node": "agent"}}
sys.modules["langgraph.config"] = graph_config
call()
lines = [json.loads(line) for name in os.listdir(${JSON.stringify(captureFolder)}) if name.endswith(".jsonl") for line in open(os.path.join(${JSON.stringify(captureFolder)}, name))]
print(json.dumps([[line["type"], line.get("phase")] for line in lines]))`,
			workingFolder,
		);
		expect(JSON.parse(answer)).toEqual([
			["status", "load"],
			["status", "first_call"],
			["start", null],
			["request_body", null],
			["done", null],
		]);
	},
	PER_RUN_TIMEOUT_MS,
);
