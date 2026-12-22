// A retired flag of every verb is named nowhere a reader is told what to type: the help and the repository's documents
// (node-replay FIX5 NEW-10: `--agreed` is `--ok` now, the person's ok in their words). The parser's own table lists them.
import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { RETIRED_FLAGS } from "../../apps/gbench/src/lib/verb-table";

const repoRoot = resolve(import.meta.dir, "../..");
const retiredOfEveryVerb = RETIRED_FLAGS.filter(({ verb }) => !verb).map(
	({ name }) => `--${name}`,
);

function markdownUnder(folder: string): string[] {
	return readdirSync(folder).flatMap((entry) => {
		const path = join(folder, entry);
		if (statSync(path).isDirectory()) return markdownUnder(path);
		return entry.endsWith(".md") ? [path] : [];
	});
}

const helpAndDocs = [
	join(repoRoot, "apps", "gbench", "src", "lib", "verb-table.ts"),
	...readdirSync(repoRoot)
		.filter((entry) => entry.endsWith(".md"))
		.map((entry) => join(repoRoot, entry)),
	...markdownUnder(join(repoRoot, "docs")),
	...markdownUnder(join(repoRoot, ".claude", "skills")),
];

test("no retired flag in the help or the documents", () => {
	const found = helpAndDocs.flatMap((path) => {
		const text = readFileSync(path, "utf8");
		return retiredOfEveryVerb
			.filter((flag) => text.includes(flag))
			.map((flag) => `${path}: ${flag}`);
	});
	expect(found).toEqual([]);
});
