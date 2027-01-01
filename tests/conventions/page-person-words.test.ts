// The page speaks to the human: it never shows a `gbench …` command as an instruction (the human's rule, 2026-12-10).
// Commands are for agents, in the CLI's `next:` lines and in docs/parity.md; a page text says what is missing and that
// the agent does it. Scanned: the page's own source, and the instance's and hub's files whose strings the page shows.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "../..");
const pageFolder = join(repoRoot, "apps", "page", "src");
/** Instance and hub files that serve strings the page renders as they are. */
const servedToPage = [
	"apps/gbench/src/instance/bench-fields.ts",
	"apps/gbench/src/hub/hub-actions.ts",
].map((path) => join(repoRoot, path));

const scannedFilePattern = /\.(ts|tsx)$/;
const skippedFilePattern = /\.(test|spec)\.tsx?$|fixture/;

/** `gbench` followed by a verb, an option or a placeholder: an instruction to run something. */
const commandPattern =
	/\bgbench\s+(?:--?[a-z]|<|&lt;|run|resume|record|capture|lab|resend|ask|attach|detach|purge|show|wait|experiment|verdict|doctor|hub|projects|find|where|now|stop)\b/;

function filesUnder(folder: string): string[] {
	return readdirSync(folder).flatMap((entry) => {
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) return filesUnder(path);
		return scannedFilePattern.test(entry) && !skippedFilePattern.test(entry)
			? [path]
			: [];
	});
}

/** The source without its comments: a comment may name a command, a string the page shows may not. */
function withoutComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
		.replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

test("no page text and no page-served string shows a gbench command", () => {
	const offenders = [...filesUnder(pageFolder), ...servedToPage].flatMap(
		(path) =>
			withoutComments(readFileSync(path, "utf8"))
				.split("\n")
				.flatMap((line, index) =>
					commandPattern.test(line)
						? [`${relative(repoRoot, path)}:${index + 1}: ${line.trim()}`]
						: [],
				),
	);
	expect(offenders).toEqual([]);
});
