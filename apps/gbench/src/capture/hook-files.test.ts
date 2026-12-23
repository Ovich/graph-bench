// The hooks the binary embeds are written to the home, unchanged and read-only, under this version (capture-hook#D19).
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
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

test("T19: the other builds' hook folders no live server loaded are pruned; the current one and those in use stay", async () => {
	const { pruneUnusedHookFolders, writeCaptureHookFiles } = await import(
		"./hook-files"
	);
	const current = dirname(dirname(writeCaptureHookFiles().nodeHook));
	const home = dirname(current);
	const folder = (name: string, loadedBy?: number) => {
		const path = join(home, name);
		mkdirSync(join(path, "node"), { recursive: true });
		writeFileSync(join(path, "node", "capture.mjs"), "", { mode: 0o444 });
		if (loadedBy !== undefined) {
			mkdirSync(join(path, "loaded"), { recursive: true });
			writeFileSync(join(path, "loaded", String(loadedBy)), "");
		}
		return path;
	};
	const stale = folder("0.2.3");
	const ended = folder("0.2.3-dev-abc", 999_999);
	const live = folder("0.2.4-aaaaaaaaaaaa", 4242);
	// past the grace an unmarked folder of an older build is kept for (C3-1)
	const later = Date.now() + 2 * 24 * 60 * 60 * 1000;
	expect(pruneUnusedHookFolders((pid) => pid === 4242, later).sort()).toEqual(
		[stale, ended].sort(),
	);
	expect([existsSync(current), existsSync(live)]).toEqual([true, true]);
	expect([existsSync(stale), existsSync(ended)]).toEqual([false, false]);
});

test("C3-1: a version server's hook is this build's file, there when it starts, though another build pruned it since the hook was made", async () => {
	const { versionHook } = await import("./version-hook");
	const hook = versionHook();
	// another build's gbench, in the same home, prunes every hook folder no live server loaded (T19)
	rmSync(dirname(dirname(hook.nodeFile)), { recursive: true, force: true });
	const options = hook.nodeOptionsFor(undefined, tmpdir());
	expect(options).toContain(hook.nodeFile.replaceAll("\\", "/"));
	expect(existsSync(hook.nodeFile)).toBe(true);
	expect(existsSync(join(dirname(hook.nodeFile), "store-capture.mjs"))).toBe(
		true,
	);
});

test("C3-1: a hook folder a live bench holds for its version servers stays when another build prunes", async () => {
	const { pruneUnusedHookFolders, writeCaptureHookFiles } = await import(
		"./hook-files"
	);
	const home = dirname(dirname(dirname(writeCaptureHookFiles().nodeHook)));
	const held = join(home, "0.2.3-9faecaf5bbf0");
	mkdirSync(join(held, "node"), { recursive: true });
	writeFileSync(join(held, "node", "capture.mjs"), "", { mode: 0o444 });
	mkdirSync(join(held, "held"), { recursive: true });
	writeFileSync(join(held, "held", "4343"), "");
	const later = Date.now() + 2 * 24 * 60 * 60 * 1000;
	expect(pruneUnusedHookFolders((pid) => pid === 4343, later)).not.toContain(
		held,
	);
	expect(existsSync(held)).toBe(true);
	expect(pruneUnusedHookFolders(() => false, later)).toContain(held);
});

test("C3-1: every process that writes the hook files holds them while it lives, whatever it is", async () => {
	const { writeCaptureHookFiles } = await import("./hook-files");
	const folder = dirname(dirname(writeCaptureHookFiles().nodeHook));
	expect(existsSync(join(folder, "held", String(process.pid)))).toBe(true);
});

test("C3-1: a folder an older build wrote, unmarked (its build holds nothing), stays a day: its bench may be about to start a server on it", async () => {
	const { pruneUnusedHookFolders, writeCaptureHookFiles } = await import(
		"./hook-files"
	);
	const home = dirname(dirname(dirname(writeCaptureHookFiles().nodeHook)));
	const older = join(home, "0.2.3-0123456789ab");
	mkdirSync(join(older, "node"), { recursive: true });
	writeFileSync(join(older, "node", "capture.mjs"), "", { mode: 0o444 });
	expect(pruneUnusedHookFolders(() => false)).not.toContain(older);
	expect(existsSync(older)).toBe(true);
	const later = Date.now() + 2 * 24 * 60 * 60 * 1000;
	expect(pruneUnusedHookFolders(() => false, later)).toContain(older);
});
