// A version server's store hook (store-capture §5, CLI decision 12): its NODE_OPTIONS the env file's with the hook's
// --import, an older one of ours replaced; a LangGraph installed without its own files (bundled) refused.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { storeHookRefusal, versionHook } from "./version-hook";

const scratchHome = useScratchBenchHome();

test("NODE_OPTIONS: the env file's kept, the hook's --import added, an older hook of ours replaced", () => {
	const hook = versionHook();
	// written in the test's own home, never the person's
	expect(hook.nodeFile).toStartWith(scratchHome);
	const options = hook.nodeOptionsFor(
		'NODE_OPTIONS=--max-old-space-size=512 --import "file:///C:/h/capture/0.1.0/node/capture.mjs"\n',
		tmpdir(),
	);
	expect(options.startsWith("--max-old-space-size=512 --import ")).toBe(true);
	expect(options).toContain(hook.nodeFile.replaceAll("\\", "/"));
	expect(options).not.toContain("0.1.0");
});

test("NODE_OPTIONS (T40): every older hook of ours dropped, ours in the first one's place, and with no env file only the hook's, never the instance's own", () => {
	const hook = versionHook();
	const older = (version: string) =>
		`--import "file:///C:/h/capture/${version}/node/capture.mjs"`;
	const options = hook.nodeOptionsFor(
		`NODE_OPTIONS=${older("0.1.0")} --max-old-space-size=512 ${older("0.2.0")}\n`,
		tmpdir(),
	);
	expect(options.endsWith(" --max-old-space-size=512")).toBe(true);
	expect(options).not.toContain("0.1.0");
	expect(options).not.toContain("0.2.0");
	const instance = process.env.NODE_OPTIONS;
	process.env.NODE_OPTIONS = "--max-old-space-size=99";
	try {
		expect(hook.nodeOptionsFor(undefined, tmpdir())).not.toContain(
			"--max-old-space-size",
		);
		expect(hook.nodeOptionsFor("OTHER=1\n", tmpdir())).not.toContain(
			"--max-old-space-size",
		);
	} finally {
		if (instance === undefined) delete process.env.NODE_OPTIONS;
		else process.env.NODE_OPTIONS = instance;
	}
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
