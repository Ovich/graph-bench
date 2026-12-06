// The hooks the binary embeds are written to the home, unchanged and read-only, under this version (capture-hook#D19).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GBENCH_VERSION } from "../version";

const sourcesFolder = join(import.meta.dir, "../../capture");
const originalEnvironment = {
	HOME: process.env.HOME,
	USERPROFILE: process.env.USERPROFILE,
};
const scratchHome = mkdtempSync(join(tmpdir(), "gbench-hook-files-"));

beforeAll(() => {
	process.env.HOME = scratchHome;
	process.env.USERPROFILE = scratchHome;
});
afterAll(() => {
	process.env.HOME = originalEnvironment.HOME;
	process.env.USERPROFILE = originalEnvironment.USERPROFILE;
	rmSync(scratchHome, { recursive: true, force: true });
});

test("writes both hooks as the repository holds them, under the version, read-only", async () => {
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
	const pythonHook = join(paths.pythonHookFolder, "graph_bench_capture.py");
	expect(readFileSync(pythonHook, "utf8")).toBe(
		readFileSync(join(sourcesFolder, "python/graph_bench_capture.py"), "utf8"),
	);
	expect(statSync(paths.nodeHook).mode & 0o222).toBe(0);
	expect(writeCaptureHookFiles()).toEqual(paths);
});
