// The hooks the binary embeds are written to the home, unchanged and read-only, under this version (capture-hook#D19).
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { GBENCH_VERSION } from "../lib/version";

const sourcesFolder = join(import.meta.dir, "../../capture");
// GBENCH_HOME, not HOME: Bun on Linux keeps the home it started with, whatever HOME says later.
const originalHome = process.env.GBENCH_HOME;
const scratchHome = mkdtempSync(join(tmpdir(), "gbench-hook-files-"));

beforeAll(() => {
	process.env.GBENCH_HOME = join(scratchHome, ".graph-bench");
});
afterAll(() => {
	if (originalHome === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = originalHome;
	rmSync(scratchHome, { recursive: true, force: true });
});

test("writes the hooks as the repository holds them, under the version and their content, read-only", async () => {
	const { writeCaptureHookFiles } = await import("./hook-files");
	const paths = writeCaptureHookFiles();
	expect(dirname(dirname(paths.nodeHook))).toStartWith(
		join(scratchHome, ".graph-bench", "capture", `${GBENCH_VERSION}-`),
	);
	expect(readFileSync(paths.nodeHook, "utf8")).toBe(
		readFileSync(join(sourcesFolder, "node/capture.mjs"), "utf8"),
	);
	// the store capture it imports, and the replay store and app frame finder that imports, beside it
	for (const file of [
		"store-capture.mjs",
		"replay-store.mjs",
		"app-frame.mjs",
		"kept-values.mjs",
	])
		expect(readFileSync(join(dirname(paths.nodeHook), file), "utf8")).toBe(
			readFileSync(join(sourcesFolder, "node", file), "utf8"),
		);
	const pythonHook = join(paths.pythonHookFolder, "graph_bench_capture.py");
	expect(readFileSync(pythonHook, "utf8")).toBe(
		readFileSync(join(sourcesFolder, "python/graph_bench_capture.py"), "utf8"),
	);
	expect(statSync(paths.nodeHook).mode & 0o222).toBe(0);
	expect(writeCaptureHookFiles()).toEqual(paths);
});

test("another build's hook folder stays, however old and loaded by nothing: a project's env file may name it", async () => {
	const { writeCaptureHookFiles } = await import("./hook-files");
	const home = dirname(dirname(dirname(writeCaptureHookFiles().nodeHook)));
	const older = join(home, "0.2.3");
	mkdirSync(join(older, "node"), { recursive: true });
	const longAgo = new Date("2025-01-01");
	utimesSync(older, longAgo, longAgo);
	writeCaptureHookFiles();
	expect(existsSync(older)).toBe(true);
});

test("C3-1: a version server's hook is this build's file, there when it starts, though it was removed since the hook was made", async () => {
	const { versionHook } = await import("./version-hook");
	const hook = versionHook();
	rmSync(dirname(dirname(hook.nodeFile)), { recursive: true, force: true });
	const options = hook.nodeOptionsFor(undefined, tmpdir());
	expect(options).toContain(hook.nodeFile.replaceAll("\\", "/"));
	expect(existsSync(hook.nodeFile)).toBe(true);
	expect(existsSync(join(dirname(hook.nodeFile), "store-capture.mjs"))).toBe(
		true,
	);
});
