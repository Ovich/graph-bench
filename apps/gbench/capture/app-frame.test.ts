// T102: the unserved_graph line names the app's frame that invoked the graph, so the agent knows where to name it.
import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { firstAppFrameOf } from "./node/store-capture.mjs";

const HOOK = resolve("/home/p/.graph-bench/projects/x/capture/hook/node");
const APP_MODULE = resolve("/app/src/run.mjs");

test("T102: the first frame outside node_modules, Node's own and the hook, as file:line; posix, Windows and file URLs", () => {
	const stack = [
		"Error",
		`    at appFrameHere (${join(HOOK, "store-capture.mjs")}:280:20)`,
		`    at entryBegun (${pathToFileURL(join(HOOK, "store-capture.mjs")).href}:300:4)`,
		"    at Pregel.stream (/app/node_modules/@langchain/langgraph/dist/pregel/index.js:1200:9)",
		"    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)",
		"    at async Pregel.invoke (/app/node_modules/@langchain/langgraph/dist/pregel/index.js:1300:3)",
		"    at async scoreSkills (/app/src/skills/score.ts:42:18)",
		"    at async main (/app/src/index.ts:7:3)",
	].join("\n");
	expect(firstAppFrameOf(stack, HOOK)).toBe("/app/src/skills/score.ts:42");
	const windows = [
		"Error",
		"    at Pregel.stream (C:\\app\\node_modules\\@langchain\\langgraph\\dist\\pregel\\index.js:1200:9)",
		"    at async C:\\my app\\src\\run.ts:9:5",
	].join("\n");
	expect(firstAppFrameOf(windows, HOOK)).toBe("C:\\my app\\src\\run.ts:9");
	const url = `Error\n    at ${pathToFileURL(APP_MODULE).href}:3:1`;
	expect(firstAppFrameOf(url, HOOK)).toBe(`${APP_MODULE}:3`);
});

test("T102: no app frame (all LangGraph's and Node's), or no stack: none", () => {
	expect(
		firstAppFrameOf(
			"Error\n    at x (/app/node_modules/a.js:1:1)\n    at node:internal/y:2:2",
			HOOK,
		),
	).toBeUndefined();
	expect(firstAppFrameOf(undefined, HOOK)).toBeUndefined();
});
