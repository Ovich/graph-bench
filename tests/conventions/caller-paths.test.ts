// T47: every path a printed line names (`next:`, `fill:`, `ask:`, the text beside) runs from the folder the command was
// typed in. One function makes it so, `pathFromCaller` in lib/command-lines.ts; a file that builds command lines makes no
// relative path by hand, which would be relative to the project's folder, not the agent's.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const sources = join(repoRoot, "apps", "gbench", "src");
const theOneFunction = join(sources, "lib", "command-lines.ts");

function sourceFilesUnder(folder: string): string[] {
	return readdirSync(folder).flatMap((entry) => {
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) return sourceFilesUnder(path);
		return entry.endsWith(".ts") && !entry.endsWith(".test.ts") ? [path] : [];
	});
}

test("T47: no file that builds command lines makes a relative path by hand: pathFromCaller does", () => {
	const byHand = sourceFilesUnder(sources)
		.filter((path) => path !== theOneFunction)
		.filter((path) => {
			const source = readFileSync(path, "utf8");
			return (
				/\bgbenchLine\(/.test(source) && /(?<![.\w])relative\(/.test(source)
			);
		})
		.map((path) => relative(repoRoot, path).split(sep).join("/"));
	expect(byHand).toEqual([]);
});
