// The bench-home guard (C3-1): a test never writes into the person's ~/.graph-bench. The preload gives every run a
// scratch GBENCH_HOME (tools/scratch-home.mjs); beside it, a test or fixture that calls what writes into the bench home
// (the hook files, the version hook, the home's own path) names its own scratch home, `GBENCH_HOME` set by
// `useScratchBenchHome` (apps/gbench/src/lib/bench-home.fixture.ts) or by hand, and one that opens records gives them
// a home of its own.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const scannedFolders = ["apps", "packages", "tests", "tools"];
const skippedFolders = new Set(["node_modules", "examples", "dist"]);
const thisGuard = resolve(import.meta.path);

/** What writes into the bench home, or names it, when called with no home of the test's own; the shop's own replay
 * sender taken away leaves the bench's, which makes a version hook. */
const homeWriterPattern =
	/delete\s+[\w.]+\.ways\.sender\b|\b(?:versionHook|writePinnedHook|writeCaptureHookFiles|captureHookPaths|pinnedHookPaths|pruneUnusedHookFolders|hookLoadsOf|benchHomeOf)\s*\(/;
const scratchHomePattern = /\bGBENCH_HOME\b|\buseScratchBenchHome\s*\(/;
/** The records' openers that take `{ home }` and fall back to the bench home without it. */
const recordsOpenerPattern =
	/\bRecords\.(?:open|read|readFor|recordsFolder|captureFolder|copyBeforeUpgrade|earlierBenchesOf|gatherCheckouts)\s*\(/g;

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
		return /\.(?:test|fixture)\.tsx?$/.test(entry) ? [path] : [];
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

/** The call's text from its opening parenthesis to the matching close (a plain scan, as windows-hide's). */
function callTextFrom(source: string, openParen: number): string {
	let depth = 0;
	for (let at = openParen; at < source.length; at++) {
		if (source[at] === "(") depth++;
		else if (source[at] === ")" && --depth === 0)
			return source.slice(openParen, at + 1);
	}
	return source.slice(openParen);
}

test("every test or fixture that opens records gives them a home of its own", () => {
	const homeless = scannedFolders
		.flatMap((folder) => testFilesUnder(join(repoRoot, folder)))
		.filter((path) => resolve(path) !== thisGuard)
		.flatMap((path) => {
			const source = readFileSync(path, "utf8");
			if (scratchHomePattern.test(source)) return [];
			return [...source.matchAll(recordsOpenerPattern)]
				.filter((call) => {
					const options = callTextFrom(
						source,
						(call.index ?? 0) + call[0].length - 1,
					);
					// `{ home }`, or options spread from what carries one
					return !/\bhome\b|\.\.\./.test(options);
				})
				.map(
					(call) =>
						`${relative(repoRoot, path).split(sep).join("/")}:${source.slice(0, call.index).split("\n").length}`,
				);
		});
	expect(homeless).toEqual([]);
});
