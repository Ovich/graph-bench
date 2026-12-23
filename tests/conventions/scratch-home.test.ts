// The bench-home guard: a test never writes into the person's ~/.graph-bench. A test that calls what writes into the
// bench home (the hook files, the version hook, the home's own path) names its own scratch home: `GBENCH_HOME`, set
// by `useScratchBenchHome` (apps/gbench/src/lib/bench-home.fixture.ts) or by hand, cleaned after.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const scannedFolders = ["apps", "packages", "tests", "tools"];
const skippedFolders = new Set(["node_modules", "examples", "dist"]);
const thisGuard = resolve(import.meta.path);

/** What writes into the bench home, or names it, when called with no home of the test's own. */
const homeWriterPattern =
	/\b(?:versionHook|writePinnedHook|heldPinnedHook|writeCaptureHookFiles|holdCaptureHookFiles|captureHookPaths|pinnedHookPaths|pruneUnusedHookFolders|hookLoadsOf|benchHomeOf)\s*\(/;
const scratchHomePattern = /\bGBENCH_HOME\b|\buseScratchBenchHome\s*\(/;

function testFilesUnder(folder: string): string[] {
	let entries: string[];
	try {
		entries = readdirSync(folder);
	} catch {
		return [];
	}
	return entries.flatMap((entry) => {
		if (skippedFolders.has(entry)) return [];
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) return testFilesUnder(path);
		return /\.test\.tsx?$/.test(entry) ? [path] : [];
	});
}

test("every test that writes into the bench home names a scratch home of its own", () => {
	const unguarded = scannedFolders
		.flatMap((folder) => testFilesUnder(join(repoRoot, folder)))
		.filter((path) => resolve(path) !== thisGuard)
		.filter((path) => {
			const source = readFileSync(path, "utf8");
			return homeWriterPattern.test(source) && !scratchHomePattern.test(source);
		})
		.map((path) => relative(repoRoot, path).split(sep).join("/"));
	expect(unguarded).toEqual([]);
});
