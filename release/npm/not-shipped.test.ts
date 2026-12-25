import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "..");
const sourcesUnder = (folder: string): string[] =>
	readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isDirectory())
			return entry.name === "node_modules" ? [] : sourcesUnder(path);
		return /\.(ts|tsx|mjs|cjs)$/.test(entry.name) ? [path] : [];
	});

test("the npm packages stage only the binaries, the launcher, the hook sources and the licence: never examples/ or tools/", () => {
	const pack = readFileSync(join(import.meta.dir, "pack.ts"), "utf8");
	expect(pack).not.toMatch(/examples|dev-field|["`'/]tools["`'/]/);
	expect(pack).toContain('files: ["bin"]');
});

// Read all at once: one by one, each first read of a file waits on the virus scan (~5 ms on Windows), past 5 s under load.
test("nothing the gbench binary compiles reaches the dev tooling or the examples", async () => {
	const sources = [
		...sourcesUnder(join(root, "apps", "gbench", "src")),
		...sourcesUnder(join(root, "packages")),
	];
	const texts = await Promise.all(
		sources.map((file) => readFile(file, "utf8")),
	);
	const reaching = sources.filter((_, at) =>
		/from "[^"]*(\/tools\/|dev-field|\/examples\/)/.test(texts[at] ?? ""),
	);
	expect(reaching).toEqual([]);
});
