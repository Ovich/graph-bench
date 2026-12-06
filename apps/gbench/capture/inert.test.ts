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
const dispatcher = globalThis[Symbol.for("undici.globalDispatcher.1")];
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

test(
	"the Python hook patches no transport, adds no import hook, and writes no file",
	async () => {
		const workingFolder = newWorkingFolder();
		const answer = await runHookLoadedWithoutCaptureDir(
			"python",
			`import json, sys, httpx
print(json.dumps({"transportPatched": httpx.HTTPTransport.handle_request.__module__ != "httpx._transports.default", "finders": [type(f).__name__ for f in sys.meta_path if "PatchAfterImport" in type(f).__name__], "hookModuleLoaded": "graph_bench_capture" in sys.modules}))`,
			workingFolder,
		);
		expect(JSON.parse(answer)).toEqual({
			transportPatched: false,
			finders: [],
			hookModuleLoaded: true,
		});
		expect(readdirSync(workingFolder)).toEqual([]);
	},
	PER_RUN_TIMEOUT_MS,
);
