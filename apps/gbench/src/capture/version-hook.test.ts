// A version server's store hook (store-capture §5, CLI decision 12): its NODE_OPTIONS the env file's with the hook's
// --import, an older one of ours replaced; a LangGraph installed without its own files (bundled) refused.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storeHookRefusal, versionHook } from "./version-hook";

test("NODE_OPTIONS: the env file's kept, the hook's --import added, an older hook of ours replaced", () => {
	const hook = versionHook();
	const options = hook.nodeOptionsFor(
		'NODE_OPTIONS=--max-old-space-size=512 --import "file:///C:/h/capture/0.1.0/node/capture.mjs"\n',
	);
	expect(options.startsWith("--max-old-space-size=512 --import ")).toBe(true);
	expect(options).toContain(hook.nodeFile.replaceAll("\\", "/"));
	expect(options).not.toContain("0.1.0");
});

test("a LangGraph without its own files is refused; one with them, or none installed, is not", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-hook-"));
	expect(storeHookRefusal(folder)).toBeUndefined();
	const langGraph = join(folder, "node_modules", "@langchain", "langgraph");
	mkdirSync(langGraph, { recursive: true });
	expect(storeHookRefusal(join(folder))).toContain(
		"replays would read an empty store",
	);
	mkdirSync(join(langGraph, "dist", "pregel"), { recursive: true });
	writeFileSync(join(langGraph, "dist", "pregel", "index.js"), "");
	expect(storeHookRefusal(folder)).toBeUndefined();
});
