// The hooks the binary embeds are written to the home, unchanged and read-only, under this version (capture-hook#D19).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { GBENCH_VERSION } from "../version";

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

test("writes the hooks as the repository holds them, under the version, read-only", async () => {
	const { writeCaptureHookFiles } = await import("./capture-hook-files");
	const paths = writeCaptureHookFiles();
	expect(paths.nodeHook).toBe(
		join(
			scratchHome,
			".graph-bench",
			"capture",
			GBENCH_VERSION,
			"node",
			"capture.mjs",
		),
	);
	expect(readFileSync(paths.nodeHook, "utf8")).toBe(
		readFileSync(join(sourcesFolder, "node/capture.mjs"), "utf8"),
	);
	// the store capture it imports, beside it
	expect(
		readFileSync(join(dirname(paths.nodeHook), "store-capture.mjs"), "utf8"),
	).toBe(readFileSync(join(sourcesFolder, "node/store-capture.mjs"), "utf8"));
	const pythonHook = join(paths.pythonHookFolder, "graph_bench_capture.py");
	expect(readFileSync(pythonHook, "utf8")).toBe(
		readFileSync(join(sourcesFolder, "python/graph_bench_capture.py"), "utf8"),
	);
	expect(statSync(paths.nodeHook).mode & 0o222).toBe(0);
	expect(writeCaptureHookFiles()).toEqual(paths);
});
